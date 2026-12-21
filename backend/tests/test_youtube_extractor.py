from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from youtube_transcript_api._errors import IpBlocked, NoTranscriptFound, RequestBlocked

from services.content_detector import extract_youtube_video_id
from services.ingestion_orchestrator import run_ingestion_pipeline
from services.youtube_extractor import (
    fetch_youtube_content,
    fetch_youtube_transcript_with_gemini,
)
from tests.conftest import TestingSessionLocal
from models.knowledge import KnowledgeItem, ItemStatus
from models.user import User


@pytest.mark.parametrize(
    "url,expected",
    [
        ("https://www.youtube.com/watch?v=abc123", "abc123"),
        ("https://www.youtube.com/watch?v=abc123&t=42s", "abc123"),
        ("https://m.youtube.com/watch?v=abc123", "abc123"),
        ("https://youtu.be/abc123", "abc123"),
        ("https://youtu.be/abc123/?si=xyz", "abc123"),
        ("https://www.youtube.com/shorts/short99", "short99"),
        ("https://www.youtube.com/embed/emb88", "emb88"),
        ("https://www.youtube.com/live/live77", "live77"),
        ("https://example.com/not-youtube", None),
    ],
)
def test_extract_youtube_video_id(url, expected):
    assert extract_youtube_video_id(url) == expected


@pytest.mark.asyncio
async def test_fetch_youtube_content_ip_blocked(mocker):
    mock_resp = MagicMock(status_code=200)
    mock_resp.json.return_value = {"title": "Test Video", "thumbnail_url": "http://thumb.jpg"}
    mock_client = AsyncMock()
    mock_client.get.return_value = mock_resp
    mock_client.__aenter__.return_value = mock_client
    mock_client.__aexit__.return_value = None
    mocker.patch("services.youtube_extractor.httpx.AsyncClient", return_value=mock_client)
    mocker.patch(
        "services.youtube_extractor._fetch_transcript_sync",
        side_effect=IpBlocked("abc123"),
    )

    result = await fetch_youtube_content("https://www.youtube.com/watch?v=abc123&t=10s")
    assert result["error"] == "youtube_ip_blocked"
    assert result["title"] == "Test Video"
    assert result["cover_image_url"] == "http://thumb.jpg"
    mock_client.get.assert_awaited_once_with(
        "https://www.youtube.com/oembed",
        params={"url": "https://www.youtube.com/watch?v=abc123", "format": "json"},
    )


@pytest.mark.asyncio
async def test_fetch_youtube_content_request_blocked(mocker):
    mocker.patch(
        "services.youtube_extractor._fetch_transcript_sync",
        side_effect=RequestBlocked("abc123"),
    )
    mock_client = AsyncMock()
    mock_client.get.side_effect = RuntimeError("oembed down")
    mock_client.__aenter__.return_value = mock_client
    mock_client.__aexit__.return_value = None
    mocker.patch("services.youtube_extractor.httpx.AsyncClient", return_value=mock_client)

    result = await fetch_youtube_content("https://youtu.be/abc123")
    assert result["error"] == "youtube_ip_blocked"


@pytest.mark.asyncio
async def test_fetch_youtube_content_language_fallback(mocker):
    mock_resp = MagicMock(status_code=200)
    mock_resp.json.return_value = {"title": "Hindi Video", "thumbnail_url": None}
    mock_client = AsyncMock()
    mock_client.get.return_value = mock_resp
    mock_client.__aenter__.return_value = mock_client
    mock_client.__aexit__.return_value = None
    mocker.patch("services.youtube_extractor.httpx.AsyncClient", return_value=mock_client)

    mock_transcript = MagicMock()
    mock_transcript.is_generated = False
    mock_transcript.fetch.return_value = SimpleNamespace(
        snippets=[SimpleNamespace(text="Namaste"), SimpleNamespace(text="dosto")]
    )

    mock_api = MagicMock()
    mock_api.fetch.side_effect = NoTranscriptFound("abc123", ["en"], MagicMock())
    mock_api.list.return_value = [mock_transcript]
    mocker.patch("services.youtube_extractor.YouTubeTranscriptApi", return_value=mock_api)

    result = await fetch_youtube_content("https://www.youtube.com/watch?v=abc123")
    assert "error" not in result
    assert result["raw_text"] == "Namaste dosto"


@pytest.mark.asyncio
async def test_fetch_youtube_transcript_with_gemini_success(mocker):
    mock_generate = AsyncMock(return_value=SimpleNamespace(text="Hello from Gemini transcript."))
    mocker.patch(
        "services.youtube_extractor._gemini_client.aio.models.generate_content",
        mock_generate,
    )

    result = await fetch_youtube_transcript_with_gemini("https://youtu.be/abc123?si=999")
    assert result == {"raw_text": "Hello from Gemini transcript."}
    called_kwargs = mock_generate.await_args.kwargs
    assert called_kwargs["model"] == "gemini-2.5-flash"
    part = called_kwargs["contents"][0]
    assert part.file_data.file_uri == "https://www.youtube.com/watch?v=abc123"


