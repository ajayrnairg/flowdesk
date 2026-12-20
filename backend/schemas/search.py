from uuid import UUID
from pydantic import BaseModel, Field

class SearchRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=500, description="The user's search query")
    content_type: str | None = Field(None, description="Optional filter by content type")

class SearchSource(BaseModel):
    knowledge_item_id: UUID
    title: str | None
    content_type: str
    url: str | None
    chunk_excerpt: str
    similarity_score: float
    citation_index: int | None = None
    match_type: str | None = None

class GroupedSearchSource(BaseModel):
    knowledge_item_id: UUID
    title: str | None
    content_type: str
    url: str | None
    summary: str | None = None
    tags: list[str] | None = None
    score: float
    match_type: str  # "hybrid" | "semantic" | "keyword"
    citation_index: int | None = None
    excerpts: list[str] = []

class SearchResponse(BaseModel):
    query: str
    answer: str
    sources: list[SearchSource]
    grouped_sources: list[GroupedSearchSource] = []
    cached: bool
    took_ms: int
