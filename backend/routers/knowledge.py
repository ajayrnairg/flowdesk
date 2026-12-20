import uuid
from typing import List, Optional
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, BackgroundTasks, UploadFile, File
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import or_, String, cast

from core.database import get_db, AsyncSessionLocal
from core.clerk_auth import get_current_user
from models.user import User
from models.knowledge import KnowledgeItem, CollectionItem, ItemStatus, ReadStatus
from schemas.knowledge import (
    KnowledgeItemCreate,
    KnowledgeNoteCreate,
    KnowledgeItemOut,
    KnowledgeItemListOut,
    IngestAccepted,
    KnowledgeItemUpdate,
    ReadStatusUpdate,
)
from schemas.knowledge_extra import BookmarkletPayload

from services.content_detector import detect_content_type
from services.content_cleaner import clean_title
from services.pdf_extractor import extract_pdf_text
from services.jina_extractor import estimate_read_minutes
from services.ingestion_orchestrator import run_ingestion_pipeline, run_summary_only
from services.rag_indexer import index_knowledge_item
from services.cache_service import invalidate_user_search_cache

router = APIRouter(prefix="/knowledge", tags=["knowledge"])


async def _get_item_or_404(item_id: uuid.UUID, current_user: User, db: AsyncSession) -> KnowledgeItem:
    stmt = select(KnowledgeItem).where(KnowledgeItem.id == item_id)
    item = (await db.execute(stmt)).scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Knowledge item not found")
    if item.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to access this item")
    return item


