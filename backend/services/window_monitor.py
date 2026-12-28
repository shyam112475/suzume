from __future__ import annotations

import sys
from typing import Any

import psutil


class WindowMonitorService:
    """Detects active Windows application windows and monitors running processes."""

    def list_processes(self, limit: int = 20) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        procs = sorted(
            psutil.process_iter(["pid", "name", "cpu_percent", "memory_percent"]),
            key=lambda p: p.info.get("memory_percent") or 0.0,
            reverse=True,
        )
        for proc in procs[:limit]:
            results.append(
                {
                    "pid": proc.info.get("pid"),
                    "name": proc.info.get("name") or "unknown",
                    "cpu_percent": round(float(proc.info.get("cpu_percent") or 0.0), 1),
                    "memory_percent": round(float(proc.info.get("memory_percent") or 0.0), 2),
                }
            )
        return results

    def detect_windows(self) -> list[dict[str, Any]]:
        if sys.platform != "win32":
            return [
                {"title": p["name"], "pid": p["pid"], "source": "process-fallback"}
                for p in self.list_processes(limit=12)
            ]

        try:
            from pywinauto import Desktop

            windows = Desktop(backend="uia").windows()
            return [
                {
                    "title": w.window_text(),
                    "pid": w.process_id(),
                    "class_name": w.class_name(),
                    "source": "pywinauto",
                }
                for w in windows
                if w.window_text().strip()
            ][:30]
        except Exception as exc:
            return [{"error": str(exc), "source": "pywinauto"}]
