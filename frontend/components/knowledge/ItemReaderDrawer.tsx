"use client"

import { useEffect, useState } from "react"
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import {
    ExternalLink,
    Star,
    RefreshCw,
    Trash2,
    Edit3,
    Save,
    X,
    Clock,
    CheckCircle2,
    BookOpen,
    Circle,
} from "lucide-react"
import {
    CONTENT_TYPE_COLORS,
    CONTENT_TYPE_LABELS,
    KnowledgeItemOut,
} from "@/lib/knowledge"
import { useApi } from "@/hooks/useApi"
import { toast } from "sonner"

interface Props {
    itemId: string | null
    onClose: () => void
    onUpdated?: (item: KnowledgeItemOut) => void
    onDeleted?: (id: string) => void
}

export default function ItemReaderDrawer({ itemId, onClose, onUpdated, onDeleted }: Props) {
    const { api: getAuthenticatedApi } = useApi()
    const [item, setItem] = useState<KnowledgeItemOut | null>(null)
    const [loading, setLoading] = useState(false)
    const [reindexing, setReindexing] = useState(false)
    const [editing, setEditing] = useState(false)
    const [saving, setSaving] = useState(false)
    const [confirmDelete, setConfirmDelete] = useState(false)

    // Edit form
    const [editTitle, setEditTitle] = useState("")
    const [editTags, setEditTags] = useState("")
    const [editBody, setEditBody] = useState("")

    useEffect(() => {
        if (!itemId) {
            setItem(null)
            setEditing(false)
            setConfirmDelete(false)
            return
        }
        let cancelled = false
        const load = async () => {
            setLoading(true)
            try {
                const api = await getAuthenticatedApi()
                const res = await api.get<KnowledgeItemOut>(`/knowledge/${itemId}`)
                if (!cancelled) {
                    setItem(res.data)
                    setEditTitle(res.data.title || "")
                    setEditTags((res.data.tags || []).join(", "))
                    setEditBody(res.data.raw_text || "")
                }
            } catch {
                if (!cancelled) toast.error("Failed to load item")
            } finally {
                if (!cancelled) setLoading(false)
            }
        }
        load()
        return () => {
            cancelled = true
        }
    }, [itemId, getAuthenticatedApi])

    const handleReadStatus = async (status: "UNREAD" | "READING" | "DONE") => {
        if (!item) return
        try {
            const api = await getAuthenticatedApi()
            const res = await api.patch<KnowledgeItemOut>(`/knowledge/${item.id}/read-status`, {
                read_status: status,
            })
            setItem(res.data)
            onUpdated?.(res.data)
            toast.success(`Marked as ${status.toLowerCase()}`)
        } catch {
            toast.error("Failed to update status")
        }
    }

    const handleTogglePriority = async () => {
        if (!item) return
        try {
            const api = await getAuthenticatedApi()
            const res = await api.patch<KnowledgeItemOut>(`/knowledge/${item.id}`, {
                is_priority: !item.is_priority,
            })
            setItem(res.data)
            onUpdated?.(res.data)
            toast.success(res.data.is_priority ? "Added to Priority List" : "Removed from Priority List")
        } catch {
            toast.error("Failed to update priority")
        }
    }

    const handleSaveEdit = async () => {
        if (!item) return
        setSaving(true)
        try {
            const api = await getAuthenticatedApi()
            const tags = editTags
                .split(",")
                .map((t) => t.trim().toLowerCase())
                .filter(Boolean)
            const res = await api.patch<KnowledgeItemOut>(`/knowledge/${item.id}`, {
                title: editTitle.trim() || "Untitled",
                tags,
                raw_text: editBody,
            })
            setItem(res.data)
            setEditing(false)
            onUpdated?.(res.data)
            toast.success("Saved & queued re-indexing for search")
        } catch {
            toast.error("Failed to save changes")
        } finally {
            setSaving(false)
        }
    }

    const handleReindex = async () => {
        if (!item) return
        setReindexing(true)
        try {
            const api = await getAuthenticatedApi()
            await api.post(`/knowledge/${item.id}/reindex`)
            toast.success("Re-indexed for search!")
        } catch {
            toast.error("Re-index failed")
        } finally {
            setReindexing(false)
        }
    }

    const handleDelete = async () => {
        if (!item) return
        try {
            const api = await getAuthenticatedApi()
            await api.delete(`/knowledge/${item.id}`)
            toast.success("Deleted from library")
            onDeleted?.(item.id)
            onClose()
        } catch {
            toast.error("Failed to delete")
        }
    }

    const style = item ? CONTENT_TYPE_COLORS[item.content_type] || CONTENT_TYPE_COLORS.article : CONTENT_TYPE_COLORS.article

    return (
        <Dialog open={!!itemId} onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="sm:max-w-2xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden">
                <DialogHeader className="px-6 py-4 border-b bg-slate-50/70 shrink-0">
                    <div className="flex items-start justify-between gap-3 pr-6">
                        <div className="space-y-1.5 min-w-0">
                            {item && (
                                <div className="flex items-center flex-wrap gap-2">
                                    <Badge variant="outline" className={`${style.bg} ${style.text} ${style.border} text-xs`}>
                                        {CONTENT_TYPE_LABELS[item.content_type] || item.content_type}
                                    </Badge>
                                    {item.estimated_read_minutes && (
                                        <span className="text-xs text-slate-500 inline-flex items-center gap-1">
                                            <Clock className="w-3 h-3" /> {item.estimated_read_minutes} min read
                                        </span>
                                    )}
                                    {item.status !== "done" && (
                                        <Badge variant={item.status === "failed" ? "destructive" : "secondary"} className="text-xs capitalize">
                                            {item.status}
                                        </Badge>
                                    )}
                                </div>
                            )}
                            <DialogTitle className="text-lg leading-snug text-left">
                                {loading ? "Loading..." : item?.title || "Untitled"}
                            </DialogTitle>
                        </div>
                    </div>
                </DialogHeader>

                <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
                    {loading && (
                        <div className="space-y-3 animate-pulse">
                            <div className="h-16 bg-slate-200 rounded-lg" />
                            <div className="h-4 bg-slate-200 rounded w-3/4" />
                            <div className="h-4 bg-slate-200 rounded w-5/6" />
                            <div className="h-4 bg-slate-200 rounded w-2/3" />
                        </div>
                    )}

                    {!loading && item && (
                        <>
                            {/* Action bar */}
                            <div className="flex items-center flex-wrap gap-2">
                                <div className="inline-flex rounded-lg border bg-white p-0.5">
                                    {(
                                        [
                                            { id: "UNREAD", label: "Unread", icon: Circle },
                                            { id: "READING", label: "Reading", icon: BookOpen },
                                            { id: "DONE", label: "Done", icon: CheckCircle2 },
                                        ] as const
                                    ).map(({ id, label, icon: Icon }) => (
                                        <button
                                            key={id}
                                            type="button"
                                            onClick={() => handleReadStatus(id)}
                                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                                                item.read_status === id
                                                    ? "bg-slate-900 text-white"
                                                    : "text-slate-600 hover:bg-slate-100"
                                            }`}
                                        >
                                            <Icon className="w-3 h-3" /> {label}
                                        </button>
                                    ))}
                                </div>

                                <Button
                                    size="sm"
                                    variant="outline"
                                    className={`h-8 gap-1 text-xs ${item.is_priority ? "text-amber-600 border-amber-300 bg-amber-50" : ""}`}
                                    onClick={handleTogglePriority}
                                >
                                    <Star className={`w-3.5 h-3.5 ${item.is_priority ? "fill-current" : ""}`} />
                                    {item.is_priority ? "Priority" : "Star"}
                                </Button>

                                {item.url && (
                                    <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" asChild>
                                        <a href={item.url} target="_blank" rel="noopener noreferrer">
                                            <ExternalLink className="w-3.5 h-3.5" /> Open Original
                                        </a>
                                    </Button>
                                )}

                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 gap-1 text-xs"
                                    onClick={() => setEditing((v) => !v)}
                                >
                                    {editing ? <X className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
                                    {editing ? "Cancel Edit" : "Edit"}
                                </Button>
                            </div>

                            {editing ? (
                                <div className="space-y-4">
                                    <div className="space-y-1.5">
                                        <Label>Title</Label>
                                        <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label>Tags (comma-separated)</Label>
                                        <Input
                                            value={editTags}
                                            onChange={(e) => setEditTags(e.target.value)}
                                            placeholder="system-design, backend"
                                        />
                                    </div>
                                    <div className="space-y-1.5">
                                        <Label>Content</Label>
                                        <Textarea
                                            value={editBody}
                                            onChange={(e) => setEditBody(e.target.value)}
                                            className="min-h-[240px] text-sm font-mono"
                                        />
                                    </div>
                                    <div className="flex justify-end gap-2">
                                        <Button variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
                                        <Button onClick={handleSaveEdit} disabled={saving} className="gap-1.5">
                                            <Save className="w-4 h-4" />
                                            {saving ? "Saving..." : "Save & Re-index"}
                                        </Button>
                                    </div>
                                </div>
                            ) : (
                                <>
                                    {/* Summary */}
                                    {item.summary && (
                                        <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4 space-y-1">
                                            <p className="text-[11px] uppercase tracking-wider font-semibold text-indigo-700">
                                                AI Summary
                                            </p>
                                            <p className="text-sm text-slate-700 leading-relaxed">{item.summary}</p>
                                        </div>
                                    )}

                                    {/* Tags */}
                                    {item.tags && item.tags.length > 0 && (
                                        <div className="flex flex-wrap gap-1.5">
                                            {item.tags.map((tag) => (
                                                <Badge key={tag} variant="secondary" className="text-xs font-normal">
                                                    #{tag}
                                                </Badge>
                                            ))}
                                        </div>
                                    )}

                                    {/* Full Text / Body */}
                                    <div className="space-y-2">
                                        <p className="text-[11px] uppercase tracking-wider font-semibold text-slate-400">
                                            Saved Content
                                        </p>
                                        {item.raw_text ? (
                                            <div className="rounded-xl border bg-slate-50 p-4 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed max-h-[45vh] overflow-y-auto">
                                                {item.raw_text}
                                            </div>
                                        ) : (
                                            <p className="text-sm text-slate-400 italic">
                                                No body text was extracted for this item yet. Click Edit to paste notes, or Open Original.
                                            </p>
                                        )}
                                    </div>
                                </>
                            )}
                        </>
                    )}
                </div>

                {/* Footer */}
                {!loading && item && (
                    <div className="px-6 py-3 border-t bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
                        <Button
                            size="sm"
                            variant="ghost"
                            className="text-xs gap-1.5 text-slate-600"
                            onClick={handleReindex}
                            disabled={reindexing}
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${reindexing ? "animate-spin" : ""}`} />
                            {reindexing ? "Re-indexing..." : "Re-index for Search"}
                        </Button>

                        {!confirmDelete ? (
                            <Button
                                size="sm"
                                variant="ghost"
                                className="text-xs gap-1.5 text-red-600 hover:bg-red-50"
                                onClick={() => setConfirmDelete(true)}
                            >
                                <Trash2 className="w-3.5 h-3.5" /> Delete
                            </Button>
                        ) : (
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-slate-500">Delete permanently?</span>
                                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setConfirmDelete(false)}>
                                    Cancel
                                </Button>
                                <Button size="sm" variant="destructive" className="h-7 text-xs" onClick={handleDelete}>
                                    Delete
                                </Button>
                            </div>
                        )}
                    </div>
                )}
            </DialogContent>
        </Dialog>
    )
}
