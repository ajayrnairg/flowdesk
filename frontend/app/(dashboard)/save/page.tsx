"use client"

import { useEffect, useState, Suspense } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useApi } from "@/hooks/useApi"
import { LibraryCollection } from "@/lib/library"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
    Select,
    SelectTrigger,
    SelectValue,
    SelectContent,
    SelectItem,
} from "@/components/ui/select"
import { toast } from "sonner"

function extractFirstUrl(text: string): string | null {
    const match = text.match(/https?:\/\/[^\s]+/)
    return match ? match[0] : null
}

function SaveForm() {
    const { api: getAuthenticatedApi } = useApi()
    const params = useSearchParams()

    const rawUrlParam = params.get("url") || ""
    const titleParam = params.get("title") || ""
    const textParam = params.get("text") || ""
    const typeParam = params.get("type") || ""

    // Android share_target often puts the shared URL inside `text` instead of `url`
    const inferredUrl = rawUrlParam || (extractFirstUrl(textParam) || "")
    const [url, setUrl] = useState(inferredUrl)
    const [title, setTitle] = useState(titleParam)
    const [selectedText, setSelectedText] = useState(
        textParam && textParam.trim() !== inferredUrl ? textParam : ""
    )
    const [collections, setCollections] = useState<LibraryCollection[]>([])
    const [selectedCollectionId, setSelectedCollectionId] = useState<string>("none")
    const [isPriority, setIsPriority] = useState(false)
    const [loading, setLoading] = useState(false)
    const [success, setSuccess] = useState(false)

    useEffect(() => {
        const fetchCollections = async () => {
            try {
                const api = await getAuthenticatedApi()
                const res = await api.get("/collections")
                setCollections(res.data || [])
            } catch {
                // non-fatal
            }
        }
        fetchCollections()
    }, [getAuthenticatedApi])

    const handleSave = async () => {
        if (!url.trim() && !selectedText.trim()) {
            toast.error("Provide a URL or text to save")
            return
        }
        setLoading(true)
        const collection_id = selectedCollectionId !== "none" ? selectedCollectionId : undefined

        try {
            const api = await getAuthenticatedApi()
            if (selectedText.trim() && !url.trim()) {
                await api.post("/knowledge/note", {
                    title: title.trim() || undefined,
                    raw_text: selectedText.trim(),
                    collection_id,
                    is_priority: isPriority,
                })
            } else if (!selectedText.trim() && url.trim()) {
                await api.post("/knowledge", {
                    url: url.trim(),
                    collection_id,
                    is_priority: isPriority,
                })
            } else {
                await api.post("/knowledge/bookmarklet", {
                    url: url.trim(),
                    page_title: title.trim() || "Untitled",
                    selected_text: selectedText.trim(),
                    content_type: typeParam || "article",
                    collection_id,
                    is_priority: isPriority,
                })
            }
            setSuccess(true)
            toast.success("Saved to FlowDesk Library!")
        } catch {
            toast.error("Failed to save")
        } finally {
            setLoading(false)
        }
    }

    return (
        <CardContent className="space-y-4">
            <div className="space-y-1.5">
                <Label htmlFor="save-url">URL (optional if pasting text)</Label>
                <Input
                    id="save-url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://..."
                />
            </div>

            <div className="space-y-1.5">
                <Label htmlFor="save-title">Title (optional)</Label>
                <Input
                    id="save-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Auto-generated if left blank"
                />
            </div>

            <div className="flex justify-between items-center text-sm">
                <span className="text-slate-500">Mode</span>
                <Badge variant="secondary">
                    {selectedText.trim() && !url.trim()
                        ? "Note / Text"
                        : url.trim() && selectedText.trim()
                        ? "Clip with URL"
                        : "URL Auto-Extract"}
                </Badge>
            </div>

            <div className="space-y-1.5">
                <Label htmlFor="save-text">Text / Highlight (optional)</Label>
                <Textarea
                    id="save-text"
                    value={selectedText}
                    onChange={(e) => setSelectedText(e.target.value)}
                    className="min-h-[140px] max-h-[260px]"
                    placeholder="Paste or edit text from any source..."
                />
            </div>

            <div className="space-y-1.5">
                <Label>Collection (optional)</Label>
                <Select value={selectedCollectionId} onValueChange={setSelectedCollectionId}>
                    <SelectTrigger className="w-full">
                        <SelectValue placeholder="Auto-categorize" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="none">Auto-categorize</SelectItem>
                        {collections
                            .filter((c) => !c.is_default)
                            .map((c) => (
                                <SelectItem key={c.id} value={c.id}>
                                    {c.emoji ? `${c.emoji} ` : ""}
                                    {c.name}
                                </SelectItem>
                            ))}
                    </SelectContent>
                </Select>
            </div>

            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                    type="checkbox"
                    checked={isPriority}
                    onChange={(e) => setIsPriority(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                />
                Add to Priority List (Morning Digest)
            </label>

            {!success ? (
                <Button onClick={handleSave} disabled={loading} className="w-full">
                    {loading ? "Saving..." : "Save to Library"}
                </Button>
            ) : (
                <div className="text-center space-y-3 pt-2">
                    <p className="text-emerald-600 text-sm font-medium">
                        Saved & queued for summarizing + search indexing!
                    </p>
                    <Button asChild variant="outline" className="w-full">
                        <Link href="/library">Open Library</Link>
                    </Button>
                </div>
            )}
        </CardContent>
    )
}

export default function SavePage() {
    return (
        <div className="flex items-center justify-center min-h-[80vh] p-4">
            <Card className="w-full max-w-lg">
                <CardHeader>
                    <CardTitle>Save to FlowDesk</CardTitle>
                </CardHeader>
                <Suspense fallback={<CardContent>Loading...</CardContent>}>
                    <SaveForm />
                </Suspense>
            </Card>
        </div>
    )
}
