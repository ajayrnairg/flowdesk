import asyncio
import logging
import httpx
from google import genai
from google.genai import types
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_message
from youtube_transcript_api import YouTubeTranscriptApi
from youtube_transcript_api._errors import (
    AgeRestricted,
    InvalidVideoId,
    IpBlocked,
    NoTranscriptFound,
    RequestBlocked,
    TranscriptsDisabled,
    VideoUnavailable,
    VideoUnplayable,
)

from core.config import settings
from services.content_detector import extract_youtube_video_id

logger = logging.getLogger(__name__)

_gemini_client = genai.Client(api_key=settings.GEMINI_API_KEY)

_gemini_retry = retry(
    stop=stop_after_attempt(3),
    wait=wait_exponential(multiplier=1, min=2, max=10),
    retry=retry_if_exception_message(match="429"),
    reraise=True,
)


@_gemini_retry
async def fetch_youtube_transcript_with_gemini(url: str) -> dict:
    """
    Fallback extractor using Gemini's native YouTube URL understanding.
    Works from cloud IPs (e.g., Render) where youtube_transcript_api is blocked.
    """
    video_id = extract_youtube_video_id(url)
    if not video_id:
        return {"error": "invalid_youtube_url"}

    canonical_url = f"https://www.youtube.com/watch?v={video_id}"
    prompts = [
        (
            "Watch and listen to this YouTube video carefully, then write detailed, comprehensive "
            "notes capturing all the key explanations, steps, examples, frameworks, numbers, and "
            "takeaways covered by the speaker. Paraphrase in clear, readable paragraphs and bullet "
            "points rather than quoting the transcript word-for-word. Do not include video comments, "
            "sponsor reads, or YouTube UI text. If you cannot access the video at all, reply with "
            "exactly: VIDEO_UNAVAILABLE"
        ),
        (
            "Summarize this YouTube video in thorough detail in your own words, organized into "
            "logical sections covering every main concept, example, and conclusion discussed. "
            "Avoid verbatim quotes. If you cannot access the video, reply with exactly: VIDEO_UNAVAILABLE"
        ),
    ]

    video_part = types.Part.from_uri(file_uri=canonical_url, mime_type="video/mp4")

    for attempt, prompt in enumerate(prompts, 1):
        try:
            response = await _gemini_client.aio.models.generate_content(
                model="gemini-2.5-flash",
                contents=[video_part, prompt],
            )
            finish_reason = (
                str(response.candidates[0].finish_reason)
                if getattr(response, "candidates", None)
                else "UNKNOWN"
            )
            text = (response.text or "").strip()
            if text and text != "VIDEO_UNAVAILABLE":
                return {"raw_text": text}
            if "RECITATION" in finish_reason and attempt < len(prompts):
                logger.warning(
                    f"Gemini hit RECITATION on attempt {attempt} for {video_id}, retrying with paraphrase prompt..."
                )
                continue
            logger.warning(
                f"Gemini returned unavailable/empty content for {video_id} (finish_reason={finish_reason})"
            )
            return {"error": f"gemini_unavailable ({finish_reason})"}
        except Exception as e:
            logger.warning(
                f"Gemini YouTube fallback failed for {video_id}: {type(e).__name__}: {e}"
            )
            return {"error": f"gemini_error: {e}"}

    return {"error": "gemini_unavailable"}


def _fetch_transcript_sync(video_id: str):
    """Fetches English transcript first, falling back to any available language."""
    api = YouTubeTranscriptApi()
    try:
        return api.fetch(video_id, languages=("en",))
    except NoTranscriptFound:
        transcript_list = api.list(video_id)
        for t in transcript_list:
            if not t.is_generated:
                return t.fetch()
        for t in transcript_list:
            return t.fetch()
        raise


async def fetch_youtube_content(url: str) -> dict:
    """
    Fetches YouTube metadata via oEmbed and the transcript via youtube_transcript_api.
    """
    video_id = extract_youtube_video_id(url)
    if not video_id:
        return {"error": "invalid_youtube_url"}

    canonical_url = f"https://www.youtube.com/watch?v={video_id}"

    # 1. Fetch metadata via YouTube's public oEmbed endpoint
    title = ""
    cover_image_url = None
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                "https://www.youtube.com/oembed",
                params={"url": canonical_url, "format": "json"},
            )
            if resp.status_code == 200:
                data = resp.json()
                title = data.get("title", "")
                cover_image_url = data.get("thumbnail_url")
    except Exception as e:
        logger.warning(f"YouTube oEmbed failed for {video_id}: {e}")

    # 2. Fetch transcript (synchronous library, so we offload to a thread)
    try:
        transcript = await asyncio.to_thread(_fetch_transcript_sync, video_id)
        raw_text = " ".join([snippet.text for snippet in transcript.snippets])

        return {
            "title": title,
            "raw_text": raw_text,
            "cover_image_url": cover_image_url,
        }

    except (RequestBlocked, IpBlocked) as e:
        logger.warning(f"YouTube IP blocked for {video_id}: {type(e).__name__}")
        return {
            "title": title,
            "raw_text": "",
            "cover_image_url": cover_image_url,
            "error": "youtube_ip_blocked",
        }

    except (
        TranscriptsDisabled,
        NoTranscriptFound,
        VideoUnavailable,
        VideoUnplayable,
        AgeRestricted,
        InvalidVideoId,
    ) as e:
        logger.warning(f"No YouTube transcript available for {video_id}: {type(e).__name__}")
        return {
            "title": title,
            "raw_text": "",
            "cover_image_url": cover_image_url,
            "error": "no_transcript",
        }

    except Exception as e:
        error_str = str(e).lower()
        logger.warning(f"YouTube transcript error for {video_id}: {type(e).__name__}: {e}")
        if "blocking requests from your ip" in error_str or "ip belonging to a cloud provider" in error_str:
            return {
                "title": title,
                "raw_text": "",
                "cover_image_url": cover_image_url,
                "error": "youtube_ip_blocked",
            }
        return {
            "title": title,
            "raw_text": "",
            "cover_image_url": cover_image_url,
            "error": str(e),
        }