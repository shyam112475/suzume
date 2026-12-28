from __future__ import annotations

import re
import shlex
import subprocess
from pathlib import Path

ALLOWLISTED_COMMANDS = [
    re.compile(r"^dotnet\s+(--version|--info|--list-sdks|--list-runtimes)$", re.IGNORECASE),
    re.compile(r"^node\s+(-v|--version)$", re.IGNORECASE),
    re.compile(r"^npm\s+(-v|--version)$", re.IGNORECASE),
    re.compile(r"^python3?\s+(-V|--version)$", re.IGNORECASE),
    re.compile(r"^git\s+(status|branch|log\s+-n\s+\d+|--version)$", re.IGNORECASE),
]


class TerminalService:
    """Safe allowlisted terminal runner preventing unrestricted AI shell access."""

    def __init__(self, cwd: Path) -> None:
        self.cwd = cwd

    def is_allowlisted(self, command: str) -> bool:
        stripped = command.strip()
        return any(pattern.match(stripped) for pattern in ALLOWLISTED_COMMANDS)

    def run_safe(self, command: str, timeout: int = 15) -> str:
        if not self.is_allowlisted(command):
            raise PermissionError(
                f"Command '{command}' is not in the read-only allowlist and requires explicit approval."
            )
        argv = shlex.split(command)
        result = subprocess.run(
            argv,
            cwd=str(self.cwd),
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        out = (result.stdout or "").strip()
        err = (result.stderr or "").strip()
        if result.returncode != 0:
            return f"Exit {result.returncode}: {err or out}"
        return out or "Command completed with no output."
