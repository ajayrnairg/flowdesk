import asyncio
import logging
from google import genai
from google.genai import types
from core.config import settings
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_message

logger = logging.getLogger(__name__)

# Retry strategy for Gemini API rate limits (429 errors)
gemini_retry = retry(
    stop=stop_after_attempt(6),
    wait=wait_exponential(multiplier=2, min=4, max=45),
    retry=retry_if_exception_message(match="429"),
    reraise=True,
    before_sleep=lambda retry_state: logger.warning(
        f"Rate limit hit (429). Retrying attempt {retry_state.attempt_number}..."
    ),
)

client = genai.Client(api_key=settings.GEMINI_API_KEY)


@gemini_retry
async def _embed_batch(batch: list[str]) -> list[list[float]]:
    """
    Embeds a single batch as SEPARATE Content objects.
    CRITICAL: gemini-embedding-2 treats a bare `list[str]` as ONE multimodal input
    and returns only 1 aggregated embedding! Wrapping each string in `types.Content`
    guarantees 1 embedding per chunk.
    """
    contents = [types.Content(parts=[types.Part.from_text(text=t)]) for t in batch]
    result = await client.aio.models.embed_content(
        model=settings.EMBEDDING_MODEL,
        contents=contents,
        config={
            "task_type": "RETRIEVAL_DOCUMENT",
            "output_dimensionality": 768,
        },
    )
    embeddings = [emb.values for emb in result.embeddings]
    if len(embeddings) != len(batch):
        raise RuntimeError(
            f"Embedding count mismatch: sent {len(batch)} chunks, received {len(embeddings)}"
        )
    return embeddings


async def embed_texts(texts: list[str]) -> list[list[float]]:
    """Generates one 768-dim embedding per text chunk, respecting free-tier TPM limits."""
    if not texts:
        return []

    all_embeddings: list[list[float]] = []
    batch_size = 15

    try:
        for i in range(0, len(texts), batch_size):
            batch = texts[i : i + batch_size]
            batch_embs = await _embed_batch(batch)
            all_embeddings.extend(batch_embs)
            if i + batch_size < len(texts):
                await asyncio.sleep(3.0)
        return all_embeddings
    except Exception as e:
        logger.error(f"Failed to embed text batch: {e}")
        raise


@gemini_retry
async def embed_query(query: str) -> list[float]:
    """Generates a 768-dim query embedding optimized for retrieval."""
    try:
        result = await client.aio.models.embed_content(
            model=settings.EMBEDDING_MODEL,
            contents=query,
            config={
                "task_type": "RETRIEVAL_QUERY",
                "output_dimensionality": 768,
            },
        )
        return result.embeddings[0].values
    except Exception as e:
        logger.error(f"Failed to embed query: {e}")
        raise
