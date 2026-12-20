"""Add start_date, is_active, widget_token, digest_hour_local, hybrid FTS indexes

Revision ID: c1f4a2e8b901
Revises: a66bc8c79bc2
Create Date: 2026-12-21 02:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c1f4a2e8b901"
down_revision: Union[str, Sequence[str], None] = "a66bc8c79bc2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    # tasks: start_date + is_active
    op.add_column("tasks", sa.Column("start_date", sa.Date(), nullable=True))
    op.add_column(
        "tasks",
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )

    # Backfill start_date from due_date for existing rows so legacy data stays consistent
    op.execute("UPDATE tasks SET start_date = due_date WHERE start_date IS NULL AND due_date IS NOT NULL")

    # users: digest_hour_local + widget_token
    op.add_column(
        "users",
        sa.Column("digest_hour_local", sa.Integer(), nullable=False, server_default=sa.text("7")),
    )
    op.add_column("users", sa.Column("widget_token", sa.String(length=64), nullable=True))
    op.create_index("ix_users_widget_token", "users", ["widget_token"], unique=True)

    # Postgres-only optimizations: partial unique index preventing duplicate recurring spawns + FTS GIN indexes
    if dialect == "postgresql":
        # Remove any pre-existing duplicate recurring child rows before adding unique index
        op.execute("""
            DELETE FROM tasks t
            USING tasks t2
            WHERE t.parent_id IS NOT NULL
              AND t2.parent_id = t.parent_id
              AND t.start_date IS NOT NULL
              AND t2.start_date = t.start_date
              AND t.created_at > t2.created_at
        """)
        op.execute("""
            CREATE UNIQUE INDEX IF NOT EXISTS uq_tasks_recurring_instance
            ON tasks (parent_id, start_date)
            WHERE parent_id IS NOT NULL AND start_date IS NOT NULL
        """)
        op.execute("""
            CREATE INDEX IF NOT EXISTS ix_kc_chunk_tsv
            ON knowledge_chunks
            USING gin (to_tsvector('english', chunk_text))
        """)
        op.execute("""
            CREATE INDEX IF NOT EXISTS ix_ki_search_tsv
            ON knowledge_items
            USING gin (
                to_tsvector(
                    'english',
                    coalesce(title, '') || ' ' || coalesce(summary, '') || ' ' || coalesce(raw_text, '')
                )
            )
        """)


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name

    if dialect == "postgresql":
        op.execute("DROP INDEX IF EXISTS ix_ki_search_tsv")
        op.execute("DROP INDEX IF EXISTS ix_kc_chunk_tsv")
        op.execute("DROP INDEX IF EXISTS uq_tasks_recurring_instance")

    op.drop_index("ix_users_widget_token", table_name="users")
    op.drop_column("users", "widget_token")
    op.drop_column("users", "digest_hour_local")

    op.drop_column("tasks", "is_active")
    op.drop_column("tasks", "start_date")
