import logging
from google import genai
from core.config import settings
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_message

logger = logging.getLogger(__name__)

gemini_retry = retry(
    stop=stop_after_attempt(5),
    wait=wait_exponential(multiplier=1, min=2, max=10),
    retry=retry_if_exception_message(match="429"),
    reraise=True,
)

client = genai.Client(api_key=settings.GEMINI_API_KEY)


@gemini_retry
async def synthesise_answer(query: str, chunks: list[dict]) -> str:
    """
    Generates a grounded, concise answer strictly from retrieved KB sources,
    citing unique documents inline as [1], [2], etc.
    """
    if not chunks:
        return (
            "I could not find relevant information in your knowledge base for this query. "
            "Try pasting notes or saving more content related to this topic."
        )

    context_parts = []
    for chunk in chunks:
        cit = chunk.get("citation_index", 1)
        context_parts.append(
            f"[{cit}] {chunk['item_title']} ({chunk['item_content_type']})\n"
            f"{chunk['chunk_text'][:1200]}"
        )

    context = "\n\n---\n\n".join(context_parts)

    prompt = f"""You are FlowDesk's personal knowledge assistant.
Answer the user's query using ONLY the saved sources below. Do not invent outside facts.

Rules:
- Synthesize across ALL relevant sources provided — don't ignore a source just because its title carries the topic!
- Cite sources inline using short bracketed numbers matching the source label, like [1] or [2].
- If some sources are relevant and others are tangential, briefly summarize what the relevant ones cover and ignore noise.
- If truly none of the sources relate to the query, say so plainly in 1–2 sentences.
- Keep the answer crisp and scannable (bullet points or 3–6 concise sentences).

USER QUERY: {query}

SOURCES:
{context}

ANSWER:"""

    try:
        response = await client.aio.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
        )
        return (response.text or "").strip()
    except Exception as e:
        logger.error(f"Synthesis failed: {e}")
        return "Could not generate an AI summary right now. Here are the matching sources from your knowledge base:"
