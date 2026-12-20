"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { GroupedSearchSource, SearchResponse } from "@/lib/search"
import { CONTENT_TYPE_COLORS, CONTENT_TYPE_LABELS } from "@/lib/knowledge"
import ItemReaderDrawer from "@/components/knowledge/ItemReaderDrawer"
import { Skeleton } from "@/components/ui/skeleton"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
    Sparkles,
    Search,
    ExternalLink,
    BookOpen,
    Clock,
    Zap,
} from "lucide-react"
import { toast } from "sonner"
import { useApi } from "@/hooks/useApi"

const TYPE_FILTERS = [
    { label: "All", value: "" },
    { label: "Notes", value: "note" },
    { label: "Articles", value: "article" },
    { label: "GitHub", value: "github" },
    { label: "Videos", value: "youtube" },
    { label: "PDFs", value: "pdf" },
]

const MATCH_BADGE: Record<string, { label: string; cls: string }> = {
    hybrid: { label: "Keyword + Meaning", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" },
    keyword: { label: "Keyword match", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
    semantic: { label: "Semantic match", cls: "bg-purple-50 text-purple-700 border-purple-200" },
}

function formatLatency(ms: number): string {
    if (ms < 1000) return `${ms}ms`
    return `${(ms / 1000).toFixed(1)}s`
}

function renderAnswerWithCitations(
    answer: string,
    grouped: GroupedSearchSource[],
    onCitationClick: (itemId: string) => void
) {
    // Split on [1], [2], etc. and turn matching citations into clickable pills
    const parts = answer.split(/(\[\d+\])/g)
    return parts.map((part, idx) => {
        const match = part.match(/^\[(\d+)\]$/)
        if (!match) return <span key={idx}>{part}</span>
        const num = Number(match[1])
        const target = grouped.find((g) => g.citation_index === num)
        if (!target) return <span key={idx}>{part}</span>
        return (
            <button
                key={idx}
                type="button"
                onClick={() => onCitationClick(target.knowledge_item_id)}
                title={target.title || "Open source"}
                className="inline-flex items-center justify-center px-1.5 py-0.2 mx-0.5 text-[11px] font-semibold rounded bg-indigo-100 text-indigo-700 hover:bg-indigo-200 transition-colors align-baseline"
            >
                {num}
            </button>
        )
    })
}

export default function SearchPage() {
    const { api: getAuthenticatedApi } = useApi()

    const [inputValue, setInputValue] = useState("")
    const [activeType, setActiveType] = useState("")
    const [result, setResult] = useState<SearchResponse | null>(null)
    const [loading, setLoading] = useState(false)
    const [history, setHistory] = useState<string[]>([])
    const [suggestions, setSuggestions] = useState<string[]>([])
    const [readerItemId, setReaderItemId] = useState<string | null>(null)
    const abortRef = useRef<AbortController | null>(null)

    useEffect(() => {
        try {
            const stored = localStorage.getItem("search_history")
            if (stored) setHistory(JSON.parse(stored))
        } catch {
            // ignore
        }
    }, [])

    useEffect(() => {
        const loadSuggestions = async () => {
            try {
                const api = await getAuthenticatedApi()
                const res = await api.get<{ suggestions: string[] }>("/search/suggestions")
                setSuggestions(res.data.suggestions || [])
            } catch {
                // non-fatal
            }
        }
        loadSuggestions()
    }, [getAuthenticatedApi])

    const saveHistory = (q: string) => {
        const updated = [q, ...history.filter((h) => h.toLowerCase() !== q.toLowerCase())].slice(0, 6)
        setHistory(updated)
        try {
            localStorage.setItem("search_history", JSON.stringify(updated))
        } catch {
            // ignore
        }
    }

    const handleSearch = async (rawQuery: string, overrideType?: string) => {
        const q = rawQuery.trim()
        if (q.length < 2) return

        const filterType = overrideType !== undefined ? overrideType : activeType

        abortRef.current?.abort()
        const controller = new AbortController()
        abortRef.current = controller

        setInputValue(q)
        setLoading(true)
        setResult(null)

        try {
            const api = await getAuthenticatedApi()
            const res = await api.post<SearchResponse>(
                "/search",
                {
                    query: q,
                    content_type: filterType || undefined,
                },
                { signal: controller.signal }
            )
            setResult(res.data)
            saveHistory(q)
        } catch (err: any) {
            if (err?.name === "CanceledError") return
            toast.error("Search failed. Please try again.")
        } finally {
            if (abortRef.current === controller) {
                setLoading(false)
            }
        }
    }

    // Group fallback if an older cached response lacked grouped_sources
    const grouped: GroupedSearchSource[] =
        result?.grouped_sources && result.grouped_sources.length > 0
            ? result.grouped_sources
            : result?.sources
            ? Array.from(
                  result.sources.reduce((map, s) => {
                      if (!map.has(s.knowledge_item_id)) {
                          map.set(s.knowledge_item_id, {
                              knowledge_item_id: s.knowledge_item_id,
                              title: s.title,
                              content_type: s.content_type,
                              url: s.url,
                              score: s.similarity_score,
                              match_type: (s.match_type as any) || "semantic",
                              citation_index: s.citation_index ?? map.size + 1,
                              excerpts: [s.chunk_excerpt],
                          })
                      } else {
                          const existing = map.get(s.knowledge_item_id)!
                          if (!existing.excerpts.includes(s.chunk_excerpt)) {
                              existing.excerpts.push(s.chunk_excerpt)
                          }
                      }
                      return map
                  }, new Map<string, GroupedSearchSource>()).values()
              )
            : []

    return (
        <div className="max-w-4xl mx-auto px-4 py-6 sm:py-8 space-y-6">
            {/* Header */}
            <div className="text-center space-y-1.5">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                    Search your Library
                </h1>
                <p className="text-sm text-slate-500">
                    Hybrid keyword + AI semantic search across every saved link, note, repo, and PDF.
                </p>
            </div>

            {/* Search Input */}
            <form
                onSubmit={(e) => {
                    e.preventDefault()
                    handleSearch(inputValue)
                }}
                className="flex gap-2 bg-white border border-slate-200 rounded-2xl p-2 shadow-sm focus-within:ring-2 focus-within:ring-indigo-500/30 focus-within:border-indigo-400 transition-all"
            >
                <div className="flex items-center pl-2 text-slate-400">
                    <Search className="w-5 h-5" />
                </div>
                <Input
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    placeholder='Ask anything — e.g. "system design concepts" or your pasted notes…'
                    className="border-0 shadow-none focus-visible:ring-0 text-sm sm:text-base"
                />
                <Button type="submit" disabled={loading || inputValue.trim().length < 2} className="shrink-0">
                    {loading ? "Searching…" : "Search"}
                </Button>
            </form>

            {/* Filter pills */}
            <div className="flex items-center justify-center flex-wrap gap-1.5">
                {TYPE_FILTERS.map((f) => (
                    <button
                        key={f.value || "all"}
                        type="button"
                        onClick={() => {
                            setActiveType(f.value)
                            if (inputValue.trim().length >= 2 && (result || loading)) {
                                handleSearch(inputValue, f.value)
                            }
                        }}
                        className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                            activeType === f.value
                                ? "bg-slate-900 text-white"
                                : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                        }`}
                    >
                        {f.label}
                    </button>
                ))}
            </div>

            {/* Recent History */}
            {history.length > 0 && !loading && (
                <div className="flex items-center gap-1.5 flex-wrap justify-center">
                    <span className="text-[11px] uppercase tracking-wider text-slate-400 mr-1">Recent</span>
                    {history.map((h) => (
                        <button
                            key={h}
                            type="button"
                            onClick={() => handleSearch(h)}
                            className="px-2.5 py-1 rounded-full text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                        >
                            {h}
                        </button>
                    ))}
                </div>
            )}

            {/* Loading */}
            {loading && (
                <div className="space-y-4">
                    <Skeleton className="h-32 w-full rounded-2xl" />
                    <div className="space-y-3">
                        <Skeleton className="h-24 w-full rounded-xl" />
                        <Skeleton className="h-24 w-full rounded-xl" />
                        <Skeleton className="h-24 w-full rounded-xl" />
                    </div>
                </div>
            )}

            {/* Landing state with dynamic suggestions */}
            {!result && !loading && (
                <div className="flex flex-col items-center justify-center py-10 text-center space-y-5">
                    <div className="p-4 bg-indigo-50 rounded-2xl text-indigo-500">
                        <Sparkles className="w-9 h-9" />
                    </div>
                    {suggestions.length > 0 ? (
                        <div className="space-y-2.5">
                            <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                                From your library
                            </p>
                            <div className="flex flex-wrap justify-center gap-2 max-w-lg">
                                {suggestions.map((s) => (
                                    <button
                                        key={s}
                                        type="button"
                                        onClick={() => handleSearch(s)}
                                        className="px-3.5 py-1.5 text-sm bg-white border border-slate-200 rounded-full hover:border-indigo-300 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 transition-colors"
                                    >
                                        {s}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            <p className="text-sm text-slate-500">
                                Paste notes or save articles in your Library to start asking questions.
                            </p>
                            <Button asChild size="sm" variant="outline">
                                <Link href="/library?add=note">Paste your first note</Link>
                            </Button>
                        </div>
                    )}
                </div>
            )}

            {/* Results */}
            {result && (
                <>
                    {grouped.length === 0 ? (
                        <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-white py-12 px-4 text-center space-y-3">
                            <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
                            <p className="text-sm font-medium text-slate-700">
                                No matching content found for &ldquo;{result.query}&rdquo;.
                            </p>
                            <p className="text-xs text-slate-500">
                                Try a broader keyword, clear the type filter, or paste notes on this topic into your Library.
                            </p>
                            <Button asChild size="sm">
                                <Link href="/library?add=note">Paste text to Library</Link>
                            </Button>
                        </div>
                    ) : (
                        <div className="space-y-6">
                            {/* Synthesized Answer */}
                            <div className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-white to-indigo-50/40 p-5 sm:p-6 shadow-sm space-y-3">
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-700">
                                        <Sparkles className="w-4 h-4" /> AI Answer
                                    </span>
                                    <div className="flex items-center gap-2 text-xs text-slate-500">
                                        <span className="inline-flex items-center gap-1">
                                            <Clock className="w-3.5 h-3.5" />
                                            {formatLatency(result.took_ms)}
                                        </span>
                                        {result.cached && (
                                            <Badge variant="secondary" className="gap-1 text-[11px]">
                                                <Zap className="w-3 h-3" /> Cached
                                            </Badge>
                                        )}
                                    </div>
                                </div>

                                <div className="text-sm sm:text-[15px] text-slate-800 leading-relaxed whitespace-pre-line">
                                    {renderAnswerWithCitations(result.answer, grouped, (id) =>
                                        setReaderItemId(id)
                                    )}
                                </div>
                            </div>

                            {/* All Relevant Items (Grouped by Document) */}
                            <div className="space-y-3">
                                <h2 className="text-sm font-semibold text-slate-700">
                                    All relevant items ({grouped.length})
                                </h2>

                                <div className="space-y-3">
                                    {grouped.map((g) => {
                                        const style =
                                            CONTENT_TYPE_COLORS[g.content_type] ||
                                            CONTENT_TYPE_COLORS.article
                                        const matchMeta = MATCH_BADGE[g.match_type] || MATCH_BADGE.semantic

                                        return (
                                            <div
                                                key={g.knowledge_item_id}
                                                onClick={() => setReaderItemId(g.knowledge_item_id)}
                                                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:shadow-md hover:border-indigo-200 transition-all cursor-pointer space-y-2.5 group"
                                            >
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="flex items-start gap-2.5 min-w-0">
                                                        {g.citation_index && (
                                                            <span className="mt-0.5 shrink-0 w-5 h-5 rounded-full bg-indigo-100 text-indigo-700 text-[11px] font-bold flex items-center justify-center">
                                                                {g.citation_index}
                                                            </span>
                                                        )}
                                                        <div className="min-w-0 space-y-1">
                                                            <h3 className="font-semibold text-sm sm:text-base text-slate-900 group-hover:text-indigo-700 transition-colors leading-snug">
                                                                {g.title || "Untitled"}
                                                            </h3>
                                                            <div className="flex items-center flex-wrap gap-1.5">
                                                                <Badge
                                                                    variant="outline"
                                                                    className={`text-[10px] ${style.bg} ${style.text} ${style.border}`}
                                                                >
                                                                    {CONTENT_TYPE_LABELS[g.content_type] || g.content_type}
                                                                </Badge>
                                                                <Badge
                                                                    variant="outline"
                                                                    className={`text-[10px] ${matchMeta.cls}`}
                                                                >
                                                                    {matchMeta.label}
                                                                </Badge>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {g.url && (
                                                        <a
                                                            href={g.url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            onClick={(e) => e.stopPropagation()}
                                                            className="shrink-0 p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"
                                                            aria-label="Open original URL"
                                                        >
                                                            <ExternalLink className="w-4 h-4" />
                                                        </a>
                                                    )}
                                                </div>

                                                {g.excerpts.length > 0 && (
                                                    <div className="space-y-1.5 pl-0 sm:pl-7">
                                                        {g.excerpts.slice(0, 2).map((ex, i) => (
                                                            <p
                                                                key={i}
                                                                className="text-xs sm:text-sm text-slate-600 leading-relaxed border-l-2 border-slate-200 pl-3"
                                                            >
                                                                {ex}
                                                            </p>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        )
                                    })}
                                </div>
                            </div>
                        </div>
                    )}
                </>
            )}

            <p className="text-center text-xs text-slate-400 pt-2">
                Answers are generated strictly from your saved FlowDesk library.
            </p>

            <ItemReaderDrawer
                itemId={readerItemId}
                onClose={() => setReaderItemId(null)}
            />
        </div>
    )
}
