import hashlib
import json
import logging
from uuid import UUID
from upstash_redis import Redis

from core.config import settings

logger = logging.getLogger(__name__)

# Initialize Upstash Redis REST client only when configured
redis: Redis | None = None
if settings.UPSTASH_REDIS_REST_URL and settings.UPSTASH_REDIS_REST_TOKEN:
    try:
        redis = Redis(
            url=settings.UPSTASH_REDIS_REST_URL,
            token=settings.UPSTASH_REDIS_REST_TOKEN,
        )
    except Exception as e:
        logger.warning(f"Failed to initialize Redis client: {e}")


def _get_search_version(user_id: UUID) -> int:
    if not redis:
        return 0
    try:
        val = redis.get(f"search_ver:{user_id}")
        return int(val) if val is not None else 0
    except Exception:
        return 0


def _build_cache_key(user_id: UUID, query: str, content_type: str | None = None) -> str:
    ver = _get_search_version(user_id)
    normalized = f"{query.lower().strip()}|type={(content_type or 'all').lower()}"
    query_hash = hashlib.md5(normalized.encode()).hexdigest()
    return f"search:{user_id}:v{ver}:{query_hash}"


async def get_cached_search(
    user_id: UUID, query: str, content_type: str | None = None
) -> dict | None:
    """Retrieves a versioned cached search result from Upstash Redis."""
    if not redis:
        return None
    try:
        cache_key = _build_cache_key(user_id, query, content_type)
        value = redis.get(cache_key)
        if value:
            if isinstance(value, str):
                return json.loads(value)
            return value
    except Exception as e:
        logger.warning(f"Cache read failed for user {user_id}: {e}")
    return None


async def cache_search_result(
    user_id: UUID,
    query: str,
    result: dict,
    content_type: str | None = None,
    ttl_seconds: int = 3600,
):
    """Caches a versioned search result in Upstash Redis."""
    if not redis:
        return
    try:
        cache_key = _build_cache_key(user_id, query, content_type)
        serialized_result = json.dumps(result, default=str)
        redis.set(cache_key, serialized_result, ex=ttl_seconds)
    except Exception as e:
        logger.warning(f"Cache write failed for user {user_id}: {e}")


async def invalidate_user_search_cache(user_id: UUID):
    """
    O(1) search cache invalidation by bumping the user's cache version key.
    Ensures newly pasted notes, edits, deletes, and re-indexes appear immediately.
    """
    if not redis:
        return
    try:
        redis.incr(f"search_ver:{user_id}")
    except Exception as e:
        logger.warning(f"Cache invalidation failed for user {user_id}: {e}")
