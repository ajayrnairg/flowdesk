import time
import asyncio
import uuid
import logging
from collections import Counter
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from core.database import get_db
from core.clerk_auth import get_current_user
from models.user import User
from models.knowledge import KnowledgeItem, Collection

from schemas.search import SearchRequest, SearchResponse, SearchSource, GroupedSearchSource
from services.search_service import hybrid_search
from services.synthesis_service import synthesise_answer
from services.cache_service import (
    get_cached_search,
    cache_search_result,
    invalidate_user_search_cache,
    check_rate_limit,
    get_cache_stats,
)
from services.rag_indexer import index_knowledge_item

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/search", tags=["search"])


@router.post("", response_model=SearchResponse)
async def perform_search(
    request: SearchRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Performs hybrid semantic + keyword (FTS + title/URL/tags) search against the user's
    knowledge base, diversifies across documents, and synthesizes a cited answer.
    """
    # Rate limit protects Gemini free-tier quota (20 queries/min per user; fails open if Redis down)
    allowed, retry_after = check_rate_limit(f"search:{current_user.id}", limit=20, window_seconds=60)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Rate limit exceeded. Try again in {retry_after}s.",
            headers={"Retry-After": str(retry_after)},
        )

    start = time.monotonic()

    cached_data = await get_cached_search(current_user.id, request.query, request.content_type)
    if cached_data:
        elapsed_ms = int((time.monotonic() - start) * 1000)
        return SearchResponse(**cached_data, cached=True, took_ms=elapsed_ms)

    try:
        chunks, grouped_items = await hybrid_search(
            request.query,
            current_user.id,
            db,
            content_type=request.content_type,
        )
    except Exception as e:
        logger.error(f"Hybrid search failed for user {current_user.id}: {e}")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Search service is currently unavailable. Please try again later.",
        )

    answer = await synthesise_answer(request.query, chunks)

    sources = [
        SearchSource(
            knowledge_item_id=c["knowledge_item_id"],
            title=c["item_title"],
            content_type=c["item_content_type"],
            url=c["item_url"],
            chunk_excerpt=c["chunk_excerpt"],
            similarity_score=c["similarity_score"],
            citation_index=c.get("citation_index"),
            match_type=c.get("match_type"),
        )
        for c in chunks
    ]

    grouped_sources = [GroupedSearchSource(**g) for g in grouped_items]

    elapsed_ms = int((time.monotonic() - start) * 1000)

    response = SearchResponse(
        query=request.query,
        answer=answer,
        sources=sources,
        grouped_sources=grouped_sources,
        cached=False,
        took_ms=elapsed_ms,
    )

    async def _safe_cache():
        try:
            await cache_search_result(
                current_user.id,
                request.query,
                response.model_dump(exclude={"cached", "took_ms"}),
                content_type=request.content_type,
            )
        except Exception as e:
            logger.warning(f"Background cache write failed: {e}")

    asyncio.create_task(_safe_cache())

    return response


@router.get("/cache-stats")
async def read_cache_stats(current_user: User = Depends(get_current_user)):
    """Returns Redis search cache hit/miss observability stats for the current user."""
    return get_cache_stats(current_user.id)


@router.get("/suggestions")
async def get_search_suggestions(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Generates dynamic search suggestion chips from the user's actual saved content."""
    items_stmt = (
        select(KnowledgeItem.title, KnowledgeItem.tags, KnowledgeItem.content_type)
        .where(KnowledgeItem.user_id == current_user.id)
        .order_by(KnowledgeItem.created_at.desc())
        .limit(30)
    )
    rows = (await db.execute(items_stmt)).all()

    suggestions: list[str] = []
    seen: set[str] = set()

    def _add(text: str):
        clean = text.strip()
        if clean and clean.lower() not in seen and len(suggestions) < 5:
            seen.add(clean.lower())
            suggestions.append(clean)

    # 1. Top tags
    tag_counts: Counter[str] = Counter()
    for _title, tags, _ctype in rows:
        if tags:
            for t in tags:
                if t and t.strip():
                    tag_counts[t.strip()] += 1
    for tag, _ in tag_counts.most_common(3):
        _add(tag)

    # 2. Custom collections
    coll_stmt = select(Collection.name).where(
        Collection.user_id == current_user.id,
        Collection.is_default == False,
    )
    for (cname,) in (await db.execute(coll_stmt)).all():
        _add(f"{cname} concepts")

    # 3. Sample short titles/topics from saved items
    for title, _tags, _ctype in rows:
        if title and len(suggestions) < 5:
            short = title.split(" - ")[0].split(":")[0].strip()
            if "/" in short and len(short.split("/")) == 2:
                # Repo like donnemartin/system-design-primer -> "system design primer"
                short = short.split("/", 1)[1].replace("-", " ").replace("_", " ")
            if 4 <= len(short) <= 45:
                _add(short)

    return {"suggestions": suggestions}


@router.get("/reindex/{item_id}")
async def reindex_item(
    item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    stmt = select(KnowledgeItem).where(
        KnowledgeItem.id == item_id,
        KnowledgeItem.user_id == current_user.id,
    )
    item = (await db.execute(stmt)).scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found")

    await index_knowledge_item(item.id, db)
    await invalidate_user_search_cache(current_user.id)
    return {"status": "reindexed", "item_id": str(item_id)}


@router.post("/reindex-all")
async def reindex_all_items(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Re-indexes all knowledge items for the current user using Hybrid RAG v2 chunking."""
    stmt = select(KnowledgeItem.id).where(KnowledgeItem.user_id == current_user.id)
    item_ids = [row[0] for row in (await db.execute(stmt)).all()]

    for iid in item_ids:
        await index_knowledge_item(iid, db)

    await invalidate_user_search_cache(current_user.id)
    return {"status": "reindexed", "count": len(item_ids)}
