export enum TaskScope {
    DAILY = "DAILY",
    WEEKLY = "WEEKLY",
    MONTHLY = "MONTHLY",
}

export enum TaskPriority {
    LOW = "LOW",
    MEDIUM = "MEDIUM",
    HIGH = "HIGH",
}

export interface TaskCreate {
    title: string
    notes?: string | null
    priority?: TaskPriority
    start_date?: string | null
    due_date?: string | null
    scope: TaskScope
    is_recurring?: boolean
    is_active?: boolean
}

export interface TaskUpdate {
    title?: string
    notes?: string | null
    scope?: TaskScope
    priority?: TaskPriority
    start_date?: string | null
    due_date?: string | null
    is_recurring?: boolean
    is_active?: boolean
}

export interface TaskOut {
    id: string
    user_id: string
    title: string
    notes: string | null
    scope: TaskScope
    priority: TaskPriority
    start_date: string | null
    due_date: string | null
    is_done: boolean
    is_recurring: boolean
    is_active: boolean
    parent_id: string | null
    last_completed_at: string | null
    last_spawned_at: string | null
    created_at: string
    updated_at: string
}

export interface RoutineDayStatus {
    date: string
    status: "done" | "missed" | "pending" | "none"
}

export interface RoutineOut extends TaskOut {
    total_completed: number
    current_streak: number
    recent_days: RoutineDayStatus[]
}

export interface PlannerOverviewOut {
    user_today: string
    today: TaskOut[]
    week: TaskOut[]
    month: TaskOut[]
    overdue: TaskOut[]
    history_count: number
    routines_count: number
}

export interface WidgetTokenOut {
    token: string | null
    feed_url: string | null
}
