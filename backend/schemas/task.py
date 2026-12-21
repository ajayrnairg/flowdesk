from pydantic import BaseModel, ConfigDict, Field
from uuid import UUID
from datetime import date, datetime
from models.task import TaskScope, TaskPriority

# Base properties shared across schemas
class TaskBase(BaseModel):
    title: str = Field(..., max_length=255)
    notes: str | None = None
    priority: TaskPriority = TaskPriority.MEDIUM
    start_date: date | None = None
    due_date: date | None = None
    is_recurring: bool = False
    is_active: bool = True
    model_config = ConfigDict(use_enum_values=True)

# Used for POST /tasks
class TaskCreate(TaskBase):
    scope: TaskScope

# Used for PATCH /tasks/{task_id} - all fields optional
class TaskUpdate(BaseModel):
    title: str | None = Field(None, max_length=255)
    notes: str | None = None
    scope: TaskScope | None = None
    priority: TaskPriority | None = None
    start_date: date | None = None
    due_date: date | None = None
    is_recurring: bool | None = None
    is_active: bool | None = None
    model_config = ConfigDict(use_enum_values=True)

# Used for PATCH /tasks/{task_id}/toggle
class TaskToggle(BaseModel):
    is_done: bool

# Used for returning Task data (GET, POST responses)
class TaskOut(TaskBase):
    id: UUID
    user_id: UUID
    scope: TaskScope
    is_done: bool
    last_completed_at: date | None = None
    parent_id: UUID | None = None
    last_spawned_at: date | None = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)

class RoutineDayStatus(BaseModel):
    date: date
    status: str  # "done" | "missed" | "pending" | "none"

class RoutineOut(TaskOut):
    total_completed: int = 0
    current_streak: int = 0
    recent_days: list[RoutineDayStatus] = []

class PlannerOverviewOut(BaseModel):
    user_today: date
    today: list[TaskOut]
    week: list[TaskOut]
    month: list[TaskOut]
    overdue: list[TaskOut]
    history_count: int
    routines_count: int

class WidgetTaskItem(BaseModel):
    id: str
    title: str
    notes: str | None = None
    priority: str
    scope: str
    is_done: bool
    start_date: str | None = None
    due_date: str | None = None
    is_overdue: bool = False

class WidgetCounts(BaseModel):
    daily: int = 0
    weekly: int = 0
    monthly: int = 0
    overdue: int = 0

class WidgetFeedOut(BaseModel):
    date: str
    scope: str = "DAILY"
    done_count: int
    total_count: int
    overdue_count: int
    counts: WidgetCounts = WidgetCounts()
    tasks: list[WidgetTaskItem]
    updated_at: str

class WidgetTaskCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=255)
    notes: str | None = None
    scope: TaskScope = TaskScope.DAILY
    priority: TaskPriority = TaskPriority.MEDIUM
    start_date: date | None = None
    due_date: date | None = None
    model_config = ConfigDict(use_enum_values=True)

class WidgetTaskUpdate(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=255)
    notes: str | None = None
    scope: TaskScope | None = None
    priority: TaskPriority | None = None
    start_date: date | None = None
    due_date: date | None = None
    model_config = ConfigDict(use_enum_values=True)

class WidgetTokenOut(BaseModel):
    token: str | None = None
    feed_url: str | None = None
