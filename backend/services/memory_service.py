from __future__ import annotations

import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime
from typing import Any, Iterator

from backend.config import config


class MemoryService:
    """Persistent SQLite memory store for preferences, project context, and notes."""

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
                CREATE TABLE IF NOT EXISTS memories (
                    id TEXT PRIMARY KEY,
                    key TEXT NOT NULL UNIQUE,
                    value TEXT NOT NULL,
                    category TEXT NOT NULL DEFAULT 'note',
                    source TEXT NOT NULL DEFAULT 'user',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )

    def upsert(self, key: str, value: str, category: str = "note", source: str = "user") -> dict[str, Any]:
        now = datetime.utcnow().isoformat()
        with self._connect() as conn:
            existing = conn.execute("SELECT id, created_at FROM memories WHERE key = ?", (key,)).fetchone()
            if existing:
                conn.execute(
                    "UPDATE memories SET value = ?, category = ?, source = ?, updated_at = ? WHERE id = ?",
                    (value, category, source, now, existing["id"]),
                )
                return {
                    "id": existing["id"],
                    "key": key,
                    "value": value,
                    "category": category,
                    "source": source,
                    "created_at": existing["created_at"],
                    "updated_at": now,
                }
            mem_id = f"mem-{uuid.uuid4().hex[:10]}"
            conn.execute(
                """
                INSERT INTO memories (id, key, value, category, source, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (mem_id, key, value, category, source, now, now),
            )
            return {
                "id": mem_id,
                "key": key,
                "value": value,
                "category": category,
                "source": source,
                "created_at": now,
                "updated_at": now,
            }

    def list_all(self, query: str = "", category: str | None = None) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[str] = []
        if category and category != "all":
            clauses.append("category = ?")
            params.append(category)
        if query:
            clauses.append("(key LIKE ? OR value LIKE ?)")
            like = f"%{query}%"
            params.extend([like, like])
        sql = "SELECT * FROM memories"
        if clauses:
            sql += " WHERE " + " AND ".join(clauses)
        sql += " ORDER BY updated_at DESC"
        with self._connect() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [dict(row) for row in rows]

    def delete(self, memory_id: str) -> bool:
        with self._connect() as conn:
            cur = conn.execute("DELETE FROM memories WHERE id = ?", (memory_id,))
            return cur.rowcount > 0

    def prompt_context(self, limit: int = 15) -> str:
        items = self.list_all()[:limit]
        if not items:
            return "No saved memories."
        return "\n".join(f"- [{item['category']}] {item['key']}: {item['value']}" for item in items)
