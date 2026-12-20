"use client"

import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import {
    BookOpen,
    ChevronRight,
    FileText,
    FileType,
    Code2,
    Globe,
    LayoutGrid,
    Layers,
    ListTodo,
    MessageSquare,
    Plus,
    Search,
    Star,
    PlayCircle,
    ExternalLink,
} from "lucide-react"
import { toast } from "sonner"

import { useApi } from "@/hooks/useApi"
import {
    CONTENT_TYPE_COLORS,
    CONTENT_TYPE_LABELS,
    ContentType,
    KnowledgeItemOut,
} from "@/lib/knowledge"
import { LibraryCollection, LibraryResponse } from "@/lib/library"
import LibraryItemCard from "@/components/library/LibraryItemCard"
import CreateCollectionDialog from "@/components/library/CreateCollectionDialog"
import AddKnowledgeDialog from "@/components/knowledge/AddKnowledgeDialog"
import ItemReaderDrawer from "@/components/knowledge/ItemReaderDrawer"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"

type ViewMode = "grid" | "shelves" | "queue"

const TYPE_FILTERS: { label: string; value: string }[] = [
    { label: "All", value: "all" },
    { label: "Priority", value: "priority" },
    { label: "Notes", value: "note" },
    { label: "Articles", value: "article" },
    { label: "GitHub", value: "github" },
    { label: "Videos", value: "youtube" },
    { label: "PDFs", value: "pdf" },
    { label: "Social", value: "social" },
]

const TYPE_ICON: Record<string, any> = {
    article: Globe,
    youtube: PlayCircle,
    github: Code2,
    twitter: MessageSquare,
    linkedin: MessageSquare,
    pdf: FileType,
    note: FileText,
}

const STATUS_DOT: Record<string, { cls: string; label: string }> = {
    UNREAD: { cls: "bg-blue-500", label: "Unread" },
    READING: { cls: "bg-amber-400", label: "Reading" },
    DONE: { cls: "bg-emerald-500", label: "Done" },
}

function getHostname(url: string | null): string | null {
    if (!url) return null
    try {
        return new URL(url).hostname.replace(/^www\./, "")
    } catch {
        return null
    }
}