@pytest.mark.asyncio
async def test_fetch_youtube_transcript_with_gemini_unavailable(mocker):
    mock_generate = AsyncMock(
        return_value=SimpleNamespace(
            text="VIDEO_UNAVAILABLE",
            candidates=[SimpleNamespace(finish_reason="STOP")],
        )
    )
    mocker.patch(
        "services.youtube_extractor._gemini_client.aio.models.generate_content",
        mock_generate,
    )

    result = await fetch_youtube_transcript_with_gemini("https://www.youtube.com/watch?v=abc123")
    assert result["error"].startswith("gemini_unavailable")


@pytest.mark.asyncio
async def test_fetch_youtube_transcript_with_gemini_retries_on_recitation(mocker):
    mock_generate = AsyncMock(
        side_effect=[
            SimpleNamespace(text="", candidates=[SimpleNamespace(finish_reason="FinishReason.RECITATION")]),
            SimpleNamespace(text="Paraphrased detailed notes.", candidates=[SimpleNamespace(finish_reason="STOP")]),
        ]
    )
    mocker.patch(
        "services.youtube_extractor._gemini_client.aio.models.generate_content",
        mock_generate,
    )

    result = await fetch_youtube_transcript_with_gemini("https://www.youtube.com/watch?v=abc123")
    assert result == {"raw_text": "Paraphrased detailed notes."}
    assert mock_generate.await_count == 2


@pytest.mark.asyncio
async def test_orchestrator_uses_gemini_not_jina_on_youtube_ip_block(test_user: User, mocker):
    async with TestingSessionLocal() as db:
        item = KnowledgeItem(
            user_id=test_user.id,
            url="https://www.youtube.com/watch?v=abc123",
            content_type="youtube",
            status=ItemStatus.PENDING.value,
            is_processed=False,
        )
        db.add(item)
        await db.commit()
        await db.refresh(item)
        item_id = item.id

    mock_jina = mocker.patch("services.ingestion_orchestrator.fetch_with_jina", new_callable=AsyncMock)
    mocker.patch(
        "services.ingestion_orchestrator.fetch_youtube_content",
        new_callable=AsyncMock,
        return_value={
            "title": "My Video",
            "raw_text": "",
            "cover_image_url": "http://thumb.jpg",
            "error": "youtube_ip_blocked",
        },
    )
    mocker.patch(
        "services.ingestion_orchestrator.fetch_youtube_transcript_with_gemini",
        new_callable=AsyncMock,
        return_value={"raw_text": "Actual spoken transcript via Gemini."},
    )
    mocker.patch(
        "services.ingestion_orchestrator.generate_summary",
        new_callable=AsyncMock,
        return_value="Summary of actual transcript.",
    )
    mocker.patch("services.ingestion_orchestrator.auto_add_to_collection", new_callable=AsyncMock)
    mocker.patch("services.ingestion_orchestrator.index_knowledge_item", new_callable=AsyncMock)
    mocker.patch("services.ingestion_orchestrator.invalidate_user_search_cache", new_callable=AsyncMock)

    async with TestingSessionLocal() as db:
        await run_ingestion_pipeline(item_id, db)

    async with TestingSessionLocal() as db:
        updated = await db.get(KnowledgeItem, item_id)
        assert updated.status == ItemStatus.DONE.value
        assert updated.raw_text == "Actual spoken transcript via Gemini."
        assert updated.title == "My Video"
        assert updated.cover_image_url == "http://thumb.jpg"

    mock_jina.assert_not_awaited()


@pytest.mark.asyncio
async def test_orchestrator_marks_failed_when_gemini_also_fails(test_user: User, mocker):
    async with TestingSessionLocal() as db:
        item = KnowledgeItem(
            user_id=test_user.id,
            url="https://www.youtube.com/watch?v=abc123",
            content_type="youtube",
            status=ItemStatus.PENDING.value,
            is_processed=False,
        )
        db.add(item)
        await db.commit()
        await db.refresh(item)
        item_id = item.id

    mock_jina = mocker.patch("services.ingestion_orchestrator.fetch_with_jina", new_callable=AsyncMock)
    mocker.patch(
        "services.ingestion_orchestrator.fetch_youtube_content",
        new_callable=AsyncMock,
        return_value={"title": "My Video", "raw_text": "", "error": "youtube_ip_blocked"},
    )
    mocker.patch(
        "services.ingestion_orchestrator.fetch_youtube_transcript_with_gemini",
        new_callable=AsyncMock,
        return_value={"error": "gemini_unavailable"},
    )

    async with TestingSessionLocal() as db:
        await run_ingestion_pipeline(item_id, db)

    async with TestingSessionLocal() as db:
        updated = await db.get(KnowledgeItem, item_id)
        assert updated.status == ItemStatus.FAILED.value
        assert not updated.raw_text

    mock_jina.assert_not_awaited()
