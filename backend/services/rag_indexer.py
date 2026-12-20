import logging
from uuid import UUID
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import delete

from models.knowledge import KnowledgeItem
from models.knowledge_chunk import KnowledgeChunk
from services.chunking_service import chunk_text, format_chunk_for_embedding
from services.content_cleaner import clean_text_for_indexing
from services.embedding_service import embed_texts
from services.cache_service import invalidate_user_search_cache

logger = logging.getLogger(__name__)


async def index_knowledge_item(item_id: UUID, db: AsyncSession):
    """
    Background worker that cleans, chunks, embeds (with document metadata context),
    and indexes a KnowledgeItem into pgvector + FTS.
    """
    try:
        stmt = select(KnowledgeItem).where(KnowledgeItem.id == item_id)
        result = await db.execute(stmt)
        item = result.scalar_one_or_none()

        if not item:
            logger.warning(f"RAG Indexer: Item {item_id} not found.")
            return

        source_text = item.raw_text or ""
        if not source_text.strip():
            # Fall back to summary/title so items without scraped body are still searchable
            source_text = "\n\n".join(filter(None, [item.title, item.summary]))
        if not source_text.strip():
            logger.warning(f"RAG Indexer: Item {item_id} has no text to index.")
            return

        # Clean out nav/badge/boilerplate noise before chunking
        cleaned_text = clean_text_for_indexing(source_text, item.content_type)
        if not cleaned_text.strip():
            cleaned_text = source_text.strip()

        # Remove old chunks first (supports re-indexing updated items)
        delete_stmt = delete(KnowledgeChunk).where(KnowledgeChunk.knowledge_item_id == item.id)
        await db.execute(delete_stmt)
        await db.flush()

        chunks = chunk_text(cleaned_text)
        if not chunks:
            logger.warning(f"RAG Indexer: Item {item_id} produced no valid chunks.")
            await db.commit()
            return

        # Keep ultra-large docs (e.g. 150k-char repos) within free-tier TPM & DB limits
        # while still preserving broad coverage across the entire document.
        max_chunks = 60
        if len(chunks) > max_chunks:
            step = len(chunks) / max_chunks
            chunks = [chunks[int(i * step)] for i in range(max_chunks)]

        # Embed contextualized text (title + type + tags + url + chunk body)
        # while storing clean readable chunk_text in DB for display & synthesis.
        texts_to_embed = [
            format_chunk_for_embedding(
                c,
                title=item.title,
                content_type=item.content_type,
                tags=item.tags,
                url=item.url,
            )
            for c in chunks
        ]
        embeddings = await embed_texts(texts_to_embed)

        chunk_objects = [
            KnowledgeChunk(
                knowledge_item_id=item.id,
                user_id=item.user_id,
                chunk_index=idx,
                chunk_text=chunk_content,
                embedding=embedding_vector,
            )
            for idx, (chunk_content, embedding_vector) in enumerate(zip(chunks, embeddings))
        ]

        db.add_all(chunk_objects)
        await db.commit()

        await invalidate_user_search_cache(item.user_id)
        logger.info(f"Indexed {len(chunks)} chunks for item {item_id}")

    except Exception as e:
        logger.exception(f"Failed to index knowledge item {item_id}: {e}")
