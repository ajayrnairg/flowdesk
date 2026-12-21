"""
Re-runs the ingestion pipeline for all YouTube knowledge items so previously
Jina-scraped watch pages are replaced with actual transcripts (via
youtube-transcript-api, with Gemini YouTube URL fallback).

Usage:
    python scripts/reprocess_youtube.py
    python scripts/reprocess_youtube.py --force-gemini
"""
import argparse
import asyncio
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import sessionmaker

from core.config import settings
import models.user
import models.task
import models.notification
import models.knowledge_chunk
from models.knowledge import KnowledgeItem
from services.ingestion_orchestrator import run_ingestion_pipeline
from services.youtube_extractor import fetch_youtube_transcript_with_gemini
from services.rag_indexer import index_knowledge_item
from services.gemini_summariser import generate_summary
from services.jina_extractor import estimate_read_minutes
from services.content_cleaner import clean_text_for_indexing
from services.cache_service import invalidate_user_search_cache
from datetime import datetime, timezone


async def main(force_gemini: bool = False):
    print("Connecting to database...")
    engine = create_async_engine(settings.DATABASE_URL)
    async_session = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    try:
        async with async_session() as session:
            stmt = (
                select(KnowledgeItem)
                .where(KnowledgeItem.content_type == "youtube")
                .order_by(KnowledgeItem.created_at.desc())
            )
            items = (await session.execute(stmt)).scalars().all()
            total = len(items)

            if total == 0:
                print("No YouTube items found.")
                return

            print(f"Found {total} YouTube items to reprocess.")

            for i, item in enumerate(items, 1):
                print(f"\n[{i}/{total}] {item.id} | {item.title!r} | {item.url}")
                try:
                    if force_gemini:
                        gem = await fetch_youtube_transcript_with_gemini(item.url)
                        if "error" in gem or not gem.get("raw_text"):
                            print(f"  Gemini failed: {gem.get('error')}")
                            continue
                        item.raw_text = gem["raw_text"]
                        item.estimated_read_minutes = estimate_read_minutes(item.raw_text)
                        item.summary = await generate_summary(
                            item.title or "Untitled",
                            clean_text_for_indexing(item.raw_text, "youtube"),
                            "youtube",
                        )
                        item.status = "done"
                        item.is_processed = True
                        item.updated_at = datetime.now(timezone.utc)
                        await session.commit()
                        await index_knowledge_item(item.id, session)
                        await invalidate_user_search_cache(item.user_id)
                    else:
                        await run_ingestion_pipeline(item.id, session)
                        await session.refresh(item)

                    preview = (item.raw_text or "")[:120].replace("\n", " ")
                    print(f"  status={item.status} len={len(item.raw_text or '')} preview={preview!r}")
                except Exception as e:
                    print(f"  Failed to reprocess {item.id}: {e}")

                if i < total:
                    await asyncio.sleep(2)

            print("\nDone reprocessing YouTube items.")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Reprocess all YouTube knowledge items.")
    parser.add_argument(
        "--force-gemini",
        action="store_true",
        help="Bypass youtube-transcript-api and extract directly via Gemini.",
    )
    args = parser.parse_args()
    asyncio.run(main(force_gemini=args.force_gemini))
