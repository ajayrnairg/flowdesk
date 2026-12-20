import logging
import secrets
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import case, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from core.clerk_auth import get_current_user
from core.database import get_db
from models.task import Task, TaskPriority, TaskScope
from models.user import User
from schemas.task import (
    PlannerOverviewOut,
    RoutineDayStatus,
    RoutineOut,
    TaskCreate,
    TaskOut,
    TaskToggle,
    TaskUpdate,
    WidgetFeedOut,
    WidgetTaskItem,
    WidgetTokenOut,
)

logger = logging.getLogger("flowdesk.tasks")

router = APIRouter(prefix="/tasks", tags=["tasks"])


def _get_user_today(user: User) -> date:
    """Returns today's local date in the user's configured timezone (fallback Asia/Kolkata)."""
    tz_name = user.timezone or "Asia/Kolkata"
    try:
        tz = ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, Exception):
        tz = ZoneInfo("Asia/Kolkata")
    return datetime.now(tz).date()


def _priority_sort_expr():
    """Fixes alphabetical sorting on string enums: HIGH(0) -> MEDIUM(1) -> LOW(2)."""
    return case(
        (Task.priority == TaskPriority.HIGH, 0),
        (Task.priority == TaskPriority.MEDIUM, 1),
        (Task.priority == TaskPriority.LOW, 2),
        else_=3,
    )


def _period_start_for_scope(scope: TaskScope | str, today: date) -> date:
    """Returns the canonical period start date for recurring task spawning."""
    scope_val = scope.value if hasattr(scope, "value") else str(scope)
    if scope_val == TaskScope.WEEKLY.value:
        return today - timedelta(days=today.weekday())
    if scope_val == TaskScope.MONTHLY.value:
        return today.replace(day=1)
    return today


def _is_task_overdue(task: Task, today: date) -> bool:
    if task.is_done:
        return False
    if task.due_date and task.due_date < today:
        return True
    # Daily tasks scheduled before today that weren't done also need triage
    if task.scope == TaskScope.DAILY and task.start_date and task.start_date < today:
        return True
    return False


async def _spawn_recurring_instances(
    user: User, db: AsyncSession, scope: TaskScope | None = None
) -> date:
    """
    Cadence-aware, duplicate-proof recurring task spawner.
    Creates at most ONE task instance per period (day for DAILY, ISO week for WEEKLY,
    calendar month for MONTHLY) for each active recurring master template.
    """
    today = _get_user_today(user)

    master_stmt = select(Task).where(
        Task.user_id == user.id,
        Task.is_recurring == True,
        Task.is_active == True,
    )
    if scope:
        master_stmt = master_stmt.where(Task.scope == scope)

    masters = (await db.execute(master_stmt)).scalars().all()
    if not masters:
        return today

    master_ids = [m.id for m in masters]
    # Fetch existing child rows for the earliest possible period (start of month) in 1 query
    earliest = min(
        today.replace(day=1),
        today - timedelta(days=today.weekday()),
    )
    existing_stmt = select(Task.parent_id, Task.start_date, Task.due_date).where(
        Task.user_id == user.id,
        Task.parent_id.in_(master_ids),
        or_(Task.start_date >= earliest, Task.due_date >= earliest),
    )
    existing_rows = (await db.execute(existing_stmt)).all()
    existing_pairs: set[tuple[UUID, date]] = set()
    for pid, sdate, ddate in existing_rows:
        if pid and sdate:
            existing_pairs.add((pid, sdate))
        if pid and ddate:
            existing_pairs.add((pid, ddate))

    spawned_any = False
    for master in masters:
        period_start = _period_start_for_scope(master.scope, today)

        # Already spawned for this period?
        if master.last_spawned_at and master.last_spawned_at >= period_start:
            continue
        if (master.id, period_start) in existing_pairs:
            master.last_spawned_at = period_start
            spawned_any = True
            continue

        # Compute optional deadline offset from master template
        due_dt: date | None = None
        if master.start_date and master.due_date and master.due_date >= master.start_date:
            offset_days = (master.due_date - master.start_date).days
            due_dt = period_start + timedelta(days=offset_days)
        elif master.scope == TaskScope.DAILY:
            due_dt = None  # Daily habits track via start_date; no loud red deadline noise

        new_instance = Task(
            user_id=user.id,
            title=master.title,
            notes=master.notes,
            scope=master.scope,
            priority=master.priority,
            start_date=period_start,
            due_date=due_dt,
            parent_id=master.id,
            is_recurring=False,
            is_active=True,
        )
        db.add(new_instance)
        master.last_spawned_at = period_start
        existing_pairs.add((master.id, period_start))
        spawned_any = True

    if spawned_any:
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            logger.info(f"Concurrent recurring spawn skipped safely for user {user.id}")

    return today


