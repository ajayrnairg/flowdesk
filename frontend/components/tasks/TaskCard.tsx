"use client"

import { useState } from "react"
import { TaskOut, TaskScope } from "@/types/task"
import { Checkbox } from "@/components/ui/checkbox"
import { Button } from "@/components/ui/button"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"
import { Trash2, Edit, RefreshCcw, Calendar, Flag } from "lucide-react"
import { formatRelativeDate, isBeforeToday } from "@/lib/dates"

interface Props {
    task: TaskOut
    todayYmd?: string
    onToggle: (task: TaskOut) => void
    onDelete: (id: string) => void
    onEdit?: (task: TaskOut) => void
    showScope?: boolean
}

const PRIORITY_ACCENT: Record<string, string> = {
    HIGH: "border-l-red-500",
    MEDIUM: "border-l-amber-400",
    LOW: "border-l-emerald-500",
}

const PRIORITY_BADGE: Record<string, string> = {
    HIGH: "bg-red-50 text-red-700 border-red-200",
    MEDIUM: "bg-amber-50 text-amber-700 border-amber-200",
    LOW: "bg-emerald-50 text-emerald-700 border-emerald-200",
}

const SCOPE_SHORT: Record<TaskScope, string> = {
    DAILY: "Today",
    WEEKLY: "Week",
    MONTHLY: "Month",
}

export default function TaskCard({
    task,
    todayYmd,
    onToggle,
    onDelete,
    onEdit,
    showScope = false,
}: Props) {
    const [deleteOpen, setDeleteOpen] = useState(false)

    const isDeadlineOverdue = !task.is_done && isBeforeToday(task.due_date, todayYmd)
    const isStartPast =
        !task.is_done &&
        !isDeadlineOverdue &&
        task.scope === TaskScope.DAILY &&
        isBeforeToday(task.start_date, todayYmd)
    const overdue = isDeadlineOverdue || isStartPast

    const startLabel = task.start_date ? formatRelativeDate(task.start_date, todayYmd) : null
    const dueLabel = task.due_date ? formatRelativeDate(task.due_date, todayYmd) : null

    return (
        <div
            className={[
                "flex items-start sm:items-center justify-between gap-2 p-3.5 sm:p-4 rounded-xl border border-l-4 bg-white shadow-sm transition-all hover:shadow-md",
                PRIORITY_ACCENT[task.priority] || "border-l-slate-300",
                task.is_done ? "opacity-60 bg-slate-50/70" : "",
                overdue ? "border-red-200/80 bg-red-50/30" : "border-slate-200",
            ].join(" ")}
        >
            <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
                <Checkbox
                    checked={task.is_done}
                    onCheckedChange={() => onToggle(task)}
                    aria-label={task.is_done ? `Mark "${task.title}" incomplete` : `Complete "${task.title}"`}
                    className="mt-0.5 sm:mt-0 shrink-0"
                />

                <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center flex-wrap gap-1.5">
                        <p
                            className={`text-sm sm:text-[15px] font-medium leading-snug break-words ${
                                task.is_done ? "line-through text-slate-500" : "text-slate-900"
                            }`}
                        >
                            {task.title}
                        </p>
                        {task.parent_id && (
                            <span
                                title="From recurring routine"
                                aria-label="Recurring routine task"
                                className="inline-flex items-center text-blue-500"
                            >
                                <RefreshCcw className="w-3.5 h-3.5" />
                            </span>
                        )}
                        {overdue && (
                            <span className="text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded bg-red-100 text-red-700 tracking-wide">
                                Overdue
                            </span>
                        )}
                        {showScope && (
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                                {SCOPE_SHORT[task.scope]}
                            </span>
                        )}
                    </div>

                    <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                        {startLabel && (
                            <span className="inline-flex items-center gap-1">
                                <Calendar className="w-3 h-3" />
                                {task.scope === TaskScope.DAILY && startLabel === "Today"
                                    ? "Today"
                                    : `Start: ${startLabel}`}
                            </span>
                        )}
                        {dueLabel && (
                            <span
                                className={`inline-flex items-center gap-1 ${
                                    isDeadlineOverdue ? "text-red-600 font-medium" : ""
                                }`}
                            >
                                <Flag className="w-3 h-3" />
                                Due: {dueLabel}
                            </span>
                        )}
                        {!startLabel && !dueLabel && (
                            <span className="text-slate-400">No date</span>
                        )}
                    </div>
                </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
                <span
                    className={`hidden sm:inline-flex text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                        PRIORITY_BADGE[task.priority] || "bg-slate-50 text-slate-600 border-slate-200"
                    }`}
                >
                    {task.priority}
                </span>

                {onEdit && (
                    <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-500 hover:text-blue-600"
                        onClick={() => onEdit(task)}
                        aria-label={`Edit "${task.title}"`}
                        title="Edit task"
                    >
                        <Edit className="w-4 h-4" />
                    </Button>
                )}

                <Popover open={deleteOpen} onOpenChange={setDeleteOpen}>
                    <PopoverTrigger asChild>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-slate-400 hover:text-red-600"
                            aria-label={`Delete "${task.title}"`}
                            title="Delete task"
                        >
                            <Trash2 className="w-4 h-4" />
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent
                        className="w-48 p-3"
                        align="end"
                        onOpenAutoFocus={(e) => e.preventDefault()}
                    >
                        <p className="text-sm font-medium text-slate-800 mb-2.5">Delete this task?</p>
                        <div className="flex items-center gap-2 justify-end">
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() => setDeleteOpen(false)}
                            >
                                Cancel
                            </Button>
                            <Button
                                variant="destructive"
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() => {
                                    setDeleteOpen(false)
                                    onDelete(task.id)
                                }}
                            >
                                Delete
                            </Button>
                        </div>
                    </PopoverContent>
                </Popover>
            </div>
        </div>
    )
}
