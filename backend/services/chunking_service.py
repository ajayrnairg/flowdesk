from langchain_text_splitters import RecursiveCharacterTextSplitter


def chunk_text(text: str, chunk_size: int = 1000, chunk_overlap: int = 180) -> list[str]:
    """
    Splits cleaned text into overlapping chunks optimized for Gemini embeddings.
    """
    if not text or not text.strip():
        return []

    if len(text) < chunk_size:
        cleaned = text.strip()
        return [cleaned] if len(cleaned) >= 20 else []

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        separators=["\n\n", "\n", ". ", " ", ""],
    )

    raw_chunks = splitter.split_text(text)

    processed_chunks = []
    for chunk in raw_chunks:
        cleaned_chunk = chunk.strip()
        if len(cleaned_chunk) >= 40:
            processed_chunks.append(cleaned_chunk)

    return processed_chunks


def format_chunk_for_embedding(
    chunk: str,
    title: str | None = None,
    content_type: str | None = None,
    tags: list[str] | None = None,
    url: str | None = None,
) -> str:
    """
    Prepends document metadata header so vector embeddings carry document identity
    (e.g. repo names like `donnemartin/system-design-primer`, titles, and tags).
    """
    header_parts: list[str] = []
    if title:
        header_parts.append(f"Title: {title}")
    if content_type:
        header_parts.append(f"Type: {content_type}")
    if tags:
        header_parts.append(f"Tags: {', '.join(tags)}")
    if url:
        header_parts.append(f"Source: {url}")

    if not header_parts:
        return chunk
    return " | ".join(header_parts) + "\n\n" + chunk
