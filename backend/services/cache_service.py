import hashlib
import json
import logging
import time
from uuid import UUID
from upstash_redis import Redis

from core.config import settings

logger = logging.getLogger(__name__)

# 30 days: safe because every Library mutation bumps `search_ver:{user_id}` for
# instant O(1) invalidation, while still reaping old versioned keys within the
# 250 MB Upstash free-tier memory budget.
DEFAULT_CACHE_TTL_SECONDS = 30 * 24 * 3600  # 2,592,000s (30 days)
KEEPALIVE_INTERVAL_SECONDS = 12 * 3600      # Ping at most once every 12h (~60 cmds/month)

_last_keepalive_ts: float = 0.0

redis: Redis | None = None
if settings.UPSTASH_REDIS_REST_URL and settings.UPSTASH_REDIS_REST_TOKEN:
    try:
        redis = Redis(
            url=settings.UPSTASH_REDIS_REST_URL,
            token=settings.UPSTASH_REDIS_REST_TOKEN,
        )
    except Exception as e:
        logger.warning(f"Failed to initialize Redis client: {e}")


def maybe_keepalive_redis(min_interval_seconds: int = KEEPALIVE_INTERVAL_SECONDS) -> bool:
    """
    Sends a lightweight SET keepalive to Upstash Redis at most once per 12h.
    Triggered from /health so UptimeRobot prevents Upstash's ~30-day inactivity
    deletion (~60 cmds/month out of 500,000 free) WITHOUT touching Neon Postgres.
    """
    global _last_keepalive_ts
    if not redis:
        return False

    now = time.monotonic()
    if _last_keepalive_ts > 0 and (now - _last_keepalive_ts) < min_interval_seconds:
        return False

    try:
        redis.set("flowdesk:keepalive", str(int(time.time())), ex=86400)
        _last_keepalive_ts = now
        logger.info("Upstash Redis keepalive ping sent.")
        return True
    except Exception as e:
        logger.warning(f"Redis keepalive ping failed: {e}")
        return False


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
    """Retrieves a versioned cached search result from Upstash Redis and records hit/miss."""
    if not redis:
        return None
    try:
        cache_key = _build_cache_key(user_id, query, content_type)
        value = redis.get(cache_key)
        if value:
            try:
                redis.incr(f"stats:{user_id}:search_hits")
            except Exception:
                pass
            if isinstance(value, str):
                return json.loads(value)
            return value
        try:
            redis.incr(f"stats:{user_id}:search_misses")
        except Exception:
            pass
    except Exception as e:
        logger.warning(f"Cache read failed for user {user_id}: {e}")
    return None


async def cache_search_result(
    user_id: UUID,
    query: str,
    result: dict,
    content_type: str | None = None,
    ttl_seconds: int = DEFAULT_CACHE_TTL_SECONDS,
):
    """Caches a versioned search result in Upstash Redis (default: 30 days)."""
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


def check_rate_limit(bucket_key: str, limit: int = 20, window_seconds: int = 60) -> tuple[bool, int]:
    """
    Fixed-window atomic Redis rate limiter protecting Gemini free-tier quota.
    Returns (allowed, retry_after_seconds). Fails open if Redis is unavailable.
    """
    if not redis:
        return True, 0
    try:
        key = f"rl:{bucket_key}"
        count = redis.incr(key)
        if count == 1:
            redis.expire(key, window_seconds)
        if count > limit:
            ttl = redis.ttl(key)
            return False, max(1, int(ttl) if ttl and ttl > 0 else window_seconds)
        return True, 0
    except Exception as e:
        logger.warning(f"Rate limiter check failed (failing open): {e}")
        return True, 0


def get_cache_stats(user_id: UUID) -> dict:
    """Returns lightweight search cache hit/miss observability metrics."""
    if not redis:
        return {
            "redis_connected": False,
            "hits": 0,
            "misses": 0,
            "hit_rate_pct": 0.0,
            "ttl_days": DEFAULT_CACHE_TTL_SECONDS // 86400,
        }
    try:
        hits = int(redis.get(f"stats:{user_id}:search_hits") or 0)
        misses = int(redis.get(f"stats:{user_id}:search_misses") or 0)
        total = hits + misses
        rate = round((hits / total) * 100, 1) if total > 0 else 0.0
        return {
            "redis_connected": True,
            "hits": hits,
            "misses": misses,
            "hit_rate_pct": rate,
            "ttl_days": DEFAULT_CACHE_TTL_SECONDS // 86400,
        }
    except Exception:
        return {
            "redis_connected": False,
            "hits": 0,
            "misses": 0,
            "hit_rate_pct": 0.0,
            "ttl_days": DEFAULT_CACHE_TTL_SECONDS // 86400,
        }
