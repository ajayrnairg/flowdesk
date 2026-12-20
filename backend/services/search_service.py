import logging
import re
from collections import defaultdict
from uuid import UUID
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import func, cast, or_, text
from pgvector.sqlalchemy import Vector

from models.knowledge_chunk import KnowledgeChunk
from models.knowledge import KnowledgeItem
from services.embedding_service import embed_query
from services.content_cleaner import clean_excerpt_for_display

logger = logging.getLogger(__name__)

_RRF_K = 60
_MAX_CHUNKS_PER_ITEM = 2
_MAX_SYNTHESIS_CHUNKS = 10
_MAX_GROUPED_ITEMS = 12

_STOPWORDS = {
    "a", "an", "the", "is", "are", "was", "were", "in", "on", "at", "to", "for",
    "of", "and", "or", "with", "about", "what", "how", "why", "when", "where",
    "i", "my", "me", "that", "this", "from", "all", "saved", "show", "find",
    "tell", "explain", "give", "concepts", "concept",
}


def _extract_terms(query: str) -> list[str]:
    tokens = re.findall(r"[a-zA-Z0-9][a-zA-Z0-9_-]{1,}", query.lower())
    meaningful = [t for t in tokens if t not in _STOPWORDS]
    return meaningful or tokens


async def _run_vector_search(
    query_vector: list[float],
    user_id: UUID,
    db: AsyncSession,
    content_type: str | None = None,
    limit: int = 30,
) -> list[tuple[KnowledgeChunk, float]]:
    stmt = (
        select(
            KnowledgeChunk,
            func.cosine_distance(
                KnowledgeChunk.embedding,
                cast(query_vector, Vector(768)),
            ).label("distance"),
        )
        .join(KnowledgeItem, KnowledgeItem.id == KnowledgeChunk.knowledge_item_id)
        .where(KnowledgeChunk.user_id == user_id)
        .where(KnowledgeChunk.embedding.is_not(None))
    )
    if content_type:
        stmt = stmt.where(KnowledgeItem.content_type == content_type)
    stmt = stmt.order_by("distance").limit(limit)
    res = await db.execute(stmt)
    return [(row.KnowledgeChunk, float(row.distance)) for row in res.all()]


async def _run_fts_chunk_search(
    query: str,
    user_id: UUID,
    db: AsyncSession,
    content_type: str | None = None,
    limit: int = 30,
) -> list[tuple[KnowledgeChunk, float]]:
    """Postgres full-text search over chunk_text using GIN tsvector index."""
    dialect = db.bind.dialect.name if db.bind else "postgresql"
    if dialect != "postgresql":
        return []

    ts_query = func.websearch_to_tsquery("english", query)
    ts_vec = func.to_tsvector("english", KnowledgeChunk.chunk_text)
    rank = func.ts_rank_cd(ts_vec, ts_query).label("rank")

    stmt = (
        select(KnowledgeChunk, rank)
        .join(KnowledgeItem, KnowledgeItem.id == KnowledgeChunk.knowledge_item_id)
        .where(KnowledgeChunk.user_id == user_id)
        .where(ts_vec.op("@@")(ts_query))
    )
    if content_type:
        stmt = stmt.where(KnowledgeItem.content_type == content_type)
    stmt = stmt.order_by(rank.desc()).limit(limit)

    res = await db.execute(stmt)
    return [(row.KnowledgeChunk, float(row.rank)) for row in res.all()]


async def _run_item_keyword_search(
    query: str,
    user_id: UUID,
    db: AsyncSession,
    content_type: str | None = None,
    limit: int = 20,
) -> list[KnowledgeItem]:
    """
    Finds matching parent items directly by title, summary, URL, tags, or body
    so items like `donnemartin/system-design-primer` are NEVER missed even if
    their TOC vector looks far from the query.
    """
    terms = _extract_terms(query)
    if not terms:
        return []

    filters = []
    # Full phrase boost / match
    phrase = f"%{query.strip()}%"
    filters.append(KnowledgeItem.title.ilike(phrase))
    filters.append(KnowledgeItem.summary.ilike(phrase))
    filters.append(KnowledgeItem.url.ilike(phrase))

    for term in terms[:5]:
        pat = f"%{term}%"
        filters.append(KnowledgeItem.title.ilike(pat))
        filters.append(KnowledgeItem.url.ilike(pat))
        filters.append(KnowledgeItem.summary.ilike(pat))
        filters.append(KnowledgeItem.raw_text.ilike(pat))

    stmt = (
        select(KnowledgeItem)
        .where(KnowledgeItem.user_id == user_id)
        .where(or_(*filters))
    )
    if content_type:
        stmt = stmt.where(KnowledgeItem.content_type == content_type)
    stmt = stmt.limit(limit)

    res = await db.execute(stmt)
    items = list(res.scalars().all())

    # Score items by how many meaningful terms match title/url/tags/summary/raw_text
    def _kw_score(item: KnowledgeItem) -> int:
        title_l = (item.title or "").lower()
        url_l = (item.url or "").lower()
        tags_l = " ".join(item.tags or []).lower()
        summary_l = (item.summary or "").lower()
        raw_l = (item.raw_text or "").lower()
        score = 0
        for t in terms:
            if t in title_l:
                score += 10
            if t in url_l:
                score += 8
            if t in tags_l:
                score += 7
            if t in summary_l:
                score += 4
            if t in raw_l:
                score += 1
        return score

    ranked = [(item, _kw_score(item)) for item in items]
    ranked = [r for r in ranked if r[1] > 0]
    ranked.sort(key=lambda r: r[1], reverse=True)
    return [r[0] for r in ranked]


