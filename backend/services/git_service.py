from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any


class GitService:
    """Read-only Git repository inspection service. Never auto-commits or pushes."""

    def __init__(self, repo_root: Path | None = None) -> None:
        self.repo_root = (repo_root or Path.cwd()).resolve()

    def _run_git(self, args: list[str], timeout: int = 5) -> str:
        completed = subprocess.run(
            ["git", *args],
            cwd=self.repo_root,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=True,
        )
        return completed.stdout.strip()

    def status_report(self) -> dict[str, Any]:
        try:
            branch = self._run_git(["branch", "--show-current"]) or "HEAD"
            status_out = self._run_git(["status", "--short"])
            changes: list[dict[str, str]] = []
            if status_out:
                for line in status_out.splitlines():
                    if len(line) >= 3:
                        changes.append(
                            {
                                "status": line[:2].strip() or "M",
                                "path": line[3:].strip(),
                            }
                        )
            try:
                diff_stat = self._run_git(["diff", "--stat"])
            except Exception:
                diff_stat = ""
            try:
                log_out = self._run_git(["log", "-n", "8", "--oneline"])
                recent_commits = log_out.splitlines() if log_out else []
            except Exception:
                recent_commits = []

            return {
                "available": True,
                "branch": branch,
                "changes": changes,
                "diffStat": diff_stat,
                "recentCommits": recent_commits,
            }
        except Exception as exc:
            first_line = str(exc).splitlines()[0] if str(exc) else "Git repository unavailable."
            return {
                "available": False,
                "branch": "unknown",
                "changes": [],
                "diffStat": "",
                "recentCommits": [],
                "error": first_line,
            }
