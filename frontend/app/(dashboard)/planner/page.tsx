"use client"

import { Suspense, useCallback, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import {
    PlannerOverviewOut,
    RoutineOut,
    TaskOut,
    TaskPriority,
    TaskScope,
} from "@/types/task"
import TaskCard from "@/components/tasks/TaskCard"
import AddTaskDialog from "@/components/tasks/AddTaskDialog"
import EditTaskDialog from "@/components/tasks/EditTaskDialog"
import { useApi } from "@/hooks/useApi"
import { toast } from "sonner"
import {
    AlertCircle,
    CalendarCheck2,
    ChevronDown,
    ChevronUp,
    Flame,
    Pause,
    Play,
    Plus,
    RefreshCcw,
    SlidersHorizontal,
    Sparkles,
    Trash2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
    addDays,
    formatDisplayHeadingDate,
    formatLocalDate,
    formatRelativeDate,
} from "@/lib/dates"

type PlannerTab = "DAILY" | "WEEKLY" | "MONTHLY" | "ROUTINES" | "HISTORY"

const VALID_TABS: PlannerTab[] = ["DAILY", "WEEKLY", "MONTHLY", "ROUTINES", "HISTORY"]

const SCOPE_LABELS: Record<TaskScope, string> = {
    DAILY: "today",
    WEEKLY: "this week",
    MONTHLY: "this month",
}

function EmptyState({
    title,
    subtitle,
    action,
}: {
    title: string
    subtitle: string
    action?: React.ReactNode
}) {
    return (
        <div className="flex flex-col items-center justify-center py-14 gap-3 text-center px-4 rounded-2xl border border-dashed border-slate-200 bg-white">
            <div className="p-3 rounded-full bg-indigo-50 text-indigo-500">
                <CalendarCheck2 className="w-7 h-7" />
            </div>
            <h2 className="text-base font-semibold text-slate-800">{title}</h2>
            <p className="text-sm text-slate-500 max-w-xs">{subtitle}</p>
            {action}
        </div>
    )
}

function LoadingSkeleton() {
    return (
        <div className="space-y-3 animate-pulse">
            {[1, 2, 3].map((i) => (
                <div key={i} className="h-[72px] rounded-xl bg-slate-200/70" />
            ))}
        </div>
    )
}

function PlannerContent() {
    const { api: getAuthenticatedApi } = useApi()
    const router = useRouter()
    const searchParams = useSearchParams()

    const rawTab = (searchParams.get("tab") || "DAILY").toUpperCase() as PlannerTab
    const initialTab: PlannerTab = VALID_TABS.includes(rawTab) ? rawTab : "DAILY"

    const [activeTab, setActiveTab] = useState<PlannerTab>(initialTab)
    const [overview, setOverview] = useState<PlannerOverviewOut | null>(null)
    const [history, setHistory] = useState<TaskOut[]>([])
    const [routines, setRoutines] = useState<RoutineOut[]>([])
    const [loading, setLoading] = useState(true)
    const [historyLoading, setHistoryLoading] = useState(false)
    const [routinesLoading, setRoutinesLoading] = useState(false)
    const [error, setError] = useState(false)

    // Quick add bar state
    const [quickTitle, setQuickTitle] = useState("")
    const [quickWhen, setQuickWhen] = useState<"today" | "tomorrow" | "week" | "month">("today")
    const [quickPriority, setQuickPriority] = useState<TaskPriority>(TaskPriority.MEDIUM)
    const [quickSubmitting, setQuickSubmitting] = useState(false)
    const [detailsOpen, setDetailsOpen] = useState(false)

    // Overdue triage collapse
    const [triageOpen, setTriageOpen] = useState(true)

    // Edit dialog
    const [editingTask, setEditingTask] = useState<TaskOut | null>(null)

    const setTabAndUrl = (tab: PlannerTab) => {
        setActiveTab(tab)
        const params = new URLSearchParams(searchParams.toString())
        params.set("tab", tab)
        router.replace(`/planner?${params.toString()}`, { scroll: false })
    }

    const fetchOverview = useCallback(async () => {
        setError(false)
        try {
            const api = await getAuthenticatedApi()
            const res = await api.get<PlannerOverviewOut>("/tasks/overview")
            setOverview(res.data)
        } catch {
            setError(true)
            toast.error("Failed to load planner")
        } finally {
            setLoading(false)
        }
    }, [getAuthenticatedApi])

    const fetchHistory = useCallback(async () => {
        setHistoryLoading(true)
        try {
            const api = await getAuthenticatedApi()
            const res = await api.get<TaskOut[]>("/tasks", {
                params: { is_history: true },
            })
            setHistory(res.data)
        } catch {
            toast.error("Failed to load history")
        } finally {
            setHistoryLoading(false)
        }
    }, [getAuthenticatedApi])

    const fetchRoutines = useCallback(async () => {
        setRoutinesLoading(true)
        try {
            const api = await getAuthenticatedApi()
            const res = await api.get<RoutineOut[]>("/tasks/routines")
            setRoutines(res.data)
        } catch {
            toast.error("Failed to load routines")
        } finally {
            setRoutinesLoading(false)
        }
    }, [getAuthenticatedApi])

    useEffect(() => {
        fetchOverview()
    }, [fetchOverview])

    useEffect(() => {
        if (activeTab === "HISTORY") fetchHistory()
        if (activeTab === "ROUTINES") fetchRoutines()
    }, [activeTab, fetchHistory, fetchRoutines])

    // Sync quick-add target with current tab when switching between Daily/Week/Month
    useEffect(() => {
        if (activeTab === "DAILY") setQuickWhen("today")
        else if (activeTab === "WEEKLY") setQuickWhen("week")
        else if (activeTab === "MONTHLY") setQuickWhen("month")
    }, [activeTab])

    const handleQuickAdd = async () => {
        const clean = quickTitle.trim()
        if (!clean) return
        setQuickSubmitting(true)

        const now = new Date()
        let scope = TaskScope.DAILY
        let startDate = formatLocalDate(now)

        if (quickWhen === "tomorrow") {
            scope = TaskScope.DAILY
            startDate = formatLocalDate(addDays(now, 1))
        } else if (quickWhen === "week") {
            scope = TaskScope.WEEKLY
            startDate = formatLocalDate(now)
        } else if (quickWhen === "month") {
            scope = TaskScope.MONTHLY
            startDate = formatLocalDate(now)
        }

        try {
            const api = await getAuthenticatedApi()
            await api.post("/tasks", {
                title: clean,
                scope,
                priority: quickPriority,
                start_date: startDate,
                due_date: null,
                is_recurring: false,
            })
            setQuickTitle("")
            toast.success("Task added", {
                description:
                    quickWhen === "tomorrow"
                        ? "Scheduled for tomorrow"
                        : quickWhen === "week"
                        ? "Added to This Week"
                        : quickWhen === "month"
                        ? "Added to This Month"
                        : "Added to Today",
            })
            await fetchOverview()
        } catch (err: any) {
            const msg = err?.response?.data?.detail
            toast.error(typeof msg === "string" ? msg : "Could not add task")
        } finally {
            setQuickSubmitting(false)
        }
    }

    const handleToggle = async (task: TaskOut) => {
        const nextState = !task.is_done
        try {
            const api = await getAuthenticatedApi()
            await api.patch(`/tasks/${task.id}/toggle`, { is_done: nextState })
            if (nextState) {
                toast.success("Completed!", {
                    action: {
                        label: "Undo",
                        onClick: async () => {
                            try {
                                const api2 = await getAuthenticatedApi()
                                await api2.patch(`/tasks/${task.id}/toggle`, { is_done: false })
                                await fetchOverview()
                                if (activeTab === "HISTORY") await fetchHistory()
                            } catch {
                                toast.error("Could not undo")
                            }
                        },
                    },
                })
            }
            await fetchOverview()
            if (activeTab === "HISTORY") await fetchHistory()
            if (activeTab === "ROUTINES") await fetchRoutines()
        } catch {
            toast.error("Error updating task")
        }
    }

    const handleDelete = async (id: string) => {
        const snapshot =
            overview &&
            [...overview.today, ...overview.week, ...overview.month, ...overview.overdue].find(
                (t) => t.id === id
            )
        try {
            const api = await getAuthenticatedApi()
            await api.delete(`/tasks/${id}`)
            await fetchOverview()
            if (activeTab === "HISTORY") await fetchHistory()
            if (activeTab === "ROUTINES") await fetchRoutines()

            if (snapshot && !snapshot.is_recurring) {
                toast.success("Task deleted", {
                    action: {
                        label: "Undo",
                        onClick: async () => {
                            try {
                                const api2 = await getAuthenticatedApi()
                                await api2.post("/tasks", {
                                    title: snapshot.title,
                                    notes: snapshot.notes,
                                    scope: snapshot.scope,
                                    priority: snapshot.priority,
                                    start_date: snapshot.start_date,
                                    due_date: snapshot.due_date,
                                    is_recurring: false,
                                })
                                await fetchOverview()
                            } catch {
                                toast.error("Could not restore task")
                            }
                        },
                    },
                })
            } else {
                toast.success("Deleted")
            }
        } catch {
            toast.error("Delete failed")
        }
    }

    const handleTriage = async (task: TaskOut, action: "today" | "week" | "done" | "drop") => {
        try {
            const api = await getAuthenticatedApi()
            const todayStr = overview?.user_today || formatLocalDate(new Date())
            if (action === "drop") {
                await api.delete(`/tasks/${task.id}`)
                toast.success("Task dropped")
            } else if (action === "done") {
                await api.patch(`/tasks/${task.id}/toggle`, { is_done: true })
                toast.success("Marked done")
            } else if (action === "today") {
                await api.patch(`/tasks/${task.id}`, {
                    scope: TaskScope.DAILY,
                    start_date: todayStr,
                    due_date: null,
                })
                toast.success("Moved to Today")
            } else if (action === "week") {
                await api.patch(`/tasks/${task.id}`, {
                    scope: TaskScope.WEEKLY,
                    start_date: todayStr,
                    due_date: formatLocalDate(addDays(new Date(), 6)),
                })
                toast.success("Snoozed to This Week")
            }
            await fetchOverview()
        } catch {
            toast.error("Could not update task")
        }
    }

    const handleToggleRoutineActive = async (routine: RoutineOut) => {
        try {
            const api = await getAuthenticatedApi()
            await api.patch(`/tasks/${routine.id}`, { is_active: !routine.is_active })
            toast.success(routine.is_active ? "Routine paused" : "Routine resumed")
            await fetchRoutines()
            await fetchOverview()
        } catch {
            toast.error("Could not update routine")
        }
    }

    const activeDialogScope: TaskScope =
        activeTab === "WEEKLY"
            ? TaskScope.WEEKLY
            : activeTab === "MONTHLY"
            ? TaskScope.MONTHLY
            : TaskScope.DAILY

    const todayItems = overview?.today || []
    const todayDone = todayItems.filter((t) => t.is_done).length
    const todayTotal = todayItems.length
    const progressPct = todayTotal > 0 ? Math.round((todayDone / todayTotal) * 100) : 0
    const overdueItems = overview?.overdue || []

    const renderScopeList = (scope: TaskScope, items: TaskOut[]) => {
        if (loading) return <LoadingSkeleton />
        if (error) {
            return (
                <div className="flex flex-col items-center justify-center py-12 gap-3 text-center px-4 border-2 border-dashed border-red-200 rounded-2xl bg-red-50/30">
                    <AlertCircle className="w-6 h-6 text-red-600" />
                    <p className="text-sm text-slate-600">Could not reach the server.</p>
                    <Button variant="outline" size="sm" onClick={fetchOverview} className="gap-1.5">
                        <RefreshCcw className="w-4 h-4" /> Retry
                    </Button>
                </div>
            )
        }

        const undone = items.filter((t) => !t.is_done)
        const done = items.filter((t) => t.is_done)

        if (items.length === 0) {
            return (
                <EmptyState
                    title={`No tasks for ${SCOPE_LABELS[scope]}`}
                    subtitle="Type above and hit Enter to add one in 2 seconds."
                />
            )
        }

        return (
            <div className="space-y-3">
                {undone.length === 0 && (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-center space-y-1">
                        <p className="text-sm font-semibold text-emerald-800 flex items-center justify-center gap-1.5">
                            <Sparkles className="w-4 h-4" /> All clear for {SCOPE_LABELS[scope]}!
                        </p>
                        <p className="text-xs text-emerald-700">
                            {done.length} task{done.length !== 1 ? "s" : ""} completed.
                        </p>
                    </div>
                )}

                {undone.map((task) => (
                    <TaskCard
                        key={task.id}
                        task={task}
                        todayYmd={overview?.user_today}
                        onToggle={handleToggle}
                        onDelete={handleDelete}
                        onEdit={setEditingTask}
                    />
                ))}

                {done.length > 0 && (
                    <div className="space-y-2.5 pt-2">
                        <div className="flex items-center gap-2">
                            <hr className="flex-1 border-slate-200" />
                            <span className="text-xs font-medium text-slate-400">
                                {done.length} completed
                            </span>
                            <hr className="flex-1 border-slate-200" />
                        </div>
                        {done.map((task) => (
                            <TaskCard
                                key={task.id}
                                task={task}
                                todayYmd={overview?.user_today}
                                onToggle={handleToggle}
                                onDelete={handleDelete}
                                onEdit={setEditingTask}
                            />
                        ))}
                    </div>
                )}
            </div>
        )
    }

    const renderRoutines = () => {
        if (routinesLoading) return <LoadingSkeleton />
        if (routines.length === 0) {
            return (
                <EmptyState
                    title="No recurring routines yet"
                    subtitle="Create a daily, weekly, or monthly task and check 'Repeat automatically' to track streaks over time."
                    action={
                        <Button size="sm" onClick={() => setDetailsOpen(true)} className="gap-1.5 mt-1">
                            <Plus className="w-4 h-4" /> Create Routine
                        </Button>
                    }
                />
            )
        }

        return (
            <div className="space-y-3">
                {routines.map((r) => (
                    <div
                        key={r.id}
                        className={`rounded-xl border bg-white p-4 shadow-sm space-y-3 transition-opacity ${
                            r.is_active ? "border-slate-200" : "opacity-60 border-dashed border-slate-300"
                        }`}
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                                <div className="flex items-center flex-wrap gap-2">
                                    <h3 className="font-semibold text-sm sm:text-base text-slate-900">
                                        {r.title}
                                    </h3>
                                    <Badge variant="secondary" className="text-[10px] capitalize">
                                        {r.scope.toLowerCase()}
                                    </Badge>
                                    {!r.is_active && (
                                        <Badge variant="outline" className="text-[10px] text-slate-500">
                                            Paused
                                        </Badge>
                                    )}
                                </div>
                                <div className="flex items-center gap-3 text-xs text-slate-500">
                                    <span className="inline-flex items-center gap-1 font-medium text-amber-600">
                                        <Flame className="w-3.5 h-3.5" />
                                        {r.current_streak} {r.scope === TaskScope.DAILY ? "day streak" : "done"}
                                    </span>
                                    <span>{r.total_completed} total completed</span>
                                </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 gap-1 text-xs"
                                    onClick={() => handleToggleRoutineActive(r)}
                                >
                                    {r.is_active ? (
                                        <>
                                            <Pause className="w-3.5 h-3.5" /> Pause
                                        </>
                                    ) : (
                                        <>
                                            <Play className="w-3.5 h-3.5" /> Resume
                                        </>
                                    )}
                                </Button>
                                <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-8 w-8 text-slate-500 hover:text-blue-600"
                                    onClick={() => setEditingTask(r)}
                                    aria-label={`Edit routine "${r.title}"`}
                                >
                                    <SlidersHorizontal className="w-4 h-4" />
                                </Button>
                                <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-8 w-8 text-slate-400 hover:text-red-600"
                                    onClick={() => handleDelete(r.id)}
                                    aria-label={`Delete routine "${r.title}"`}
                                >
                                    <Trash2 className="w-4 h-4" />
                                </Button>
                            </div>
                        </div>

                        {/* 14-day progress strip */}
                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] text-slate-400">
                                <span>Last 14 days</span>
                                <span>Today →</span>
                            </div>
                            <div className="grid grid-cols-14 gap-1">
                                {r.recent_days.map((day) => {
                                    const dotColor =
                                        day.status === "done"
                                            ? "bg-emerald-500"
                                            : day.status === "missed"
                                            ? "bg-red-200"
                                            : day.status === "pending"
                                            ? "bg-amber-300"
                                            : "bg-slate-100"
                                    return (
                                        <div
                                            key={day.date}
                                            title={`${day.date}: ${day.status}`}
                                            className={`h-3 rounded-sm ${dotColor}`}
                                        />
                                    )
                                })}
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        )
    }

    const renderHistory = () => {
        if (historyLoading) return <LoadingSkeleton />
        if (history.length === 0) {
            return (
                <EmptyState
                    title="No completed tasks yet"
                    subtitle="Check off tasks in Today, Week, or Month to build your progress log."
                />
            )
        }
        return (
            <div className="space-y-3">
                {history.map((task) => (
                    <TaskCard
                        key={task.id}
                        task={task}
                        todayYmd={overview?.user_today}
                        showScope
                        onToggle={handleToggle}
                        onDelete={handleDelete}
                        onEdit={setEditingTask}
                    />
                ))}
            </div>
        )
    }

    return (
        <div className="max-w-3xl mx-auto px-4 py-5 sm:py-7 space-y-5">
            {/* Header with Date + Progress */}
            <div className="flex items-end justify-between gap-4">
                <div>
                    <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                        {formatDisplayHeadingDate(overview?.user_today)}
                    </p>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                        Planner
                    </h1>
                </div>

                {todayTotal > 0 && (
                    <div className="text-right space-y-1 min-w-[120px]">
                        <p className="text-xs font-medium text-slate-600">
                            {todayDone} of {todayTotal} done today
                        </p>
                        <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                            <div
                                className="h-full bg-emerald-500 transition-all duration-300"
                                style={{ width: `${progressPct}%` }}
                            />
                        </div>
                    </div>
                )}
            </div>

            {/* 2-second Quick Add Bar */}
            <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm space-y-2.5">
                <div className="flex gap-2">
                    <Input
                        placeholder="Quick add a task… (press Enter)"
                        value={quickTitle}
                        onChange={(e) => setQuickTitle(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter") {
                                e.preventDefault()
                                handleQuickAdd()
                            }
                        }}
                        className="border-0 shadow-none focus-visible:ring-0 px-2 text-sm sm:text-base"
                    />
                    <Button
                        size="sm"
                        onClick={handleQuickAdd}
                        disabled={quickSubmitting || !quickTitle.trim()}
                        className="shrink-0 gap-1"
                    >
                        <Plus className="w-4 h-4" />
                        <span className="hidden sm:inline">Add</span>
                    </Button>
                </div>

                <div className="flex items-center justify-between flex-wrap gap-2 px-1">
                    <div className="flex items-center flex-wrap gap-1.5">
                        {(
                            [
                                { id: "today", label: "Today" },
                                { id: "tomorrow", label: "Tomorrow" },
                                { id: "week", label: "This Week" },
                                { id: "month", label: "This Month" },
                            ] as const
                        ).map((chip) => (
                            <button
                                key={chip.id}
                                type="button"
                                onClick={() => setQuickWhen(chip.id)}
                                className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                                    quickWhen === chip.id
                                        ? "bg-slate-900 text-white"
                                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                }`}
                            >
                                {chip.label}
                            </button>
                        ))}
                        <button
                            type="button"
                            onClick={() =>
                                setQuickPriority((p) =>
                                    p === TaskPriority.MEDIUM
                                        ? TaskPriority.HIGH
                                        : p === TaskPriority.HIGH
                                        ? TaskPriority.LOW
                                        : TaskPriority.MEDIUM
                                )
                            }
                            className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                                quickPriority === TaskPriority.HIGH
                                    ? "bg-red-50 text-red-700 border-red-200"
                                    : quickPriority === TaskPriority.LOW
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : "bg-amber-50 text-amber-700 border-amber-200"
                            }`}
                            title="Cycle priority"
                        >
                            {quickPriority}
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={() => setDetailsOpen(true)}
                        className="text-xs font-medium text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1"
                    >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        Dates / Repeat
                    </button>
                </div>
            </div>

            {/* Tabs */}
            <Tabs value={activeTab} onValueChange={(v) => setTabAndUrl(v as PlannerTab)}>
                <div className="overflow-x-auto pb-1 scrollbar-hide">
                    <TabsList className="w-max sm:w-full justify-start">
                        <TabsTrigger value="DAILY">
                            Today
                            {todayItems.filter((t) => !t.is_done).length > 0 && (
                                <span className="ml-1.5 text-[11px] opacity-75">
                                    {todayItems.filter((t) => !t.is_done).length}
                                </span>
                            )}
                        </TabsTrigger>
                        <TabsTrigger value="WEEKLY">
                            Week
                            {(overview?.week.filter((t) => !t.is_done).length || 0) > 0 && (
                                <span className="ml-1.5 text-[11px] opacity-75">
                                    {overview?.week.filter((t) => !t.is_done).length}
                                </span>
                            )}
                        </TabsTrigger>
                        <TabsTrigger value="MONTHLY">
                            Month
                            {(overview?.month.filter((t) => !t.is_done).length || 0) > 0 && (
                                <span className="ml-1.5 text-[11px] opacity-75">
                                    {overview?.month.filter((t) => !t.is_done).length}
                                </span>
                            )}
                        </TabsTrigger>
                        <TabsTrigger value="ROUTINES">
                            Routines
                            {(overview?.routines_count || 0) > 0 && (
                                <span className="ml-1.5 text-[11px] opacity-75">
                                    {overview?.routines_count}
                                </span>
                            )}
                        </TabsTrigger>
                        <TabsTrigger value="HISTORY">History</TabsTrigger>
                    </TabsList>
                </div>

                {/* Today tab includes calm Overdue Triage strip */}
                <TabsContent value="DAILY" className="space-y-4 mt-3">
                    {overdueItems.length > 0 && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/60 overflow-hidden">
                            <button
                                type="button"
                                onClick={() => setTriageOpen((v) => !v)}
                                className="w-full px-4 py-2.5 flex items-center justify-between text-left"
                            >
                                <span className="text-xs font-semibold text-amber-900 uppercase tracking-wide">
                                    Needs triage · {overdueItems.length} overdue
                                </span>
                                {triageOpen ? (
                                    <ChevronUp className="w-4 h-4 text-amber-700" />
                                ) : (
                                    <ChevronDown className="w-4 h-4 text-amber-700" />
                                )}
                            </button>
                            {triageOpen && (
                                <div className="px-3 pb-3 space-y-2">
                                    {overdueItems.map((t) => (
                                        <div
                                            key={t.id}
                                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg bg-white border border-amber-100 p-2.5"
                                        >
                                            <div className="min-w-0">
                                                <p className="text-sm font-medium text-slate-800 truncate">
                                                    {t.title}
                                                </p>
                                                <p className="text-xs text-amber-700">
                                                    {t.due_date
                                                        ? `Due ${formatRelativeDate(t.due_date, overview?.user_today)}`
                                                        : `From ${formatRelativeDate(t.start_date, overview?.user_today)}`}
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0 flex-wrap">
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    className="h-7 text-xs px-2"
                                                    onClick={() => handleTriage(t, "today")}
                                                >
                                                    Today
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    className="h-7 text-xs px-2"
                                                    onClick={() => handleTriage(t, "week")}
                                                >
                                                    Week
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    className="h-7 text-xs px-2 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                                                    onClick={() => handleTriage(t, "done")}
                                                >
                                                    Done
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="ghost"
                                                    className="h-7 text-xs px-2 text-red-600 hover:bg-red-50"
                                                    onClick={() => handleTriage(t, "drop")}
                                                >
                                                    Drop
                                                </Button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {renderScopeList(TaskScope.DAILY, overview?.today || [])}
                </TabsContent>

                <TabsContent value="WEEKLY" className="mt-3">
                    {renderScopeList(TaskScope.WEEKLY, overview?.week || [])}
                </TabsContent>

                <TabsContent value="MONTHLY" className="mt-3">
                    {renderScopeList(TaskScope.MONTHLY, overview?.month || [])}
                </TabsContent>

                <TabsContent value="ROUTINES" className="mt-3">
                    {renderRoutines()}
                </TabsContent>

                <TabsContent value="HISTORY" className="mt-3">
                    {renderHistory()}
                </TabsContent>
            </Tabs>

            {/* Full Add Task Dialog (controlled) */}
            <AddTaskDialog
                scope={activeDialogScope}
                open={detailsOpen}
                onOpenChange={setDetailsOpen}
                initialTitle={quickTitle}
                hideTrigger
                onCreated={() => {
                    setQuickTitle("")
                    fetchOverview()
                    if (activeTab === "ROUTINES") fetchRoutines()
                }}
            />

            {/* Edit Task / Routine Dialog */}
            <EditTaskDialog
                task={editingTask}
                onClose={() => setEditingTask(null)}
                onUpdated={() => {
                    fetchOverview()
                    if (activeTab === "HISTORY") fetchHistory()
                    if (activeTab === "ROUTINES") fetchRoutines()
                }}
            />
        </div>
    )
}

export default function PlannerPage() {
    return (
        <Suspense fallback={<div className="max-w-3xl mx-auto px-4 py-8"><LoadingSkeleton /></div>}>
            <PlannerContent />
        </Suspense>
    )
}