async def hybrid_search(
    query: str,
    user_id: UUID,
    db: AsyncSession,
    content_type: str | None = None,
    top_k: int = _MAX_SYNTHESIS_CHUNKS,
) -> tuple[list[dict], list[dict]]:
    """
    Hybrid retrieval combining:
      1. pgvector cosine similarity (semantic)
      2. Postgres full-text search (keyword on chunks)
      3. Direct item-level keyword matching (title/URL/tags/summary/body)
    Merged via Reciprocal Rank Fusion (RRF) with per-document diversity capping.

    Returns:
      (synthesis_chunks, grouped_items)
    """
    terms = _extract_terms(query)

    # 1. Run vector search (gracefully tolerate embedding outage -> fallback to keyword!)
    vec_hits: list[tuple[KnowledgeChunk, float]] = []
    try:
        query_vector = await embed_query(query)
        vec_hits = await _run_vector_search(query_vector, user_id, db, content_type=content_type, limit=30)
    except Exception as e:
        logger.warning(f"Vector search failed, falling back to keyword-only: {e}")

    # 2. Run FTS chunk search
    fts_hits: list[tuple[KnowledgeChunk, float]] = []
    try:
        fts_hits = await _run_fts_chunk_search(query, user_id, db, content_type=content_type, limit=30)
    except Exception as e:
        logger.warning(f"FTS chunk search failed: {e}")

    # 3. Run direct item-level keyword search
    kw_items: list[KnowledgeItem] = []
    try:
        kw_items = await _run_item_keyword_search(query, user_id, db, content_type=content_type, limit=20)
    except Exception as e:
        logger.warning(f"Item keyword search failed: {e}")

    if not vec_hits and not fts_hits and not kw_items:
        return [], []

    # 4. Merge chunk scores via RRF
    chunk_map: dict[UUID, KnowledgeChunk] = {}
    chunk_rrf: dict[UUID, float] = defaultdict(float)
    chunk_distance: dict[UUID, float] = {}
    chunk_sources: dict[UUID, set[str]] = defaultdict(set)

    for rank, (chunk, dist) in enumerate(vec_hits, start=1):
        chunk_map[chunk.id] = chunk
        chunk_distance[chunk.id] = dist
        chunk_sources[chunk.id].add("semantic")
        chunk_rrf[chunk.id] += 1.0 / (_RRF_K + rank)

    for rank, (chunk, _fts_rank) in enumerate(fts_hits, start=1):
        chunk_map[chunk.id] = chunk
        chunk_sources[chunk.id].add("keyword")
        chunk_rrf[chunk.id] += 1.25 / (_RRF_K + rank)

    # Fetch parent items for all candidate chunks + keyword items
    parent_ids = {c.knowledge_item_id for c in chunk_map.values()} | {i.id for i in kw_items}
    item_stmt = select(KnowledgeItem).where(
        KnowledgeItem.id.in_(parent_ids),
        KnowledgeItem.user_id == user_id,
    )
    item_res = await db.execute(item_stmt)
    item_map = {item.id: item for item in item_res.scalars().all()}

    # Boost chunks whose parent item matched keyword search directly (title/URL/tags!)
    kw_item_rank = {item.id: rank for rank, item in enumerate(kw_items, start=1)}
    for cid, chunk in chunk_map.items():
        if chunk.knowledge_item_id in kw_item_rank:
            r = kw_item_rank[chunk.knowledge_item_id]
            chunk_rrf[cid] += 1.5 / (_RRF_K + r)
            chunk_sources[cid].add("keyword")

    # Sort all candidate chunks by fused RRF score
    sorted_cids = sorted(chunk_rrf.keys(), key=lambda cid: chunk_rrf[cid], reverse=True)

    # Apply per-item diversity cap (max 2 chunks per item!)
    item_chunk_counts: dict[UUID, int] = defaultdict(int)
    selected_chunks: list[dict] = []
    grouped_map: dict[UUID, dict] = {}

    for cid in sorted_cids:
        chunk = chunk_map[cid]
        parent = item_map.get(chunk.knowledge_item_id)
        if not parent:
            continue

        # Skip weak semantic-only noise unless it's genuinely close or keyword-matched
        dist = chunk_distance.get(cid)
        is_kw = "keyword" in chunk_sources[cid]
        if dist is not None and not is_kw and (1.0 - dist) < 0.50:
            continue

        if item_chunk_counts[parent.id] >= _MAX_CHUNKS_PER_ITEM:
            continue

        match_flags = chunk_sources[cid]
        match_type = (
            "hybrid"
            if ("semantic" in match_flags and "keyword" in match_flags)
            else ("keyword" if "keyword" in match_flags else "semantic")
        )
        similarity = round(1.0 - dist, 4) if dist is not None else round(min(0.95, 0.70 + chunk_rrf[cid] * 5), 4)
        excerpt = clean_excerpt_for_display(chunk.chunk_text, max_chars=240)

        item_chunk_counts[parent.id] += 1
        chunk_entry = {
            "chunk_text": chunk.chunk_text,
            "chunk_index": chunk.chunk_index,
            "distance": dist if dist is not None else 0.25,
            "similarity_score": similarity,
            "rrf_score": round(chunk_rrf[cid], 5),
            "match_type": match_type,
            "knowledge_item_id": parent.id,
            "item_title": parent.title or "Untitled",
            "item_url": parent.url,
            "item_content_type": parent.content_type,
            "chunk_excerpt": excerpt,
        }

        if len(selected_chunks) < top_k:
            selected_chunks.append(chunk_entry)

        if parent.id not in grouped_map:
            grouped_map[parent.id] = {
                "knowledge_item_id": parent.id,
                "title": parent.title or "Untitled",
                "content_type": parent.content_type,
                "url": parent.url,
                "summary": parent.summary,
                "tags": parent.tags,
                "score": round(chunk_rrf[cid], 5),
                "match_type": match_type,
                "excerpts": [excerpt] if excerpt else [],
            }
        else:
            if match_type == "hybrid":
                grouped_map[parent.id]["match_type"] = "hybrid"
            if excerpt and excerpt not in grouped_map[parent.id]["excerpts"]:
                grouped_map[parent.id]["excerpts"].append(excerpt)

    # Ensure strong keyword-matched items (e.g., missing chunks or unindexed items) appear too!
    for rank, item in enumerate(kw_items, start=1):
        if item.id in grouped_map:
            continue
        if len(grouped_map) >= _MAX_GROUPED_ITEMS:
            break
        raw_snippet = item.summary or item.raw_text or ""
        # Try to center snippet around the first matched term
        low = raw_snippet.lower()
        pos = -1
        for t in terms:
            found = low.find(t)
            if found != -1:
                pos = found
                break
        if pos > 60:
            raw_snippet = raw_snippet[max(0, pos - 60) : pos + 260]
        excerpt = clean_excerpt_for_display(raw_snippet, max_chars=240)
        kw_rrf = 1.5 / (_RRF_K + rank)

        grouped_map[item.id] = {
            "knowledge_item_id": item.id,
            "title": item.title or "Untitled",
            "content_type": item.content_type,
            "url": item.url,
            "summary": item.summary,
            "tags": item.tags,
            "score": round(kw_rrf, 5),
            "match_type": "keyword",
            "excerpts": [excerpt] if excerpt else [],
        }

        if len(selected_chunks) < top_k and raw_snippet.strip():
            selected_chunks.append({
                "chunk_text": (item.raw_text or item.summary or "")[:1200],
                "chunk_index": 0,
                "distance": 0.25,
                "similarity_score": round(min(0.95, 0.72 + kw_rrf * 4), 4),
                "rrf_score": round(kw_rrf, 5),
                "match_type": "keyword",
                "knowledge_item_id": item.id,
                "item_title": item.title or "Untitled",
                "item_url": item.url,
                "item_content_type": item.content_type,
                "chunk_excerpt": excerpt,
            })

    # Assign 1-based citation numbers per UNIQUE item in synthesis order
    item_to_citation: dict[UUID, int] = {}
    for ch in selected_chunks:
        iid = ch["knowledge_item_id"]
        if iid not in item_to_citation:
            item_to_citation[iid] = len(item_to_citation) + 1
        ch["citation_index"] = item_to_citation[iid]

    # Sort grouped items by score descending, limit to _MAX_GROUPED_ITEMS
    grouped_list = sorted(grouped_map.values(), key=lambda g: g["score"], reverse=True)[
        :_MAX_GROUPED_ITEMS
    ]
    for g in grouped_list:
        g["citation_index"] = item_to_citation.get(g["knowledge_item_id"])

    return selected_chunks, grouped_list


async def semantic_search(query: str, user_id: UUID, db: AsyncSession, top_k: int = 5) -> list[dict]:
    """Backward-compatible wrapper returning diverse top chunks from hybrid_search."""
    chunks, _ = await hybrid_search(query, user_id, db, top_k=top_k)
    return chunks
