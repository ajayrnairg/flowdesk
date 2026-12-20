"use client"

import { useState, useEffect } from "react"
import { TaskPriority, TaskScope } from "@/types/task"
import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Calendar } from "@/components/ui/calendar"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import { Calendar as CalendarIcon, Plus, X } from "lucide-react"
import { toast } from "sonner"
import { useApi } from "@/hooks/useApi"
import { addDays, formatLocalDate, formatRelativeDate, parseLocalDate } from "@/lib/dates"

interface Props {
    scope: TaskScope
    onCreated: () => void
    open?: boolean
    onOpenChange?: (open: boolean) => void
    triggerLabel?: string
    initialTitle?: string
    hideTrigger?: boolean
}

const SCOPE_OPTIONS: { value: TaskScope; label: string }[] = [
    { value: TaskScope.DAILY, label: "Today" },
    { value: TaskScope.WEEKLY, label: "This Week" },
    { value: TaskScope.MONTHLY, label: "This Month" },
]

export default function AddTaskDialog({
    scope,
    onCreated,
    open: controlledOpen,
    onOpenChange: controlledOnOpenChange,
    triggerLabel = "New Task",
    initialTitle = "",
    hideTrigger = false,
}: Props) {
    const { api: getAuthenticatedApi } = useApi()
    const [internalOpen, setInternalOpen] = useState(false)
    const open = controlledOpen ?? internalOpen
    const setOpen = controlledOnOpenChange ?? setInternalOpen

    const [title, setTitle] = useState(initialTitle)
    const [notes, setNotes] = useState("")
    const [taskScope, setTaskScope] = useState<TaskScope>(scope)
    const [priority, setPriority] = useState<TaskPriority>(TaskPriority.MEDIUM)
    const [startDate, setStartDate] = useState<Date | undefined>(new Date())
    const [dueDate, setDueDate] = useState<Date | undefined>(undefined)
    const [isRecurring, setIsRecurring] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [error, setError] = useState("")

    useEffect(() => {
        if (open) {
            setTaskScope(scope)
            if (initialTitle) setTitle(initialTitle)
        }
    }, [open, scope, initialTitle])

    const applyStartChip = (daysFromToday: number | null) => {
        if (daysFromToday === null) {
            setStartDate(undefined)
        } else {
            setStartDate(addDays(new Date(), daysFromToday))
        }
    }

    const applyDueOffset = (daysFromStart: number | null) => {
        if (daysFromStart === null) {
            setDueDate(undefined)
            return
        }
        const base = startDate || new Date()
        setDueDate(addDays(base, daysFromStart))
    }

    const handleSubmit = async () => {
        if (!title.trim()) {
            setError("Title is required")
            return
        }
        setSubmitting(true)
        setError("")
        try {
            const api = await getAuthenticatedApi()
            await api.post("/tasks", {
                title: title.trim(),
                notes: notes.trim() || null,
                scope: taskScope,
                priority,
                start_date: startDate ? formatLocalDate(startDate) : null,
                due_date: dueDate ? formatLocalDate(dueDate) : null,
                is_recurring: isRecurring,
                is_active: true,
            })

            toast.success(isRecurring ? "Routine created & scheduled" : "Task added")
            setOpen(false)
            setTitle("")
            setNotes("")
            setPriority(TaskPriority.MEDIUM)
            setStartDate(new Date())
            setDueDate(undefined)
            setIsRecurring(false)
            onCreated()
        } catch (err: any) {
            const detail = err?.response?.data?.detail
            setError(typeof detail === "string" ? detail : "Failed to create task")
        } finally {
            setSubmitting(false)
        }
    }

    const startYmd = startDate ? formatLocalDate(startDate) : null
    const dueYmd = dueDate ? formatLocalDate(dueDate) : null

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            {!hideTrigger && (
                <DialogTrigger asChild>
                    <Button size="sm" className="gap-1.5">
                        <Plus className="w-4 h-4" />
                        {triggerLabel}
                    </Button>
                </DialogTrigger>
            )}

            <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Add Task</DialogTitle>
                </DialogHeader>

                <div className="space-y-4 pt-1">
                    {/* Title */}
                    <div className="space-y-1.5">
                        <Label htmlFor="add-task-title">Title</Label>
                        <Input
                            id="add-task-title"
                            placeholder="What needs to get done?"
                            value={title}
                            onChange={(e) => {
                                setTitle(e.target.value)
                                if (error) setError("")
                            }}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault()
                                    handleSubmit()
                                }
                            }}
                        />
                        {error && <p className="text-xs text-red-600">{error}</p>}
                    </div>

                    {/* Scope + Priority */}
                    <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                            <Label>List</Label>
                            <Select value={taskScope} onValueChange={(v) => setTaskScope(v as TaskScope)}>
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {SCOPE_OPTIONS.map((o) => (
                                        <SelectItem key={o.value} value={o.value}>
                                            {o.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-1.5">
                            <Label>Priority</Label>
                            <Select value={priority} onValueChange={(v) => setPriority(v as TaskPriority)}>
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="HIGH">High</SelectItem>
                                    <SelectItem value="MEDIUM">Medium</SelectItem>
                                    <SelectItem value="LOW">Low</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    {/* Start / Scheduled Date */}
                    <div className="space-y-2">
                        <Label>Start / Scheduled Date</Label>
                        <div className="flex flex-wrap gap-1.5">
                            <Button
                                type="button"
                                size="sm"
                                variant={startYmd === formatLocalDate(new Date()) ? "default" : "outline"}
                                className="h-7 text-xs"
                                onClick={() => applyStartChip(0)}
                            >
                                Today
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={startYmd === formatLocalDate(addDays(new Date(), 1)) ? "default" : "outline"}
                                className="h-7 text-xs"
                                onClick={() => applyStartChip(1)}
                            >
                                Tomorrow
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={startYmd === formatLocalDate(addDays(new Date(), 7)) ? "default" : "outline"}
                                className="h-7 text-xs"
                                onClick={() => applyStartChip(7)}
                            >
                                Next Week
                            </Button>
                            <Popover>
                                <PopoverTrigger asChild>
                                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs gap-1">
                                        <CalendarIcon className="w-3 h-3" />
                                        {startYmd ? formatRelativeDate(startYmd) : "Pick date"}
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-auto p-0" align="start">
                                    <Calendar
                                        mode="single"
                                        selected={startDate}
                                        defaultMonth={startDate || new Date()}
                                        onSelect={setStartDate}
                                    />
                                </PopoverContent>
                            </Popover>
                            {startDate && (
                                <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 text-slate-400"
                                    onClick={() => applyStartChip(null)}
                                    aria-label="Clear start date"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </Button>
                            )}
                        </div>
                    </div>

                    {/* Optional Deadline (Due Date) */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <Label>Deadline <span className="text-xs font-normal text-slate-400">(optional)</span></Label>
                            {dueYmd && (
                                <span className="text-xs text-slate-500">
                                    {startYmd ? `${formatRelativeDate(startYmd)} → ` : ""}
                                    Due {formatRelativeDate(dueYmd)}
                                </span>
                            )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => applyDueOffset(3)}>
                                +3d
                            </Button>
                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => applyDueOffset(7)}>
                                +1w
                            </Button>
                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => applyDueOffset(30)}>
                                +1m
                            </Button>
                            <Popover>
                                <PopoverTrigger asChild>
                                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs gap-1">
                                        <CalendarIcon className="w-3 h-3" />
                                        {dueYmd ? formatRelativeDate(dueYmd) : "Pick deadline"}
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-auto p-0" align="start">
                                    <Calendar
                                        mode="single"
                                        selected={dueDate}
                                        defaultMonth={dueDate || parseLocalDate(startYmd) || new Date()}
                                        onSelect={setDueDate}
                                    />
                                </PopoverContent>
                            </Popover>
                            {dueDate && (
                                <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 text-slate-400"
                                    onClick={() => applyDueOffset(null)}
                                    aria-label="Clear deadline"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </Button>
                            )}
                        </div>
                    </div>

                    {/* Notes */}
                    <div className="space-y-1.5">
                        <Label htmlFor="add-task-notes">Notes <span className="text-xs font-normal text-slate-400">(optional)</span></Label>
                        <Textarea
                            id="add-task-notes"
                            placeholder="Links, context, or acceptance criteria..."
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            rows={2}
                        />
                    </div>

                    {/* Recurring */}
                    <div className="flex items-start space-x-2.5 rounded-lg border bg-slate-50 p-3">
                        <Checkbox
                            id="add-recurring"
                            checked={isRecurring}
                            onCheckedChange={(checked) => setIsRecurring(!!checked)}
                            className="mt-0.5"
                        />
                        <div className="space-y-0.5">
                            <Label htmlFor="add-recurring" className="cursor-pointer">
                                Repeat automatically ({taskScope === TaskScope.DAILY ? "every day" : taskScope === TaskScope.WEEKLY ? "every week" : "every month"})
                            </Label>
                            <p className="text-xs text-slate-500">
                                Creates 1 fresh task per cycle and tracks your completion streak in Routines.
                            </p>
                        </div>
                    </div>

                    {/* Footer buttons */}
                    <div className="flex justify-end gap-2 pt-2">
                        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                            Cancel
                        </Button>
                        <Button type="button" onClick={handleSubmit} disabled={submitting}>
                            {submitting ? "Adding..." : isRecurring ? "Create Routine" : "Add Task"}
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    )
}