function UnifiedLibraryContent() {
    const { api: getAuthenticatedApi } = useApi()
    const router = useRouter()
    const searchParams = useSearchParams()

    const initialAdd = searchParams.get("add")
    const [viewMode, setViewMode] = useState<ViewMode>("grid")
    const [activeType, setActiveType] = useState<string>("all")
    const [query, setQuery] = useState("")

    const [items, setItems] = useState<KnowledgeItemOut[]>([])
    const [itemsLoading, setItemsLoading] = useState(true)

    const [collections, setCollections] = useState<LibraryCollection[]>([])
    const [totalUnread, setTotalUnread] = useState(0)
    const [shelvesLoading, setShelvesLoading] = useState(false)

    const [addOpen, setAddOpen] = useState(initialAdd === "note" || initialAdd === "url" || initialAdd === "pdf")
    const [addTab, setAddTab] = useState<"url" | "note" | "pdf">(
        initialAdd === "note" ? "note" : initialAdd === "pdf" ? "pdf" : "url"
    )
    const [readerItemId, setReaderItemId] = useState<string | null>(null)
    const [dragCounter, setDragCounter] = useState(0)
    const abortRef = useRef<AbortController | null>(null)

    const fetchItems = useCallback(async () => {
        abortRef.current?.abort()
        const controller = new AbortController()
        abortRef.current = controller
        setItemsLoading(true)
        try {
            const api = await getAuthenticatedApi()
            const res = await api.get<KnowledgeItemOut[]>("/knowledge", {
                params: {
                    content_type:
                        activeType !== "all" && activeType !== "priority"
                            ? (activeType as ContentType)
                            : undefined,
                    is_priority: activeType === "priority" ? true : undefined,
                    q: query.trim() || undefined,
                },
                signal: controller.signal,
            })
            setItems(res.data)
        } catch (err: any) {
            if (err?.name !== "CanceledError") {
                toast.error("Failed to load library")
            }
        } finally {
            if (abortRef.current === controller) {
                setItemsLoading(false)
            }
        }
    }, [getAuthenticatedApi, activeType, query])

    const fetchShelves = useCallback(async () => {
        setShelvesLoading(true)
        try {
            const api = await getAuthenticatedApi()
            const res = await api.get<LibraryResponse>("/collections/library/overview")
            setCollections(res.data.collections)
            setTotalUnread(res.data.total_unread)
        } catch {
            toast.error("Failed to load shelves")
        } finally {
            setShelvesLoading(false)
        }
    }, [getAuthenticatedApi])

    useEffect(() => {
        const t = setTimeout(fetchItems, 250)
        return () => clearTimeout(t)
    }, [fetchItems])

    useEffect(() => {
        fetchShelves()
    }, [fetchShelves])

    const refreshAll = () => {
        fetchItems()
        fetchShelves()
    }

    const handleDropPdf = async (e: React.DragEvent) => {
        e.preventDefault()
        e.stopPropagation()
        setDragCounter(0)
        const file = e.dataTransfer.files?.[0]
        if (!file) return
        if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
            toast.error("Drop a PDF file, or use '+ Add → Paste Text' for notes")
            return
        }
        const formData = new FormData()
        formData.append("file", file)
        try {
            const api = await getAuthenticatedApi()
            await api.post("/knowledge/upload-pdf", formData, {
                headers: { "Content-Type": "multipart/form-data" },
            })
            toast.success("PDF uploaded — extracting & indexing!")
            refreshAll()
        } catch {
            toast.error("Failed to upload PDF")
        }
    }

    const togglePriority = async (e: React.MouseEvent, item: KnowledgeItemOut) => {
        e.stopPropagation()
        try {
            const api = await getAuthenticatedApi()
            const res = await api.patch<KnowledgeItemOut>(`/knowledge/${item.id}`, {
                is_priority: !item.is_priority,
            })
            setItems((prev) =>
                prev.map((i) => (i.id === item.id ? { ...i, is_priority: res.data.is_priority } : i))
            )
            fetchShelves()
            toast.success(res.data.is_priority ? "Starred for digest" : "Removed from Priority")
        } catch {
            toast.error("Failed to update priority")
        }
    }

    const queueItems = items.filter((i) => i.read_status !== "DONE")

    return (
        <div
            className="max-w-6xl mx-auto px-4 py-5 sm:py-7 space-y-5 relative min-h-[80vh]"
            onDragEnter={(e) => {
                e.preventDefault()
                setDragCounter((c) => c + 1)
            }}
            onDragLeave={(e) => {
                e.preventDefault()
                setDragCounter((c) => Math.max(0, c - 1))
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDropPdf}
        >
            {dragCounter > 0 && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-white/85 backdrop-blur-sm border-4 border-dashed border-indigo-500 m-4 rounded-2xl pointer-events-none">
                    <p className="text-2xl font-semibold text-indigo-700">Drop PDF to add to Library</p>
                </div>
            )}

            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
                        <BookOpen className="w-6 h-6" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                                Library
                            </h1>
                            {totalUnread > 0 && (
                                <Badge variant="secondary" className="text-xs font-medium">
                                    {totalUnread} unread
                                </Badge>
                            )}
                        </div>
                        <p className="text-xs sm:text-sm text-slate-500">
                            Links, pasted notes, PDFs & collections — all searchable by AI
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <div className="inline-flex rounded-lg border bg-white p-0.5 shadow-sm">
                        {(
                            [
                                { id: "grid", label: "All", icon: LayoutGrid },
                                { id: "shelves", label: "Shelves", icon: Layers },
                                { id: "queue", label: "Queue", icon: ListTodo },
                            ] as const
                        ).map(({ id, label, icon: Icon }) => (
                            <button
                                key={id}
                                type="button"
                                onClick={() => setViewMode(id)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors ${
                                    viewMode === id
                                        ? "bg-slate-900 text-white"
                                        : "text-slate-600 hover:bg-slate-100"
                                }`}
                            >
                                <Icon className="w-3.5 h-3.5" />
                                {label}
                            </button>
                        ))}
                    </div>

                    {viewMode === "shelves" && <CreateCollectionDialog onCreated={fetchShelves} />}

                    <Button
                        size="sm"
                        variant="outline"
                        className="gap-1.5"
                        aria-label="Paste text note"
                        onClick={() => {
                            setAddTab("note")
                            setAddOpen(true)
                        }}
                    >
                        <FileText className="w-4 h-4" />
                        <span className="hidden sm:inline">Paste Text</span>
                    </Button>

                    <Button
                        size="sm"
                        className="gap-1.5"
                        onClick={() => {
                            setAddTab("url")
                            setAddOpen(true)
                        }}
                    >
                        <Plus className="w-4 h-4" />
                        Add
                    </Button>
                </div>
            </div>

            {/* Filter & Search Bar (for Grid & Queue views) */}
            {viewMode !== "shelves" && (
                <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                    <div className="relative flex-1 overflow-x-auto pb-1 scrollbar-hide">
                        <div className="flex items-center gap-1.5 w-max">
                            {TYPE_FILTERS.map((f) => (
                                <button
                                    key={f.value}
                                    type="button"
                                    onClick={() => setActiveType(f.value)}
                                    className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                                        activeType === f.value
                                            ? "bg-slate-900 text-white"
                                            : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                                    }`}
                                >
                                    {f.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="relative sm:w-72 shrink-0">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <Input
                            placeholder="Filter titles, notes, tags..."
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            className="pl-9 bg-white"
                        />
                    </div>
                </div>
            )}

            {/* Status Legend on Shelves */}
            {viewMode === "shelves" && (
                <div className="flex items-center justify-between flex-wrap gap-2 text-xs text-slate-500">
                    <div className="flex items-center gap-4">
                        <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-blue-500" /> Unread
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-amber-400" /> Reading
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Done
                        </span>
                    </div>
                    <Link href="/search" className="text-indigo-600 hover:underline font-medium">
                        Ask AI Search across everything →
                    </Link>
                </div>
            )}

            {/* GRID / QUEUE VIEW */}
            {viewMode !== "shelves" && (
                <>
                    {itemsLoading ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {Array.from({ length: 6 }).map((_, i) => (
                                <Skeleton key={i} className="h-44 rounded-xl" />
                            ))}
                        </div>
                    ) : (viewMode === "queue" ? queueItems : items).length === 0 ? (
                        <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-white py-16 px-4 text-center space-y-3">
                            <BookOpen className="w-10 h-10 text-slate-300 mx-auto" />
                            <h3 className="text-base font-semibold text-slate-800">
                                {query
                                    ? `No matches for "${query}"`
                                    : activeType === "priority"
                                    ? "No starred priority items yet"
                                    : viewMode === "queue"
                                    ? "Reading queue is clear!"
                                    : "Nothing saved here yet"}
                            </h3>
                            <p className="text-sm text-slate-500 max-w-sm mx-auto">
                                Save a URL, paste text from any app, or drop a PDF to start building your searchable library.
                            </p>
                            <div className="flex items-center justify-center gap-2 pt-2">
                                {(query || activeType !== "all") && (
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                            setQuery("")
                                            setActiveType("all")
                                        }}
                                    >
                                        Clear filters
                                    </Button>
                                )}
                                <Button
                                    size="sm"
                                    onClick={() => {
                                        setAddTab("note")
                                        setAddOpen(true)
                                    }}
                                >
                                    Paste Text
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {(viewMode === "queue" ? queueItems : items).map((item) => {
                                const style = CONTENT_TYPE_COLORS[item.content_type] || CONTENT_TYPE_COLORS.article
                                const Icon = TYPE_ICON[item.content_type] || Globe
                                const host = getHostname(item.url)
                                const dot = STATUS_DOT[item.read_status] || STATUS_DOT.UNREAD

                                return (
                                    <div
                                        key={item.id}
                                        onClick={() => setReaderItemId(item.id)}
                                        className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:shadow-md hover:border-slate-300 transition-all cursor-pointer flex flex-col gap-3 group"
                                    >
                                        {/* Top row */}
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <div className={`p-1.5 rounded-lg shrink-0 ${style.bg} ${style.text}`}>
                                                    <Icon className="w-4 h-4" />
                                                </div>
                                                <div className="min-w-0">
                                                    <span className={`text-[11px] font-semibold uppercase tracking-wide ${style.text}`}>
                                                        {CONTENT_TYPE_LABELS[item.content_type] || item.content_type}
                                                    </span>
                                                    {host && (
                                                        <span className="text-[11px] text-slate-400 ml-1.5 truncate">
                                                            · {host}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-1 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={(e) => togglePriority(e, item)}
                                                    aria-label="Toggle priority"
                                                    className={`p-1 rounded hover:bg-slate-100 ${
                                                        item.is_priority ? "text-amber-500" : "text-slate-300 group-hover:text-slate-400"
                                                    }`}
                                                >
                                                    <Star className={`w-4 h-4 ${item.is_priority ? "fill-current" : ""}`} />
                                                </button>
                                                <span
                                                    title={dot.label}
                                                    className={`w-2.5 h-2.5 rounded-full ${dot.cls}`}
                                                />
                                            </div>
                                        </div>

                                        {/* Thumbnail for YouTube */}
                                        {item.cover_image_url && item.content_type === "youtube" && (
                                            <div className="rounded-lg overflow-hidden h-32 bg-slate-100">
                                                <img
                                                    src={item.cover_image_url}
                                                    alt=""
                                                    className="w-full h-full object-cover"
                                                />
                                            </div>
                                        )}

                                        {/* Title & summary */}
                                        <div className="space-y-1.5 flex-1">
                                            <h3 className="font-semibold text-[15px] leading-snug text-slate-900 line-clamp-2 group-hover:text-indigo-700 transition-colors">
                                                {item.title || "Untitled"}
                                            </h3>
                                            {item.status === "processing" || item.status === "pending" ? (
                                                <Badge variant="secondary" className="animate-pulse text-[11px]">
                                                    Processing & indexing…
                                                </Badge>
                                            ) : item.status === "failed" ? (
                                                <Badge variant="destructive" className="text-[11px]">
                                                    Extraction failed — click to paste text
                                                </Badge>
                                            ) : item.summary ? (
                                                <p className="text-xs text-slate-600 line-clamp-3 leading-relaxed">
                                                    {item.summary}
                                                </p>
                                            ) : null}
                                        </div>

                                        {/* Footer */}
                                        <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px] text-slate-400 mt-auto">
                                            <div className="flex items-center gap-2 truncate">
                                                {item.estimated_read_minutes && (
                                                    <span>{item.estimated_read_minutes} min</span>
                                                )}
                                                {item.tags && item.tags.slice(0, 2).map((t) => (
                                                    <span key={t} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                                        #{t}
                                                    </span>
                                                ))}
                                            </div>

                                            {item.url && (
                                                <a
                                                    href={item.url}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    onClick={(e) => e.stopPropagation()}
                                                    className="inline-flex items-center gap-1 hover:text-indigo-600 shrink-0"
                                                >
                                                    Open <ExternalLink className="w-3 h-3" />
                                                </a>
                                            )}
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </>
            )}

            {/* SHELVES VIEW */}
            {viewMode === "shelves" && (
                <div className="space-y-7">
                    {shelvesLoading ? (
                        Array.from({ length: 3 }).map((_, i) => (
                            <div key={i} className="space-y-3">
                                <Skeleton className="h-6 w-40" />
                                <div className="flex gap-3">
                                    <Skeleton className="w-52 h-44 rounded-xl" />
                                    <Skeleton className="w-52 h-44 rounded-xl" />
                                </div>
                            </div>
                        ))
                    ) : collections.length === 0 ? (
                        <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-white py-16 text-center space-y-3">
                            <Layers className="w-10 h-10 text-slate-300 mx-auto" />
                            <h3 className="text-base font-semibold text-slate-800">No shelves yet</h3>
                            <p className="text-sm text-slate-500">
                                Save content or create a custom collection to organize your reading.
                            </p>
                        </div>
                    ) : (
                        collections.map((c) => (
                            <div key={c.id} className="space-y-3">
                                <Link
                                    href={`/library/${c.id}`}
                                    className="flex justify-between items-center border-l-4 pl-3 py-1 rounded-r-lg hover:bg-slate-100/70 transition-colors group"
                                    style={{ borderColor: c.color || "#6366f1" }}
                                >
                                    <div className="flex items-center gap-2">
                                        {c.emoji && <span>{c.emoji}</span>}
                                        <h2 className="font-semibold text-base sm:text-lg text-slate-900">
                                            {c.name}
                                        </h2>
                                        <ChevronRight className="w-4 h-4 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
                                    </div>
                                    <Badge variant="secondary" className="text-xs font-normal">
                                        {c.item_count} · {c.unread_count} unread
                                    </Badge>
                                </Link>

                                {c.items.length === 0 ? (
                                    <p className="text-xs text-slate-400 pl-4">No items in this collection yet.</p>
                                ) : (
                                    <div className="flex overflow-x-auto gap-3 pb-2 scrollbar-hide">
                                        {c.items.map((item) => (
                                            <LibraryItemCard
                                                key={item.id}
                                                item={item}
                                                onOpen={(id) => setReaderItemId(id)}
                                                onStatusChanged={refreshAll}
                                            />
                                        ))}
                                    </div>
                                )}
                            </div>
                        ))
                    )}
                </div>
            )}

            {/* Add Knowledge Modal */}
            <AddKnowledgeDialog
                open={addOpen}
                onOpenChange={(o) => {
                    setAddOpen(o)
                    if (!o && searchParams.get("add")) {
                        router.replace("/library", { scroll: false })
                    }
                }}
                defaultTab={addTab}
                hideTrigger
                onAdded={refreshAll}
            />

            {/* In-App Reader Drawer */}
            <ItemReaderDrawer
                itemId={readerItemId}
                onClose={() => setReaderItemId(null)}
                onUpdated={(updated) => {
                    setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)))
                    fetchShelves()
                }}
                onDeleted={(deletedId) => {
                    setItems((prev) => prev.filter((i) => i.id !== deletedId))
                    fetchShelves()
                }}
            />
        </div>
    )
}

export default function LibraryPage() {
    return (
        <Suspense
            fallback={
                <div className="max-w-6xl mx-auto px-4 py-8 grid grid-cols-1 md:grid-cols-3 gap-4">
                    <Skeleton className="h-44 rounded-xl" />
                    <Skeleton className="h-44 rounded-xl" />
                    <Skeleton className="h-44 rounded-xl" />
                </div>
            }
        >
            <UnifiedLibraryContent />
        </Suspense>
    )
}
