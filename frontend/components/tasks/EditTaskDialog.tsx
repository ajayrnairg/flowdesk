"use client"

import { useState, useEffect } from "react"
import { TaskOut, TaskPriority, TaskScope } from "@/types/task"
import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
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
import { Calendar as CalendarIcon, X } from "lucide-react"
import { toast } from "sonner"
import { useApi } from "@/hooks/useApi"
import { addDays, formatLocalDate, formatRelativeDate, parseLocalDate } from "@/lib/dates"

interface Props {
    task: TaskOut | null
    onClose: () => void
    onUpdated: () => void
}

export default function EditTaskDialog({ task, onClose, onUpdated }: Props) {
    const { api: getAuthenticatedApi } = useApi()
    const [title, setTitle] = useState("")
    const [notes, setNotes] = useState("")
    const [taskScope, setTaskScope] = useState<TaskScope>(TaskScope.DAILY)
    const [priority, setPriority] = useState<TaskPriority>(TaskPriority.MEDIUM)
    const [startDate, setStartDate] = useState<Date | undefined>(undefined)
    const [dueDate, setDueDate] = useState<Date | undefined>(undefined)
    const [isRecurring, setIsRecurring] = useState(false)
    const [isActive, setIsActive] = useState(true)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState("")

    useEffect(() => {
        if (task) {
            setTitle(task.title)
            setNotes(task.notes || "")
            setTaskScope(task.scope)
            setPriority(task.priority)
            setIsRecurring(task.is_recurring)
            setIsActive(task.is_active ?? true)
            setStartDate(parseLocalDate(task.start_date))
            setDueDate(parseLocalDate(task.due_date))
            setError("")
        }
    }, [task])

    const handleSubmit = async () => {
        if (!task) return
        if (!title.trim()) {
            setError("Title is required")
            return
        }

        setSaving(true)
        try {
            const api = await getAuthenticatedApi()
            await api.patch(`/tasks/${task.id}`, {
                title: title.trim(),
                notes: notes.trim() || null,
                scope: taskScope,
                priority,
                start_date: startDate ? formatLocalDate(startDate) : null,
                due_date: dueDate ? formatLocalDate(dueDate) : null,
                is_recurring: isRecurring,
                is_active: isActive,
            })
            toast.success("Task updated")
            onUpdated()
            onClose()
        } catch {
            toast.error("Failed to update task")
        } finally {
            setSaving(false)
        }
    }

    if (!task) return null

    const startYmd = startDate ? formatLocalDate(startDate) : null
    const dueYmd = dueDate ? formatLocalDate(dueDate) : null

    return (
        <Dialog open={!!task} onOpenChange={(open) => !open && onClose()}>
            <DialogContent
                className="sm:max-w-md max-h-[90vh] overflow-y-auto"
                onOpenAutoFocus={(e) => e.preventDefault()}
            >
                <DialogHeader>
                    <DialogTitle>{task.is_recurring ? "Edit Routine" : "Edit Task"}</DialogTitle>
                </DialogHeader>

                <div className="space-y-4 pt-1">
                    <div className="space-y-1.5">
                        <Label htmlFor="edit-task-title">Title</Label>
                        <Input
                            id="edit-task-title"
                            value={title}
                            onChange={(e) => setTitle(e.target.value)}
                        />
                        {error && <p className="text-xs text-red-600">{error}</p>}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                            <Label>List</Label>
                            <Select value={taskScope} onValueChange={(v) => setTaskScope(v as TaskScope)}>
                                <SelectTrigger className="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="DAILY">Today</SelectItem>
                                    <SelectItem value="WEEKLY">This Week</SelectItem>
                                    <SelectItem value="MONTHLY">This Month</SelectItem>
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
                        <div className="flex items-center justify-between">
                            <Label>Start / Scheduled Date</Label>
                            <span className="text-xs text-slate-500">{startYmd ? `${formatRelativeDate(startYmd)} (${startYmd})` : "Unscheduled"}</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setStartDate(new Date())}>
                                Today
                            </Button>
                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setStartDate(addDays(new Date(), 1))}>
                                Tomorrow
                            </Button>
                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setStartDate(addDays(new Date(), 7))}>
                                Next Week
                            </Button>
                            <Popover>
                                <PopoverTrigger asChild>
                                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs gap-1">
                                        <CalendarIcon className="w-3 h-3" />
                                        Pick date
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
                                    onClick={() => setStartDate(undefined)}
                                    aria-label="Clear start date"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </Button>
                            )}
                        </div>
                    </div>

                    {/* Deadline (Due Date) */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <Label>Deadline <span className="text-xs font-normal text-slate-400">(optional)</span></Label>
                            <span className="text-xs text-slate-500">{dueYmd ? `${formatRelativeDate(dueYmd)} (${dueYmd})` : "No deadline"}</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setDueDate(addDays(startDate || new Date(), 3))}>
                                +3d
                            </Button>
                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setDueDate(addDays(startDate || new Date(), 7))}>
                                +1w
                            </Button>
                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setDueDate(addDays(startDate || new Date(), 30))}>
                                +1m
                            </Button>
                            <Popover>
                                <PopoverTrigger asChild>
                                    <Button type="button" size="sm" variant="outline" className="h-7 text-xs gap-1">
                                        <CalendarIcon className="w-3 h-3" />
                                        Pick deadline
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-auto p-0" align="start">
                                    <Calendar
                                        mode="single"
                                        selected={dueDate}
                                        defaultMonth={dueDate || startDate || new Date()}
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
                                    onClick={() => setDueDate(undefined)}
                                    aria-label="Clear deadline"
                                >
                                    <X className="w-3.5 h-3.5" />
                                </Button>
                            )}
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <Label htmlFor="edit-task-notes">Notes</Label>
                        <Textarea
                            id="edit-task-notes"
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            rows={3}
                        />
                    </div>

                    {task.is_recurring && (
                        <div className="flex items-center space-x-2 rounded-lg border bg-slate-50 p-3">
                            <Checkbox
                                id="edit-active"
                                checked={isActive}
                                onCheckedChange={(checked) => setIsActive(!!checked)}
                            />
                            <Label htmlFor="edit-active" className="cursor-pointer">
                                Active (spawns automatically each cycle)
                            </Label>
                        </div>
                    )}

                    <div className="flex justify-end gap-2 pt-2">
                        <Button type="button" variant="outline" onClick={onClose}>
                            Cancel
                        </Button>
                        <Button type="button" onClick={handleSubmit} disabled={saving}>
                            {saving ? "Saving..." : "Save Changes"}
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    )
}
