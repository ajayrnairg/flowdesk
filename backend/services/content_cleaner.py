import re

_YOUTUBE_COUNT_PREFIX_RE = re.compile(r"^\(\d+\)\s*")
_MD_LINK_RE = re.compile(r"\[([^\]]+)\]\((?:https?://|/|#)[^)]*\)")
_RAW_URL_RE = re.compile(r"https?://\S+")
_MD_IMAGE_RE = re.compile(r"!\[[^\]]*\]\([^)]*\)")
_MD_HEADING_RE = re.compile(r"^\s{0,3}#{1,6}\s+", re.MULTILINE)
_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")
_MULTI_SPACE_RE = re.compile(r"[ \t]{2,}")


def clean_title(title: str | None, content_type: str | None = None) -> str | None:
    """Strips noisy browser-tab prefixes like '(722) ' and trailing ' / X' noise."""
    if not title:
        return title
    cleaned = title.strip()
    if content_type == "youtube" or cleaned.endswith(" - YouTube"):
        cleaned = _YOUTUBE_COUNT_PREFIX_RE.sub("", cleaned)
        cleaned = re.sub(r"\s*-\s*YouTube$", "", cleaned).strip()
    if content_type == "twitter":
        cleaned = re.sub(r"\s*/\s*X$", "", cleaned).strip()
        cleaned = _RAW_URL_RE.sub("", cleaned).strip()
        if len(cleaned) > 140:
            cleaned = cleaned[:137].rsplit(" ", 1)[0] + "…"
    return cleaned or title.strip()


def clean_text_for_indexing(raw_text: str, content_type: str | None = None) -> str:
    """
    Removes common web/markdown boilerplate before chunking so embeddings focus
    on real knowledge instead of nav menus, images, and raw URLs.
    """
    if not raw_text:
        return ""

    text = raw_text.replace("\r\n", "\n").replace("\r", "\n")
    # Remove markdown images (badges, banners, shields.io)
    text = _MD_IMAGE_RE.sub("", text)
    # Convert markdown links to their readable anchor text (keep meaning, drop URL noise)
    text = _MD_LINK_RE.sub(r"\1", text)

    lines = text.split("\n")
    cleaned_lines: list[str] = []
    youtube_noise_markers = (
        "skip navigation",
        "search with your voice",
        "sign in to like this video",
        "tap to unmute",
        "include playlist",
        "an error occurred while retrieving sharing",
    )

    for line in lines:
        stripped = line.strip()
        if not stripped:
            cleaned_lines.append("")
            continue

        # Drop pure URL lines
        if re.fullmatch(r"https?://\S+", stripped):
            continue

        # Drop YouTube Chrome/nav boilerplate when Jina scraped the watch page
        if content_type == "youtube":
            low = stripped.lower()
            if any(marker in low for marker in youtube_noise_markers):
                continue

        # Drop pure badge / HTML tag lines or separator lines
        if re.fullmatch(r"[|\-=*_~`:\s]+", stripped):
            continue

        cleaned_lines.append(line)

    result = "\n".join(cleaned_lines)
    result = _MULTI_NEWLINE_RE.sub("\n\n", result).strip()
    return result


def clean_excerpt_for_display(text: str, max_chars: int = 240) -> str:
    """Produces a clean plain-text excerpt truncated on a word boundary."""
    if not text:
        return ""
    s = _MD_IMAGE_RE.sub("", text)
    s = _MD_LINK_RE.sub(r"\1", s)
    s = _RAW_URL_RE.sub("", s)
    s = _MD_HEADING_RE.sub("", s)
    s = s.replace("**", "").replace("__", "").replace("`", "")
    s = re.sub(r"^\s*[-*•]\s+", "", s, flags=re.MULTILINE)
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) <= max_chars:
        return s
    cut = s[:max_chars].rsplit(" ", 1)[0]
    return (cut if len(cut) > max_chars * 0.5 else s[:max_chars]).rstrip(".,;:-") + "…"


def derive_title_from_text(raw_text: str) -> str:
    """Deterministic fallback title for pasted notes when no title is provided."""
    for line in raw_text.splitlines():
        stripped = _MD_HEADING_RE.sub("", line).strip()
        stripped = stripped.replace("**", "").replace("__", "").strip()
        if len(stripped) >= 3:
            if len(stripped) <= 80:
                return stripped
            return stripped[:77].rsplit(" ", 1)[0] + "…"
    return "Untitled Note"