@router.post("", status_code=status.HTTP_202_ACCEPTED)
async def ingest_url(
    payload: KnowledgeItemCreate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Ingests a standard URL. Defers heavy extraction to a background task."""
    content_type = detect_content_type(payload.url)

    if content_type in ["twitter", "linkedin"]:
        return {
            "status": "use_bookmarklet",
            "message": f"Twitter/LinkedIn block automatic scraping. Paste the post text directly using the 'Paste Text / Note' tab or bookmarklet.",
        }

    new_item = KnowledgeItem(
        user_id=current_user.id,
        url=payload.url,
        content_type=content_type,
        tags=payload.tags,
        status=ItemStatus.PENDING.value,
        is_processed=False,
        is_priority=payload.is_priority or False,
    )
    db.add(new_item)
    await db.commit()
    await db.refresh(new_item)

    if payload.collection_id:
        db.add(CollectionItem(collection_id=payload.collection_id, knowledge_item_id=new_item.id))
        await db.commit()

    async def safe_ingestion_runner(item_id: uuid.UUID):
        async with AsyncSessionLocal() as bg_db:
            await run_ingestion_pipeline(item_id, bg_db)

    background_tasks.add_task(safe_ingestion_runner, new_item.id)
    await invalidate_user_search_cache(current_user.id)

    return IngestAccepted(id=new_item.id, status=new_item.status)


@router.post("/note", status_code=status.HTTP_202_ACCEPTED)
async def ingest_note(
    payload: KnowledgeNoteCreate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Ingests long pasted text or Markdown notes from any source.
    Auto-generates title (if blank), summarizes, categorizes, and RAG-indexes in background.
    """
    raw = payload.raw_text.strip()
    if not raw:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Text cannot be empty")

    # Classify as source platform if URL provided and user didn't give long note? Keep as 'note' for pasted notes
    title = payload.title.strip() if payload.title and payload.title.strip() else None

    new_item = KnowledgeItem(
        user_id=current_user.id,
        url=payload.url,
        title=title,
        raw_text=raw,
        content_type="note",
        tags=payload.tags,
        estimated_read_minutes=estimate_read_minutes(raw),
        status=ItemStatus.PROCESSING.value,
        is_processed=False,
        is_priority=payload.is_priority,
    )
    db.add(new_item)
    await db.commit()
    await db.refresh(new_item)

    if payload.collection_id:
        db.add(CollectionItem(collection_id=payload.collection_id, knowledge_item_id=new_item.id))
        await db.commit()

    async def safe_summary_runner(item_id: uuid.UUID):
        async with AsyncSessionLocal() as bg_db:
            await run_summary_only(item_id, bg_db)

    background_tasks.add_task(safe_summary_runner, new_item.id)
    await invalidate_user_search_cache(current_user.id)

    return {"status": "accepted", "id": str(new_item.id)}


@router.post("/bookmarklet", status_code=status.HTTP_202_ACCEPTED)
async def ingest_bookmarklet(
    payload: BookmarkletPayload,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Ingests highlighted text sent from bookmarklet or mobile share sheet."""
    # Always detect content_type server-side from URL so GitHub/YouTube aren't misclassified as 'article'
    detected_type = detect_content_type(payload.url) if payload.url else (payload.content_type or "note")
    if detected_type == "article" and payload.content_type in ("twitter", "linkedin", "pdf", "note"):
        detected_type = payload.content_type

    cleaned_page_title = clean_title(payload.page_title, detected_type)
    raw = (payload.selected_text or "").strip()

    new_item = KnowledgeItem(
        user_id=current_user.id,
        url=payload.url or None,
        title=cleaned_page_title,
        raw_text=raw,
        content_type=detected_type,
        estimated_read_minutes=estimate_read_minutes(raw) if raw else None,
        status=ItemStatus.PROCESSING.value,
        is_processed=False,
        is_priority=payload.is_priority or False,
    )
    db.add(new_item)
    await db.commit()
    await db.refresh(new_item)

    if payload.collection_id:
        db.add(CollectionItem(collection_id=payload.collection_id, knowledge_item_id=new_item.id))
        await db.commit()

    async def safe_summary_runner(item_id: uuid.UUID):
        async with AsyncSessionLocal() as bg_db:
            await run_summary_only(item_id, bg_db)

    background_tasks.add_task(safe_summary_runner, new_item.id)
    await invalidate_user_search_cache(current_user.id)

    return {"status": "accepted", "id": new_item.id}


@router.post("/upload-pdf", status_code=status.HTTP_202_ACCEPTED)
async def ingest_pdf(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if file.content_type != "application/pdf":
        raise HTTPException(status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail="File must be a PDF")

    file_bytes = await file.read()
    ext_result = await extract_pdf_text(file_bytes, file.filename)

    if ext_result.get("error") == "file_too_large":
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="PDF exceeds 10MB limit")
    elif "error" in ext_result:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=ext_result["error"])

    raw = ext_result.get("raw_text") or ""
    new_item = KnowledgeItem(
        user_id=current_user.id,
        content_type="pdf",
        title=ext_result.get("title"),
        raw_text=raw,
        estimated_read_minutes=estimate_read_minutes(raw) if raw else None,
        status=ItemStatus.PROCESSING.value,
        is_processed=False,
    )
    db.add(new_item)
    await db.commit()
    await db.refresh(new_item)

    async def safe_summary_runner(item_id: uuid.UUID):
        async with AsyncSessionLocal() as bg_db:
            await run_summary_only(item_id, bg_db)

    background_tasks.add_task(safe_summary_runner, new_item.id)
    await invalidate_user_search_cache(current_user.id)

    return {"status": "accepted", "id": new_item.id}


@router.post("/reprocess", status_code=status.HTTP_202_ACCEPTED)
async def reprocess_failed_pending(
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Retries failed/pending/stuck items properly based on whether raw_text already exists."""
    stmt = select(KnowledgeItem).where(
        KnowledgeItem.user_id == current_user.id,
        KnowledgeItem.status.in_([
            ItemStatus.FAILED.value,
            ItemStatus.PENDING.value,
            ItemStatus.PROCESSING.value,
        ]),
    )
    items = (await db.execute(stmt)).scalars().all()

    async def safe_ingestion_runner(item_id: uuid.UUID):
        async with AsyncSessionLocal() as bg_db:
            await run_ingestion_pipeline(item_id, bg_db)

    async def safe_summary_runner(item_id: uuid.UUID):
        async with AsyncSessionLocal() as bg_db:
            await run_summary_only(item_id, bg_db)

    for item in items:
        if item.raw_text and item.content_type in ("pdf", "note", "twitter", "linkedin"):
            background_tasks.add_task(safe_summary_runner, item.id)
        else:
            background_tasks.add_task(safe_ingestion_runner, item.id)

    return {"status": "accepted", "message": f"Queued {len(items)} items for reprocessing."}


@router.get("", response_model=List[KnowledgeItemListOut])
async def list_knowledge(
    content_type: Optional[str] = None,
    item_status: Optional[str] = None,
    is_priority: Optional[bool] = None,
    read_status: Optional[str] = None,
    q: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Returns a filtered, ordered list of the user's knowledge items (full-field keyword search)."""
    stmt = select(KnowledgeItem).where(KnowledgeItem.user_id == current_user.id)

    if content_type:
        if content_type == "social":
            stmt = stmt.where(KnowledgeItem.content_type.in_(["twitter", "linkedin"]))
        else:
            stmt = stmt.where(KnowledgeItem.content_type == content_type)
    if item_status:
        stmt = stmt.where(KnowledgeItem.status == item_status)
    if is_priority is not None:
        stmt = stmt.where(KnowledgeItem.is_priority == is_priority)
    if read_status:
        stmt = stmt.where(KnowledgeItem.read_status == read_status)
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                KnowledgeItem.title.ilike(pat),
                KnowledgeItem.summary.ilike(pat),
                KnowledgeItem.raw_text.ilike(pat),
                KnowledgeItem.url.ilike(pat),
                cast(KnowledgeItem.tags, String).ilike(pat),
            )
        )

    stmt = stmt.order_by(KnowledgeItem.created_at.desc())
    return (await db.execute(stmt)).scalars().all()


@router.get("/{item_id}", response_model=KnowledgeItemOut)
async def get_knowledge_item(
    item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    item = await _get_item_or_404(item_id, current_user, db)
    item.last_opened_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(item)
    return item


@router.patch("/{item_id}", response_model=KnowledgeItemOut)
async def update_knowledge_item(
    item_id: uuid.UUID,
    payload: KnowledgeItemUpdate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Updates editable knowledge item fields and re-indexes if searchable content changed."""
    item = await _get_item_or_404(item_id, current_user, db)
    update_data = payload.model_dump(exclude_unset=True)

    needs_reindex = any(k in update_data for k in ("title", "raw_text", "tags", "summary"))

    if update_data.get("read_status") == ReadStatus.DONE.value and item.read_at is None:
        update_data["read_at"] = datetime.now(timezone.utc)

    if "raw_text" in update_data and update_data["raw_text"] is not None:
        update_data["estimated_read_minutes"] = estimate_read_minutes(update_data["raw_text"])

    for field, value in update_data.items():
        setattr(item, field, value)

    await db.commit()
    await db.refresh(item)

    await invalidate_user_search_cache(current_user.id)

    if needs_reindex:
        async def safe_reindex(iid: uuid.UUID):
            async with AsyncSessionLocal() as bg_db:
                await index_knowledge_item(iid, bg_db)

        background_tasks.add_task(safe_reindex, item.id)

    return item


@router.post("/{item_id}/reindex")
async def reindex_knowledge_item(
    item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    item = await _get_item_or_404(item_id, current_user, db)
    await index_knowledge_item(item.id, db)
    await invalidate_user_search_cache(current_user.id)
    return {"status": "reindexed", "item_id": str(item.id)}


@router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_knowledge_item(
    item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    item = await _get_item_or_404(item_id, current_user, db)
    await db.delete(item)
    await db.commit()
    await invalidate_user_search_cache(current_user.id)


@router.patch("/{item_id}/read-status", response_model=KnowledgeItemOut)
async def update_read_status(
    item_id: uuid.UUID,
    payload: ReadStatusUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    item = await _get_item_or_404(item_id, current_user, db)
    item.read_status = payload.read_status
    item.last_opened_at = datetime.now(timezone.utc)

    if payload.read_status == "DONE" and item.read_at is None:
        item.read_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(item)
    return item
