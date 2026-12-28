from __future__ import annotations

import re
from typing import Any

from backend.models.schemas import RiskLevel

DANGEROUS_PATTERNS = [
    re.compile(r"\b(format-volume|diskpart|clear-disk|format\s+[a-z]:)\b", re.IGNORECASE),
    re.compile(r"\b(remove-item|rm\s+-rf|del\s+/s|rmdir\s+/s)\b", re.IGNORECASE),
    re.compile(r"\b(stop-computer|restart-computer|shutdown)\b", re.IGNORECASE),
    re.compile(r"\b(set-executionpolicy|invoke-expression|\biex\b|downloadstring)\b", re.IGNORECASE),
    re.compile(r"\b(reg\s+(add|delete)|-verb\s+runas)\b", re.IGNORECASE),
]

ALWAYS_REQUIRE_APPROVAL = {
    "close_application",
    "keyboard_mouse_action",
    "delete_file_or_folder",
    "run_powershell",
}


class PermissionManager:
    def assess(self, tool_name: str, arguments: dict[str, Any]) -> tuple[RiskLevel, bool, str]:
        if tool_name == "run_powershell":
            cmd = str(arguments.get("command", ""))
            for pattern in DANGEROUS_PATTERNS:
                if pattern.search(cmd):
                    return (
                        RiskLevel.SENSITIVE,
                        True,
                        f"High-risk PowerShell command flagged for explicit approval: {cmd}",
                    )
            return RiskLevel.SENSITIVE, True, f"Approve PowerShell command: {cmd}"

        if tool_name in ALWAYS_REQUIRE_APPROVAL:
            return RiskLevel.SENSITIVE, True, f"Approve sensitive action: {tool_name}"

        if tool_name in {"open_application", "take_screenshot", "create_folder", "write_file"}:
            return RiskLevel.MODERATE, False, f"Standard desktop action: {tool_name}"

        return RiskLevel.SAFE, False, f"Read-only action: {tool_name}"
