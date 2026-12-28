from __future__ import annotations

import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.config import config


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class ExecutionLoggerService:
    """SQLite-backed execution log store for Suzume tasks, approvals, and errors."""

    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = db_path or config.db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS execution_logs (
                    id TEXT PRIMARY KEY,
                    level TEXT NOT NULL,
                    category TEXT NOT NULL,
                    message TEXT NOT NULL,
                    detail TEXT,
                    created_at TEXT NOT NULL
                )
                """
            )
            conn.commit()

    def log(self, level: str, category: str, message: str, detail: str | None = None) -> dict[str, Any]:
        safe_level = level if level in {"info", "warning", "error", "approval", "task"} else "info"
        entry_id = f"log-{uuid.uuid4().hex[:10]}"
        created_at = _utc_now()
        truncated_detail = detail[:1500] if detail else None
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO execution_logs (id, level, category, message, detail, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (entry_id, safe_level, category[:64], message[:500], truncated_detail, created_at),
            )
            conn.execute(
                """
                DELETE FROM execution_logs
                WHERE id NOT IN (
                    SELECT id FROM execution_logs ORDER BY created_at DESC LIMIT 300
                )
                """
            )
            conn.commit()
        return {
            "id": entry_id,
            "level": safe_level,
            "category": category[:64],
            "message": message[:500],
            "detail": truncated_detail,
            "createdAt": created_at,
        }

    def list_logs(self, level: str | None = None, limit: int = 150) -> list[dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 300))
        with self._connect() as conn:
            if level and level != "all":
                rows = conn.execute(
                    """
                    SELECT id, level, category, message, detail, created_at
                    FROM execution_logs
                    WHERE level = ?
                    ORDER BY created_at DESC
                    LIMIT ?
                    """,
                    (level, safe_limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT id, level, category, message, detail, created_at
                    FROM execution_logs
                    ORDER BY created_at DESC
                    LIMIT ?
                    """,
                    (safe_limit,),
                ).fetchall()
        return [
            {
                "id": row["id"],
                "level": row["level"],
                "category": row["category"],
                "message": row["message"],
                "detail": row["detail"],
                "createdAt": row["created_at"],
            }
            for row in rows
        ]

    def clear_logs(self) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM execution_logs")
            conn.commit()
