from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime
from typing import Any, Iterator

from backend.config import config


class DatabaseService:
    def __init__(self) -> None:
        self.db_path = config.db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS conversations (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    source TEXT NOT NULL DEFAULT 'text',
                    created_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS action_logs (
                    id TEXT PRIMARY KEY,
                    tool_name TEXT NOT NULL,
                    arguments_json TEXT NOT NULL,
                    risk_level TEXT NOT NULL,
                    status TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    output TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    resolved_at TEXT
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                )
                """
            )

    def add_message(self, role: str, content: str, source: str = "text") -> None:
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO conversations (role, content, source, created_at) VALUES (?, ?, ?, ?)",
                (role, content, source, datetime.utcnow().isoformat()),
            )

    def recent_messages(self, limit: int = 12) -> list[dict[str, str]]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT role, content, source, created_at FROM conversations ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [dict(row) for row in reversed(rows)]

    def save_action(
        self,
        action_id: str,
        tool_name: str,
        arguments: dict[str, Any],
        risk_level: str,
        status: str,
        summary: str,
        output: str = "",
    ) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO action_logs
                (id, tool_name, arguments_json, risk_level, status, summary, output, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    action_id,
                    tool_name,
                    json.dumps(arguments),
                    risk_level,
                    status,
                    summary,
                    output,
                    datetime.utcnow().isoformat(),
                ),
            )

    def get_action(self, action_id: str) -> dict[str, Any] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM action_logs WHERE id = ?",
                (action_id,),
            ).fetchone()
        if not row:
            return None
        data = dict(row)
        data["arguments"] = json.loads(data.pop("arguments_json"))
        return data

    def update_action_status(self, action_id: str, status: str, output: str) -> None:
        with self._connect() as conn:
            conn.execute(
                "UPDATE action_logs SET status = ?, output = ?, resolved_at = ? WHERE id = ?",
                (status, output, datetime.utcnow().isoformat(), action_id),
            )

    def list_actions(self, status: str | None = None, limit: int = 100) -> list[dict[str, Any]]:
        with self._connect() as conn:
            if status:
                rows = conn.execute(
                    "SELECT * FROM action_logs WHERE status = ? ORDER BY created_at DESC LIMIT ?",
                    (status, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM action_logs ORDER BY created_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
        results: list[dict[str, Any]] = []
        for row in rows:
            data = dict(row)
            data["arguments"] = json.loads(data.pop("arguments_json"))
            results.append(data)
        return results
