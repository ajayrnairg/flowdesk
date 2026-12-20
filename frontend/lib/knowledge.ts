import api from "./api"

// Types
export type ContentType =
    | "article"
    | "youtube"
    | "github"
    | "twitter"
    | "linkedin"
    | "pdf"
    | "note"

export type KnowledgeStatus =
    | "pending"
    | "processing"
    | "done"
    | "failed"

export interface KnowledgeItemOut {
    id: string
    url: string | null
    title: string | null
    summary: string | null
    raw_text?: string | null
    content_type: ContentType
    status: KnowledgeStatus
    cover_image_url: string | null
    estimated_read_minutes: number | null
    tags?: string[] | null
    is_processed: boolean
    is_priority: boolean
    read_status: "UNREAD" | "READING" | "DONE"
    read_at: string | null
    last_opened_at: string | null
    created_at: string
    updated_at?: string
}

export const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
    article: "Article",
    youtube: "Video",
    github: "GitHub",
    twitter: "X / Twitter",
    linkedin: "LinkedIn",
    pdf: "PDF",
    note: "Note",
}

export const CONTENT_TYPE_COLORS: Record<ContentType, { bg: string; text: string; border: string; accent: string }> = {
    article: { bg: "bg-blue-50", text: "text-blue-700", border: "border-blue-200", accent: "bg-blue-500" },
    youtube: { bg: "bg-red-50", text: "text-red-700", border: "border-red-200", accent: "bg-red-500" },
    github: { bg: "bg-slate-100", text: "text-slate-700", border: "border-slate-200", accent: "bg-slate-700" },
    twitter: { bg: "bg-purple-50", text: "text-purple-700", border: "border-purple-200", accent: "bg-purple-500" },
    linkedin: { bg: "bg-indigo-50", text: "text-indigo-700", border: "border-indigo-200", accent: "bg-indigo-500" },
    pdf: { bg: "bg-orange-50", text: "text-orange-700", border: "border-orange-200", accent: "bg-orange-500" },
    note: { bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200", accent: "bg-emerald-500" },
}

export async function getKnowledgeItems(filters?: {
    content_type?: ContentType
    status?: KnowledgeStatus
    q?: string
    signal?: AbortSignal
}): Promise<KnowledgeItemOut[]> {
    const res = await api.get<KnowledgeItemOut[]>("/knowledge", {
        params: {
            content_type: filters?.content_type,
            status: filters?.status,
            q: filters?.q,
        },
        signal: filters?.signal,
    })
    return res.data
}

export async function deleteKnowledgeItem(id: string): Promise<void> {
    await api.delete(`/knowledge/${id}`)
}

export async function reprocessItems(): Promise<{ message: string }> {
    const res = await api.post("/knowledge/reprocess")
    return res.data
}