async def get_task_or_fail(task_id: UUID, current_user: User, db: AsyncSession) -> Task:
    stmt = select(Task).where(Task.id == task_id)
    task = (await db.execute(stmt)).scalar_one_or_none()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    if task.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this task",
        )
    return task


@router.get("/overview", response_model=PlannerOverviewOut)
async def get_planner_overview(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Single-call endpoint powering the redesigned Planner dashboard.
    Spawns due recurring instances safely, buckets active tasks, surfaces overdue
    items for triage inside Today, and returns History + Routines counts.
    """
    today = await _spawn_recurring_instances(current_user, db)

    stmt = (
        select(Task)
        .where(Task.user_id == current_user.id, Task.is_recurring == False)
        .order_by(
            Task.is_done.asc(),
            _priority_sort_expr().asc(),
            Task.due_date.asc().nulls_last(),
            Task.start_date.asc().nulls_last(),
            Task.created_at.desc(),
        )
    )
    all_instances = (await db.execute(stmt)).scalars().all()

    today_list: list[Task] = []
    week_list: list[Task] = []
    month_list: list[Task] = []
    overdue_list: list[Task] = []
    history_count = 0

    for t in all_instances:
        if t.is_done:
            history_count += 1
            # Show tasks completed today inside Today's completed section
            if t.last_completed_at == today or (t.scope == TaskScope.DAILY and t.start_date == today):
                today_list.append(t)
            elif t.scope == TaskScope.WEEKLY and t.start_date and t.start_date >= today - timedelta(days=today.weekday()):
                week_list.append(t)
            elif t.scope == TaskScope.MONTHLY and t.start_date and t.start_date >= today.replace(day=1):
                month_list.append(t)
            continue

        if _is_task_overdue(t, today):
            overdue_list.append(t)

        if t.scope == TaskScope.DAILY:
            # Show today's (or undated) daily tasks inside Today; older undone daily tasks live in Overdue triage
            if t.start_date is None or t.start_date >= today:
                today_list.append(t)
        elif t.scope == TaskScope.WEEKLY:
            week_list.append(t)
        elif t.scope == TaskScope.MONTHLY:
            month_list.append(t)

    routines_count = (
        await db.execute(
            select(func.count(Task.id)).where(
                Task.user_id == current_user.id,
                Task.is_recurring == True,
            )
        )
    ).scalar() or 0

    return PlannerOverviewOut(
        user_today=today,
        today=today_list,
        week=week_list,
        month=month_list,
        overdue=overdue_list,
        history_count=history_count,
        routines_count=routines_count,
    )


@router.get("/routines", response_model=list[RoutineOut])
async def list_routines(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Returns all recurring task templates (active & paused) along with
    completion counts, current streak, and 14-day progress history.
    """
    today = _get_user_today(current_user)
    masters_stmt = (
        select(Task)
        .where(Task.user_id == current_user.id, Task.is_recurring == True)
        .order_by(Task.is_active.desc(), _priority_sort_expr().asc(), Task.created_at.desc())
    )
    masters = (await db.execute(masters_stmt)).scalars().all()
    if not masters:
        return []

    master_ids = [m.id for m in masters]
    children_stmt = select(Task).where(
        Task.user_id == current_user.id,
        Task.parent_id.in_(master_ids),
    )
    children = (await db.execute(children_stmt)).scalars().all()

    by_master: dict[UUID, list[Task]] = defaultdict(list)
    for child in children:
        if child.parent_id:
            by_master[child.parent_id].append(child)

    results: list[RoutineOut] = []
    for master in masters:
        kids = by_master.get(master.id, [])
        total_completed = sum(1 for k in kids if k.is_done)

        status_by_day: dict[date, str] = {}
        for k in kids:
            day = k.start_date or k.due_date or k.created_at.date()
            if k.is_done:
                status_by_day[day] = "done"
            elif day not in status_by_day:
                status_by_day[day] = "pending" if day == today else "missed"

        recent_days: list[RoutineDayStatus] = []
        for offset in range(13, -1, -1):
            d = today - timedelta(days=offset)
            st = status_by_day.get(d, "none")
            recent_days.append(RoutineDayStatus(date=d, status=st))

        # Compute streak (consecutive completed days ending today or yesterday for DAILY)
        streak = 0
        if master.scope == TaskScope.DAILY:
            check_day = today
            if status_by_day.get(today) != "done":
                check_day = today - timedelta(days=1)
            while status_by_day.get(check_day) == "done":
                streak += 1
                check_day -= timedelta(days=1)
        else:
            # For weekly/monthly, count total completed instances as streak proxy if recent
            done_dates = sorted([k.start_date or k.due_date for k in kids if k.is_done and (k.start_date or k.due_date)], reverse=True)
            streak = len(done_dates)

        out = RoutineOut.model_validate(master)
        out.total_completed = total_completed
        out.current_streak = streak
        out.recent_days = recent_days
        results.append(out)

    return results


@router.get("/widget-token", response_model=WidgetTokenOut)
async def get_widget_token(
    request: Request,
    current_user: User = Depends(get_current_user),
):
    if not current_user.widget_token:
        return WidgetTokenOut(token=None, feed_url=None)
    base_url = str(request.base_url).rstrip("/")
    return WidgetTokenOut(
        token=current_user.widget_token,
        feed_url=f"{base_url}/tasks/widget-feed?token={current_user.widget_token}",
    )


@router.post("/widget-token/rotate", response_model=WidgetTokenOut)
async def rotate_widget_token(
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Generates or rotates a revocable read-only token for Android widgets (KWGT / HTTP Shortcuts)."""
    token = secrets.token_urlsafe(32)
    current_user.widget_token = token
    await db.commit()
    base_url = str(request.base_url).rstrip("/")
    return WidgetTokenOut(
        token=token,
        feed_url=f"{base_url}/tasks/widget-feed?token={token}",
    )


@router.delete("/widget-token", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_widget_token(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    current_user.widget_token = None
    await db.commit()


@router.get("/widget-feed", response_model=WidgetFeedOut)
async def get_widget_feed(
    token: str = Query(..., min_length=16, description="Scoped read-only widget token"),
    db: AsyncSession = Depends(get_db),
):
    """
    Lightweight, cookie-free JSON endpoint for Android home-screen widgets
    (e.g., HTTP Shortcuts or KWGT). Strictly read-only and scoped by widget_token.
    """
    user = (await db.execute(select(User).where(User.widget_token == token))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or revoked widget token")

    today = await _spawn_recurring_instances(user, db)

    stmt = (
        select(Task)
        .where(Task.user_id == user.id, Task.is_recurring == False)
        .order_by(Task.is_done.asc(), _priority_sort_expr().asc(), Task.due_date.asc().nulls_last())
    )
    all_tasks = (await db.execute(stmt)).scalars().all()

    today_items: list[WidgetTaskItem] = []
    overdue_count = 0
    done_count = 0

    for t in all_tasks:
        overdue = _is_task_overdue(t, today)
        if overdue:
            overdue_count += 1
        include_in_today = (
            (t.scope == TaskScope.DAILY and (t.start_date is None or t.start_date >= today) and (not t.is_done or t.last_completed_at == today or t.start_date == today))
            or (t.is_done and t.last_completed_at == today)
            or (not t.is_done and t.due_date == today)
        )
        if include_in_today:
            if t.is_done:
                done_count += 1
            today_items.append(
                WidgetTaskItem(
                    id=str(t.id),
                    title=t.title,
                    priority=t.priority.value if hasattr(t.priority, "value") else str(t.priority),
                    scope=t.scope.value if hasattr(t.scope, "value") else str(t.scope),
                    is_done=t.is_done,
                    start_date=t.start_date.isoformat() if t.start_date else None,
                    due_date=t.due_date.isoformat() if t.due_date else None,
                    is_overdue=overdue,
                )
            )

    return WidgetFeedOut(
        date=today.isoformat(),
        done_count=done_count,
        total_count=len(today_items),
        overdue_count=overdue_count,
        tasks=today_items[:10],
        updated_at=datetime.now(timezone.utc).isoformat(),
    )


@router.get("", response_model=list[TaskOut])
async def list_tasks(
    scope: TaskScope | None = Query(None, description="Filter by task scope"),
    is_done: bool | None = Query(None, description="Filter by completion status"),
    is_history: bool = Query(False, description="Whether to return historical completed tasks"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    today = await _spawn_recurring_instances(current_user, db, scope=scope)

    if is_history:
        stmt = (
            select(Task)
            .where(
                Task.user_id == current_user.id,
                Task.is_done == True,
                Task.is_recurring == False,
            )
            .order_by(Task.last_completed_at.desc().nulls_last(), Task.updated_at.desc())
        )
        if scope:
            stmt = stmt.where(Task.scope == scope)
    else:
        stmt = select(Task).where(
            Task.user_id == current_user.id,
            Task.is_recurring == False,
        )
        if scope:
            stmt = stmt.where(Task.scope == scope)
            if scope == TaskScope.DAILY:
                stmt = stmt.where(
                    (Task.is_done == False)
                    | (Task.last_completed_at == today)
                    | (Task.start_date == today)
                )
        if is_done is not None:
            stmt = stmt.where(Task.is_done == is_done)

        stmt = stmt.order_by(
            Task.is_done.asc(),
            _priority_sort_expr().asc(),
            Task.due_date.asc().nulls_last(),
            Task.start_date.asc().nulls_last(),
        )

    return (await db.execute(stmt)).scalars().all()


@router.post("", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
async def create_task(
    payload: TaskCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Creates a new task.
    Only checks for duplicate ACTIVE undone tasks (or active recurring templates)
    in the same scope so completed History tasks never block creating the same task again.
    """
    today = _get_user_today(current_user)
    clean_title = payload.title.strip()
    if not clean_title:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Title cannot be empty.")

    existing_stmt = select(Task).where(
        Task.user_id == current_user.id,
        Task.scope == payload.scope,
        Task.is_done == False,
        func.lower(Task.title) == func.lower(clean_title),
    )
    if (await db.execute(existing_stmt)).scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"An active task titled '{clean_title}' already exists in this view.",
        )

    data = payload.model_dump()
    data["title"] = clean_title
    if data.get("start_date") is None:
        data["start_date"] = _period_start_for_scope(payload.scope, today)

    new_task = Task(user_id=current_user.id, **data)
    db.add(new_task)
    await db.commit()
    await db.refresh(new_task)

    # If the user just created an active recurring template, spawn today's instance immediately
    if new_task.is_recurring and new_task.is_active:
        await _spawn_recurring_instances(current_user, db, scope=new_task.scope)

    return new_task


@router.patch("/{task_id}", response_model=TaskOut)
async def update_task(
    task_id: UUID,
    payload: TaskUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = await get_task_or_fail(task_id, current_user, db)

    update_data = payload.model_dump(exclude_unset=True)
    if "title" in update_data and update_data["title"] is not None:
        update_data["title"] = update_data["title"].strip()

    for key, value in update_data.items():
        setattr(task, key, value)

    await db.commit()
    await db.refresh(task)
    return task


@router.patch("/{task_id}/toggle", response_model=TaskOut)
async def toggle_task_status(
    task_id: UUID,
    payload: TaskToggle,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = await get_task_or_fail(task_id, current_user, db)
    task.is_done = payload.is_done
    if payload.is_done:
        task.last_completed_at = _get_user_today(current_user)
    else:
        task.last_completed_at = None

    await db.commit()
    await db.refresh(task)
    return task


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_task(
    task_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = await get_task_or_fail(task_id, current_user, db)
    await db.delete(task)
    await db.commit()
