"use client"

import { useEffect, useRef, useState } from "react"
import { useApi } from "@/hooks/useApi"
import {
    Dialog,
    DialogTrigger,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Link2, FileText, Upload, Plus } from "lucide-react"
import { toast } from "sonner"

interface Props {
    onAdded: () => void
    defaultTab?: "url" | "note" | "pdf"
    open?: boolean
    onOpenChange?: (open: boolean) => void
    hideTrigger?: boolean
}

function isBareUrl(val: string): boolean {
    const t = val.trim()
    if (!t || t.includes(" ") || t.includes("\n")) return false
    try {
        const u = new URL(t)
        return u.protocol === "http:" || u.protocol === "https:"
    } catch {
        return false
    }
}

export default function AddKnowledgeDialog({
    onAdded,
    defaultTab = "url",
    open: controlledOpen,
    onOpenChange: controlledOnOpenChange,
    hideTrigger = false,
}: Props) {
    const { api: getAuthenticatedApi } = useApi()
    const [internalOpen, setInternalOpen] = useState(false)
    const open = controlledOpen ?? internalOpen
    const setOpen = controlledOnOpenChange ?? setInternalOpen

    const [tab, setTab] = useState<"url" | "note" | "pdf">(defaultTab)
    const [collections, setCollections] = useState<any[]>([])
    const [selectedCollectionId, setSelectedCollectionId] = useState<string>("none")
    const [isPriority, setIsPriority] = useState(false)
    const [tagsInput, setTagsInput] = useState("")
    const [loading, setLoading] = useState(false)

    // URL tab
    const [url, setUrl] = useState("")

    // Note tab
    const [noteTitle, setNoteTitle] = useState("")
    const [noteText, setNoteText] = useState("")
    const [noteSourceUrl, setNoteSourceUrl] = useState("")

    // PDF tab
    const [pdfFile, setPdfFile] = useState<File | null>(null)
    const fileInputRef = useRef<HTMLInputElement | null>(null)

    useEffect(() => {
        if (open) {
            setTab(defaultTab)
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
        }
    }, [open, defaultTab, getAuthenticatedApi])

    const parseTags = () =>
        tagsInput
            .split(",")
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean)

    const resetAndClose = () => {
        setUrl("")
        setNoteTitle("")
        setNoteText("")
        setNoteSourceUrl("")
        setPdfFile(null)
        setSelectedCollectionId("none")
        setTagsInput("")
        setIsPriority(false)
        setOpen(false)
    }

    const handleSubmit = async () => {
        setLoading(true)
        const tags = parseTags()
        const collection_id = selectedCollectionId !== "none" ? selectedCollectionId : undefined

        try {
            const api = await getAuthenticatedApi()

            if (tab === "url") {
                if (!isBareUrl(url)) {
                    toast.error("Please enter a valid http/https URL")
                    setLoading(false)
                    return
                }
                const res = await api.post("/knowledge", {
                    url: url.trim(),
                    collection_id,
                    tags: tags.length ? tags : undefined,
                    is_priority: isPriority,
                })
                if (res.data?.status === "use_bookmarklet") {
                    toast.info("Social link detected", {
                        description: "Twitter/LinkedIn block scraping. Switching to Paste Text tab.",
                    })
                    setNoteSourceUrl(url.trim())
                    setTab("note")
                    setLoading(false)
                    return
                }
                toast.success("Saved! Extracting & indexing in background.")
            } else if (tab === "note") {
                if (!noteText.trim()) {
                    toast.error("Paste some text or notes first")
                    setLoading(false)
                    return
                }
                if (noteSourceUrl.trim() && !isBareUrl(noteSourceUrl)) {
                    toast.error("Source URL must start with http:// or https://")
                    setLoading(false)
                    return
                }
                await api.post("/knowledge/note", {
                    title: noteTitle.trim() || undefined,
                    raw_text: noteText.trim(),
                    url: noteSourceUrl.trim() || undefined,
                    tags: tags.length ? tags : undefined,
                    collection_id,
                    is_priority: isPriority,
                })
                toast.success("Note saved! Summarizing & indexing for search.")
            } else {
                if (!pdfFile) {
                    toast.error("Choose a PDF file first")
                    setLoading(false)
                    return
                }
                const formData = new FormData()
                formData.append("file", pdfFile)
                await api.post("/knowledge/upload-pdf", formData, {
                    headers: { "Content-Type": "multipart/form-data" },
                })
                toast.success("PDF uploaded! Extracting & indexing for search.")
            }

            resetAndClose()
            onAdded()
        } catch (err: any) {
            const msg = err?.response?.data?.detail
            toast.error(typeof msg === "string" ? msg : "Failed to save item")
        } finally {
            setLoading(false)
        }
    }

    const wordCount = noteText.trim() ? noteText.trim().split(/\s+/).length : 0

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            {!hideTrigger && (
                <DialogTrigger asChild>
                    <Button size="sm" className="gap-1.5">
                        <Plus className="w-4 h-4" />
                        Add
                    </Button>
                </DialogTrigger>
            )}

            <DialogContent className="sm:max-w-lg max-h-[92vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Add to Library</DialogTitle>
                    <DialogDescription>
                        Save a link, paste long text from any source, or upload a PDF — FlowDesk summarizes and indexes it for AI search.
                    </DialogDescription>
                </DialogHeader>

                <Tabs value={tab} onValueChange={(v) => setTab(v as any)} className="pt-1">
                    <TabsList className="grid w-full grid-cols-3">
                        <TabsTrigger value="url" className="gap-1.5 text-xs sm:text-sm">
                            <Link2 className="w-3.5 h-3.5" /> URL
                        </TabsTrigger>
                        <TabsTrigger value="note" className="gap-1.5 text-xs sm:text-sm">
                            <FileText className="w-3.5 h-3.5" /> Paste Text
                        </TabsTrigger>
                        <TabsTrigger value="pdf" className="gap-1.5 text-xs sm:text-sm">
                            <Upload className="w-3.5 h-3.5" /> PDF
                        </TabsTrigger>
                    </TabsList>

                    <TabsContent value="url" className="space-y-3 pt-3">
                        <div className="space-y-1.5">
                            <Label htmlFor="add-url-input">URL</Label>
                            <Input
                                id="add-url-input"
                                placeholder="https://example.com/article, YouTube, or GitHub repo"
                                value={url}
                                onChange={(e) => setUrl(e.target.value)}
                            />
                            <p className="text-xs text-slate-500">
                                Articles, YouTube videos, and GitHub repos are auto-extracted and classified.
                            </p>
                        </div>
                    </TabsContent>

                    <TabsContent value="note" className="space-y-3 pt-3">
                        <div className="space-y-1.5">
                            <Label htmlFor="add-note-title">
                                Title <span className="text-xs font-normal text-slate-400">(optional — auto-generated if blank)</span>
                            </Label>
                            <Input
                                id="add-note-title"
                                placeholder="e.g. CAP Theorem Notes"
                                value={noteTitle}
                                onChange={(e) => setNoteTitle(e.target.value)}
                            />
                        </div>

                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                                <Label htmlFor="add-note-body">Text / Markdown</Label>
                                <span className="text-xs text-slate-400">
                                    {wordCount} words · {noteText.length.toLocaleString()} chars
                                </span>
                            </div>
                            <Textarea
                                id="add-note-body"
                                placeholder="Paste articles, ChatGPT answers, docs, tweets, meeting notes, or study material here..."
                                value={noteText}
                                onChange={(e) => setNoteText(e.target.value)}
                                className="min-h-[180px] max-h-[300px] font-normal text-sm"
                            />
                            {isBareUrl(noteText) && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setUrl(noteText.trim())
                                        setNoteText("")
                                        setTab("url")
                                    }}
                                    className="text-xs text-indigo-600 hover:underline"
                                >
                                    That looks like a URL — switch to URL tab to auto-fetch it →
                                </button>
                            )}
                        </div>

                        <div className="space-y-1.5">
                            <Label htmlFor="add-note-source">
                                Source URL <span className="text-xs font-normal text-slate-400">(optional)</span>
                            </Label>
                            <Input
                                id="add-note-source"
                                placeholder="https://..."
                                value={noteSourceUrl}
                                onChange={(e) => setNoteSourceUrl(e.target.value)}
                            />
                        </div>
                    </TabsContent>

                    <TabsContent value="pdf" className="space-y-3 pt-3">
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="application/pdf,.pdf"
                            className="hidden"
                            onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
                        />
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="w-full rounded-xl border-2 border-dashed border-slate-300 hover:border-indigo-400 bg-slate-50 hover:bg-indigo-50/40 p-8 text-center transition-colors"
                        >
                            <Upload className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                            {pdfFile ? (
                                <div>
                                    <p className="text-sm font-medium text-slate-800">{pdfFile.name}</p>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        {(pdfFile.size / 1024 / 1024).toFixed(2)} MB · Click to change
                                    </p>
                                </div>
                            ) : (
                                <div>
                                    <p className="text-sm font-medium text-slate-700">Click to select a PDF</p>
                                    <p className="text-xs text-slate-500 mt-0.5">Max 10 MB · Full text extracted for search</p>
                                </div>
                            )}
                        </button>
                    </TabsContent>
                </Tabs>

                {/* Shared metadata */}
                {tab !== "pdf" && (
                    <div className="space-y-3 pt-2 border-t">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1.5">
                                <Label>Collection <span className="text-xs font-normal text-slate-400">(optional)</span></Label>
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
                                                    <div className="flex items-center gap-2">
                                                        <span
                                                            className="w-2 h-2 rounded-full"
                                                            style={{ backgroundColor: c.color || "#64748b" }}
                                                        />
                                                        {c.emoji ? `${c.emoji} ` : ""}
                                                        {c.name}
                                                    </div>
                                                </SelectItem>
                                            ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="space-y-1.5">
                                <Label htmlFor="add-tags-input">Tags <span className="text-xs font-normal text-slate-400">(comma-separated)</span></Label>
                                <Input
                                    id="add-tags-input"
                                    placeholder="java, system-design"
                                    value={tagsInput}
                                    onChange={(e) => setTagsInput(e.target.value)}
                                />
                            </div>
                        </div>

                        <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer pt-1">
                            <input
                                type="checkbox"
                                checked={isPriority}
                                onChange={(e) => setIsPriority(e.target.checked)}
                                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            Add to Priority List (Morning Digest)
                        </label>
                    </div>
                )}

                <div className="flex justify-end gap-2 pt-3">
                    <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                        Cancel
                    </Button>
                    <Button
                        type="button"
                        onClick={handleSubmit}
                        disabled={
                            loading ||
                            (tab === "url" && !url.trim()) ||
                            (tab === "note" && !noteText.trim()) ||
                            (tab === "pdf" && !pdfFile)
                        }
                    >
                        {loading
                            ? "Saving..."
                            : tab === "note"
                            ? "Save Note"
                            : tab === "pdf"
                            ? "Upload PDF"
                            : "Save URL"}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    )
}
