"use client"

import { useState } from "react"
import {
    CONTENT_TYPE_COLORS,
    CONTENT_TYPE_LABELS,
    KnowledgeItemOut,
} from "@/lib/knowledge"
import { useApi } from "@/hooks/useApi"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import {
    MoreVertical,
    FileText,
    Globe,
    Code2,
    PlayCircle,
    MessageSquare,
    FileType,
    ExternalLink,
} from "lucide-react"
import { toast } from "sonner"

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

export default function LibraryItemCard({
    item,
    onOpen,
    onStatusChanged,
}: {
    item: KnowledgeItemOut
    onOpen?: (itemId: string) => void
    onStatusChanged?: (itemId: string, status: "UNREAD" | "READING" | "DONE") => void
}) {
    const { api: getAuthenticatedApi } = useApi()
    const [readStatus, setReadStatus] = useState<"UNREAD" | "READING" | "DONE">(item.read_status)

    const style = CONTENT_TYPE_COLORS[item.content_type] || CONTENT_TYPE_COLORS.article
    const Icon = TYPE_ICON[item.content_type] || Globe
    const dot = STATUS_DOT[readStatus] || STATUS_DOT.UNREAD

    const handleStatus = async (status: "READING" | "DONE" | "UNREAD") => {
        const prev = readStatus
        setReadStatus(status)
        try {
            const api = await getAuthenticatedApi()
            await api.patch(`/knowledge/${item.id}/read-status`, { read_status: status })
            onStatusChanged?.(item.id, status)
        } catch {
            setReadStatus(prev)
            toast.error("Failed to update status")
        }
    }

    const handleClick = () => {
        if (onOpen) {
            onOpen(item.id)
        } else if (item.url) {
            window.open(item.url, "_blank", "noopener,noreferrer")
        }
    }

    return (
        <div
            onClick={handleClick}
            className="w-52 shrink-0 rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm hover:shadow-md transition-all cursor-pointer flex flex-col justify-between group"
        >
            {/* Visual top strip — clean tinted header or non-avatar thumbnail */}
            <div className={`relative h-24 overflow-hidden ${style.bg} flex items-center justify-center border-b ${style.border}`}>
                {item.cover_image_url && item.content_type === "youtube" ? (
                    <img
                        src={item.cover_image_url}
                        alt=""
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform"
                    />
                ) : (
                    <div className="flex items-center gap-2">
                        {item.cover_image_url && item.content_type === "github" ? (
                            <img
                                src={item.cover_image_url}
                                alt=""
                                className="w-9 h-9 rounded-full border border-white shadow-sm object-cover"
                            />
                        ) : (
                            <div className={`p-2.5 rounded-xl bg-white/80 shadow-sm ${style.text}`}>
                                <Icon className="w-5 h-5" />
                            </div>
                        )}
                    </div>
                )}

                <span
                    title={dot.label}
                    aria-label={dot.label}
                    className={`absolute top-2 right-2 w-2.5 h-2.5 rounded-full ring-2 ring-white ${dot.cls}`}
                />
                <span className={`absolute bottom-1.5 left-2 text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-white/90 ${style.text}`}>
                    {CONTENT_TYPE_LABELS[item.content_type] || item.content_type}
                </span>
            </div>

            {/* Body (never overlaps footer!) */}
            <div className="p-3 flex flex-col gap-2 flex-1 justify-between">
                <p className="text-sm font-medium leading-snug text-slate-900 line-clamp-2 group-hover:text-indigo-700 transition-colors">
                    {item.title || "Untitled"}
                </p>

                <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-100 mt-auto">
                    <span className="text-xs text-slate-400 truncate">
                        {item.estimated_read_minutes ? `${item.estimated_read_minutes} min` : dot.label}
                    </span>

                    <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                        {item.url && (
                            <a
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1 text-slate-400 hover:text-indigo-600 rounded"
                                aria-label="Open original URL"
                            >
                                <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                        )}
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 text-slate-400 hover:text-slate-700"
                                    aria-label="Item actions"
                                >
                                    <MoreVertical className="w-4 h-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => handleStatus("READING")}>
                                    Mark as Reading
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleStatus("DONE")}>
                                    Mark as Done
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleStatus("UNREAD")}>
                                    Mark as Unread
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
            </div>
        </div>
    )
}
