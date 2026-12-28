from __future__ import annotations

import re
from pathlib import Path
from typing import Any

SKIP_DIRS = {".git", "node_modules", ".venv", "__pycache__", "bin", "obj", "dist"}


class FileSystemService:
    """Guarded file inspection, recursive search, reading, and editing service."""

    def __init__(self, allowed_root: Path) -> None:
        self.allowed_root = allowed_root.resolve()
        self.allowed_root.mkdir(parents=True, exist_ok=True)

    def _resolve(self, relative_path: str) -> Path:
        clean = (relative_path or ".").lstrip("/\\")
        target = (self.allowed_root / clean).resolve()
        if not str(target).startswith(str(self.allowed_root)):
            raise ValueError("Path traversal outside allowed workspace root is blocked.")
        return target

    def inspect_structure(self, relative_path: str = ".", max_depth: int = 4) -> list[str]:
        root = self._resolve(relative_path)
        if not root.exists():
            raise FileNotFoundError(f"Directory not found: {relative_path}")

        lines: list[str] = []

        def walk(current: Path, depth: int) -> None:
            if depth > max_depth:
                return
            entries = sorted(
                (p for p in current.iterdir() if p.name not in SKIP_DIRS),
                key=lambda p: (not p.is_dir(), p.name.lower()),
            )
            indent = "  " * depth
            for entry in entries[:80]:
                suffix = "/" if entry.is_dir() else ""
                lines.append(f"{indent}{entry.name}{suffix}")
                if entry.is_dir():
                    walk(entry, depth + 1)

        walk(root, 0)
        return lines

    def search_content(
        self,
        query: str,
        extension: str | None = None,
        relative_path: str = ".",
        limit: int = 60,
    ) -> list[dict[str, Any]]:
        root = self._resolve(relative_path)
        ext = None
        if extension:
            ext = extension.lower() if extension.startswith(".") else f".{extension.lower()}"
        pattern = re.compile(query, re.IGNORECASE)
        matches: list[dict[str, Any]] = []

        for path in root.rglob("*"):
            if any(part in SKIP_DIRS for part in path.parts) or not path.is_file():
                continue
            if ext and path.suffix.lower() != ext:
                continue
            if path.stat().st_size > 512 * 1024:
                continue
            try:
                text = path.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            for idx, line in enumerate(text.splitlines(), start=1):
                if pattern.search(line):
                    matches.append(
                        {
                            "file": str(path.relative_to(self.allowed_root)).replace("\\", "/"),
                            "line": idx,
                            "preview": line.strip()[:160],
                        }
                    )
                    if len(matches) >= limit:
                        return matches
        return matches

    def read_document(self, relative_path: str, max_chars: int = 12000) -> str:
        target = self._resolve(relative_path)
        if not target.is_file():
            raise FileNotFoundError(f"File not found: {relative_path}")
        return target.read_text(encoding="utf-8", errors="replace")[:max_chars]

    def write_document(self, relative_path: str, content: str) -> str:
        target = self._resolve(relative_path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
        return f"Saved {target.relative_to(self.allowed_root)} ({len(content)} chars)."
