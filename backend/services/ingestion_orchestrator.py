from uuid import UUID
from datetime import datetime, timezone
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from models.knowledge import KnowledgeItem, ItemStatus
from services.jina_extractor import fetch_with_jina, estimate_read_minutes
from services.youtube_extractor import fetch_youtube_content, fetch_youtube_transcript_with_gemini
from services.github_extractor import fetch_github_content
from services.gemini_summariser import generate_summary, generate_title
from services.content_cleaner import clean_title, clean_text_for_indexing
from services.rag_indexer import index_knowledge_item
from services.auto_collection_service import auto_add_to_collection
from services.cache_service import invalidate_user_search_cache
import logging

logger = logging.getLogger(__name__)


async def run_summary_only(item_id: UUID, db: AsyncSession):
    """
    Lightweight background task for items that already have raw_text
    (e.g., PDF uploads, pasted notes, and Bookmarklet clips).
    Generates title (if blank) + 2-sentence summary, auto-categorizes, and RAG-indexes.
    """
    try:
        stmt = select(KnowledgeItem).where(KnowledgeItem.id == item_id)
        result = await db.execute(stmt)
        item = result.scalar_one_or_none()

        if not item or not item.raw_text:
            return

        if not item.title or not item.title.strip():
            item.title = await generate_title(item.raw_text)
        else:
            item.title = clean_title(item.title, item.content_type)

        if not item.estimated_read_minutes:
            item.estimated_read_minutes = estimate_read_minutes(item.raw_text)

        summary = await generate_summary(
            item.title or "Untitled",
            clean_text_for_indexing(item.raw_text, item.content_type),
            item.content_type,
        )

        item.summary = summary
        item.is_processed = True
        item.status = ItemStatus.DONE.value
        item.updated_at = datetime.now(timezone.utc)

        await db.commit()

        await auto_add_to_collection(item.id, item.user_id, item.content_type, db)
        logger.info(f"Auto-collection done for item {item.id}")

        try:
            logger.info(f"Starting RAG indexing for item {item.id}")
            await index_knowledge_item(item.id, db)
        except Exception as e:
            logger.error(f"Failed to index item {item.id}, but ingestion completed: {e}")

        await invalidate_user_search_cache(item.user_id)
    except Exception as e:
        logger.exception(f"Unhandled summary error for {item_id}: {e}")
        try:
            stmt = select(KnowledgeItem).where(KnowledgeItem.id == item_id)
            result = await db.execute(stmt)
            item = result.scalar_one_or_none()
            if item:
                item.status = ItemStatus.FAILED.value
                item.updated_at = datetime.now(timezone.utc)
                await db.commit()
        except Exception as inner_e:
            logger.error(f"Failed to update status to FAILED for {item_id}: {inner_e}")


async def run_ingestion_pipeline(item_id: UUID, db: AsyncSession):
    """
    Background worker task. Orchestrates extraction, cleaning, summary, auto-collection, and RAG indexing.
    """
    try:
        stmt = select(KnowledgeItem).where(KnowledgeItem.id == item_id)
        result = await db.execute(stmt)
        item = result.scalar_one_or_none()

        if not item:
            return

        item.status = ItemStatus.PROCESSING.value
        await db.commit()

        ext_result = {}
        if item.content_type == "youtube":
            ext_result = await fetch_youtube_content(item.url)
            if "error" in ext_result and ext_result["error"] in ("youtube_ip_blocked", "no_transcript"):
                logger.warning(
                    f"YouTube transcript unavailable ({ext_result['error']}) for {item.id}, "
                    "attempting Gemini fallback..."
                )
                gemini_fallback = await fetch_youtube_transcript_with_gemini(item.url)
                if "error" not in gemini_fallback and gemini_fallback.get("raw_text"):
                    ext_result = {
                        "title": ext_result.get("title"),
                        "raw_text": gemini_fallback["raw_text"],
                        "cover_image_url": ext_result.get("cover_image_url"),
                    }
                    logger.info(f"Gemini YouTube fallback successful for {item.id}")
                else:
                    logger.error(
                        f"Gemini YouTube fallback failed for {item.id}: {gemini_fallback.get('error')}"
                    )

        elif item.content_type == "github":
            ext_result = await fetch_github_content(item.url)
            if "error" in ext_result and ext_result["error"] == "invalid_github_url":
                ext_result = await fetch_with_jina(item.url)

        elif item.content_type in ("pdf", "note"):
            pass

        elif item.content_type in ("twitter", "linkedin"):
            if not item.raw_text:
                ext_result = {"error": "Use bookmarklet or paste text for Twitter/LinkedIn"}

        else:
            ext_result = await fetch_with_jina(item.url)

        if "error" in ext_result:
            logger.error(f"Extractor error for {item.id}: {ext_result['error']}")
            item.status = ItemStatus.FAILED.value
            item.is_processed = False
            item.updated_at = datetime.now(timezone.utc)
            await db.commit()
            return

        if not item.title and ext_result.get("title"):
            item.title = clean_title(ext_result.get("title"), item.content_type)
        elif item.title:
            item.title = clean_title(item.title, item.content_type)

        if ext_result.get("raw_text"):
            item.raw_text = ext_result.get("raw_text")
            item.estimated_read_minutes = estimate_read_minutes(item.raw_text)

        if ext_result.get("cover_image_url"):
            item.cover_image_url = ext_result.get("cover_image_url")

        item.is_processed = True

        if item.title and item.raw_text:
            summary = await generate_summary(
                item.title,
                clean_text_for_indexing(item.raw_text, item.content_type),
                item.content_type,
            )
            item.summary = summary

        item.status = ItemStatus.DONE.value
        item.updated_at = datetime.now(timezone.utc)
        await db.commit()

        await auto_add_to_collection(item.id, item.user_id, item.content_type, db)
        logger.info(f"Auto-collection done for item {item.id}")

        try:
            logger.info(f"Starting RAG indexing for item {item.id}")
            await index_knowledge_item(item.id, db)
        except Exception as e:
            logger.error(f"Failed to index item {item.id}, but ingestion completed: {e}")

        await invalidate_user_search_cache(item.user_id)

    except Exception as e:
        logger.exception(f"Unhandled ingestion error for {item_id}: {e}")
        try:
            stmt = select(KnowledgeItem).where(KnowledgeItem.id == item_id)
            result = await db.execute(stmt)
            fallback_item = result.scalar_one_or_none()
            if fallback_item:
                fallback_item.status = ItemStatus.FAILED.value
                fallback_item.updated_at = datetime.now(timezone.utc)
                await db.commit()
        except Exception as inner_e:
            logger.error(f"Failed to update status to FAILED for {item_id}: {inner_e}")
