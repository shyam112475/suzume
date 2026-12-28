from __future__ import annotations

from datetime import datetime
from typing import Any


class IDEBridgeService:
    """Stores live workspace, selection, open tabs, and compiler diagnostics sent by VS Code / Visual Studio."""

    def __init__(self) -> None:
        self._context: dict[str, Any] = {
            "ide": None,
            "workspace_root": "",
            "active_file": "",
            "selected_text": "",
            "open_files": [],
            "diagnostics": [],
            "updated_at": None,
        }

    def update_context(self, payload: dict[str, Any]) -> dict[str, Any]:
        self._context = {
            "ide": payload.get("ide"),
            "workspace_root": str(payload.get("workspace_root", "")),
            "active_file": str(payload.get("active_file", "")),
            "solution_file": str(payload.get("solution_file", "")),
            "selected_text": str(payload.get("selected_text", ""))[:8000],
            "open_files": list(payload.get("open_files", []))[:40],
            "diagnostics": list(payload.get("diagnostics", []))[:80],
            "updated_at": datetime.utcnow().isoformat(),
        }
        return self._context

    def update_diagnostics(self, ide: str, diagnostics: list[dict[str, Any]]) -> dict[str, Any]:
        self._context["ide"] = ide
        self._context["diagnostics"] = diagnostics[:80]
        self._context["updated_at"] = datetime.utcnow().isoformat()
        return self._context

    def get_context(self) -> dict[str, Any]:
        return dict(self._context)
