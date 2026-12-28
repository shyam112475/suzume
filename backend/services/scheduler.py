from __future__ import annotations

import sqlite3
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from backend.config import config
from backend.services.execution_logger import ExecutionLoggerService
from backend.services.git_service import GitService
from backend.services.windows_automation import WindowsAutomationService


ALLOWED_KINDS = {"system_check", "git_status", "agent_goal", "ts_check"}


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


class SchedulerService:
    """SQLite-backed background scheduler for non-destructive Suzume checks."""

    def __init__(
        self,
        logger: ExecutionLoggerService,
        git_service: GitService,
        windows: WindowsAutomationService,
        db_path: Path | None = None,
    ) -> None:
        self.logger = logger
        self.git_service = git_service
        self.windows = windows
        self.db_path = db_path or config.db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS scheduled_tasks (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    interval_minutes INTEGER NOT NULL,
                    enabled INTEGER NOT NULL,
                    last_run_at TEXT,
                    next_run_at TEXT NOT NULL,
                    last_status TEXT,
                    last_output TEXT,
                    created_at TEXT NOT NULL
                )
                """
            )
            conn.commit()
            count = conn.execute("SELECT COUNT(*) FROM scheduled_tasks").fetchone()[0]
            if count == 0:
                now = _utc_now()
                conn.execute(
                    """
                    INSERT INTO scheduled_tasks
                    (id, name, kind, payload, interval_minutes, enabled, next_run_at, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        "sched-default-health",
                        "Host resource snapshot",
                        "system_check",
                        "Read CPU, memory availability, and top active processes.",
                        30,
                        0,
                        (now + timedelta(minutes=30)).isoformat(),
                        now.isoformat(),
                    ),
                )
                conn.commit()

    def _row_to_dict(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "name": row["name"],
            "kind": row["kind"],
            "payload": row["payload"],
            "intervalMinutes": int(row["interval_minutes"]),
            "enabled": bool(row["enabled"]),
            "lastRunAt": row["last_run_at"],
            "nextRunAt": row["next_run_at"],
            "lastStatus": row["last_status"],
            "lastOutput": row["last_output"],
            "createdAt": row["created_at"],
        }

    def list_tasks(self) -> list[dict[str, Any]]:
        with self._connect() as conn:
            rows = conn.execute("SELECT * FROM scheduled_tasks ORDER BY created_at DESC").fetchall()
        return [self._row_to_dict(row) for row in rows]

    def create_task(self, name: str, kind: str, payload: str, interval_minutes: int) -> dict[str, Any]:
        safe_kind = kind if kind in ALLOWED_KINDS else "system_check"
        safe_interval = max(1, min(int(interval_minutes), 1440))
        now = _utc_now()
        task_id = f"sched-{uuid.uuid4().hex[:10]}"
        next_run = (now + timedelta(minutes=safe_interval)).isoformat()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO scheduled_tasks
                (id, name, kind, payload, interval_minutes, enabled, next_run_at, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (task_id, name.strip()[:100], safe_kind, payload.strip()[:600], safe_interval, 1, next_run, now.isoformat()),
            )
            conn.commit()
        self.logger.log("task", "scheduler", f'Created scheduled task "{name.strip()[:100]}" (every {safe_interval}m).')
        return next(t for t in self.list_tasks() if t["id"] == task_id)

    def toggle_task(self, task_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM scheduled_tasks WHERE id = ?", (task_id,)).fetchone()
            if not row:
                return None
            next_enabled = 0 if row["enabled"] else 1
            next_run = (_utc_now() + timedelta(minutes=int(row["interval_minutes"]))).isoformat()
            conn.execute(
                "UPDATE scheduled_tasks SET enabled = ?, next_run_at = ? WHERE id = ?",
                (next_enabled, next_run, task_id),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM scheduled_tasks WHERE id = ?", (task_id,)).fetchone()
        state_label = "Enabled" if next_enabled else "Paused"
        self.logger.log("task", "scheduler", f'{state_label} scheduled task "{updated["name"]}".')
        return self._row_to_dict(updated)

    def delete_task(self, task_id: str) -> bool:
        with self._connect() as conn:
            row = conn.execute("SELECT name FROM scheduled_tasks WHERE id = ?", (task_id,)).fetchone()
            if not row:
                return False
            conn.execute("DELETE FROM scheduled_tasks WHERE id = ?", (task_id,))
            conn.commit()
        self.logger.log("info", "scheduler", f'Removed scheduled task "{row["name"]}".')
        return True

    def run_task(self, task_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM scheduled_tasks WHERE id = ?", (task_id,)).fetchone()
            if not row:
                return None

        now = _utc_now()
        kind = row["kind"]
        status = "completed"
        output = ""

        try:
            if kind == "system_check":
                info = self.windows.system_info()
                top = ", ".join(f'{p["name"]} ({p["memory_percent"]}%)' for p in info["running_apps"][:5])
                output = (
                    f'Memory free: {info["free_memory_gb"]}/{info["total_memory_gb"]} GB. '
                    f"Top processes: {top}"
                )
            elif kind == "git_status":
                report = self.git_service.status_report()
                if report["available"]:
                    output = f'Branch {report["branch"]} — {len(report["changes"])} modified/untracked file(s).'
                else:
                    output = report.get("error", "Git unavailable.")
            else:
                output = f'Queued reminder: "{row["payload"]}" (review interactively in Agent Tasks).'
        except Exception as exc:
            status = "failed"
            output = str(exc)[:500]

        next_run = (now + timedelta(minutes=int(row["interval_minutes"]))).isoformat()
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE scheduled_tasks
                SET last_run_at = ?, next_run_at = ?, last_status = ?, last_output = ?
                WHERE id = ?
                """,
                (now.isoformat(), next_run, status, output, task_id),
            )
            conn.commit()
            updated = conn.execute("SELECT * FROM scheduled_tasks WHERE id = ?", (task_id,)).fetchone()

        self.logger.log(
            "error" if status == "failed" else "task",
            "scheduler",
            f'Executed "{updated["name"]}" ({status}).',
            output,
        )
        return self._row_to_dict(updated)

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()

        def _loop() -> None:
            while not self._stop_event.wait(60.0):
                now = _utc_now()
                for task in self.list_tasks():
                    if not task["enabled"]:
                        continue
                    try:
                        due = datetime.fromisoformat(task["nextRunAt"].replace("Z", "+00:00"))
                    except ValueError:
                        continue
                    if due <= now:
                        self.run_task(task["id"])

        self._thread = threading.Thread(target=_loop, daemon=True, name="suzume-scheduler")
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
