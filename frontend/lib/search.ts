import api from "./api"
import { ContentType } from "./knowledge"

export interface SearchSource {
    knowledge_item_id: string
    title: string | null
    content_type: ContentType
    url: string | null
    chunk_excerpt: string
    similarity_score: number
    citation_index?: number | null
    match_type?: string | null
}

export interface GroupedSearchSource {
    knowledge_item_id: string
    title: string | null
    content_type: ContentType
    url: string | null
    summary?: string | null
    tags?: string[] | null
    score: number
    match_type: "hybrid" | "semantic" | "keyword"
    citation_index?: number | null
    excerpts: string[]
}

export interface SearchResponse {
    query: string
    answer: string
    sources: SearchSource[]
    grouped_sources?: GroupedSearchSource[]
    cached: boolean
    took_ms: number
}

export async function searchKnowledge(
    query: string,
    signal?: AbortSignal,
    content_type?: string
): Promise<SearchResponse> {
    const res = await api.post<SearchResponse>(
        "/search",
        { query, content_type: content_type || undefined },
        { signal }
    )
    return res.data
}

export async function reindexItem(itemId: string): Promise<void> {
    await api.get(`/search/reindex/${itemId}`)
}
