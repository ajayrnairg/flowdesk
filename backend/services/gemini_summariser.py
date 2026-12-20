import logging
from google import genai
from core.config import settings
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_message
from services.content_cleaner import derive_title_from_text

logger = logging.getLogger(__name__)

gemini_retry = retry(
    stop=stop_after_attempt(5),
    wait=wait_exponential(multiplier=1, min=2, max=10),
    retry=retry_if_exception_message(match="429"),
    reraise=True,
)

# Initialize client globally
client = genai.Client(api_key=settings.GEMINI_API_KEY)


@gemini_retry
async def generate_summary(title: str, raw_text: str, content_type: str) -> str:
    """
    Uses Gemini to generate a strict 2-sentence factual summary of the content.
    Fails safely by returning an empty string.
    """
    if not raw_text:
        return ""

    truncated_text = raw_text[:4000]

    prompt = (
        f"You are summarising a saved {content_type} for a personal knowledge base.\n"
        f"Title: {title}\n"
        f"Content (truncated): {truncated_text}\n"
        f"Write exactly 2 concise, factual sentences explaining what this content covers. "
        f"Mention specific concepts, frameworks, or takeaways actually present in the text. "
        f"Never speculate with phrases like 'likely discusses'. Return only the 2 sentences."
    )

    try:
        response = await client.aio.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
        )
        return (response.text or "").strip()
    except Exception as e:
        logger.warning(f"Summary generation failed: {e}")
        return ""


async def generate_title(raw_text: str) -> str:
    """
    Generates a crisp short title (3-8 words) for a pasted note with no title.
    Falls back to a deterministic first-line extractor on any error.
    """
    if not raw_text or not raw_text.strip():
        return "Untitled Note"

    fallback = derive_title_from_text(raw_text)
    try:
        snippet = raw_text.strip()[:1200]
        prompt = (
            "Write a clear, concise title (3 to 8 words, no quotes, no trailing period) "
            "capturing the main topic of this note:\n\n"
            f"{snippet}"
        )
        response = await client.aio.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
        )
        candidate = (response.text or "").strip().strip('"').strip("'")
        if 3 <= len(candidate) <= 120:
            return candidate
    except Exception as e:
        logger.warning(f"Title generation failed, using fallback: {e}")

    return fallback
