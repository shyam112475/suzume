from __future__ import annotations

import difflib
import json
import shutil
import subprocess
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any

from backend.config import config


class CodingAgentService:
    """Generates targeted code patches, unified diffs, applies approved edits with rollback backups, and runs .NET builds/tests."""

    def __init__(self) -> None:
        self.backup_dir = config.data_dir / "patch_backups"
        self.backup_dir.mkdir(parents=True, exist_ok=True)
        self._patches: dict[str, dict[str, Any]] = {}

    def build_diff(self, before: str, after: str, filename: str) -> str:
        lines = difflib.unified_diff(
            before.splitlines(),
            after.splitlines(),
            fromfile=f"a/{filename}",
            tofile=f"b/{filename}",
            lineterm="",
        )
        return "\n".join(lines)

    def propose_edit(self, target_file: str, instruction: str, original_content: str) -> dict[str, Any]:
        if not config.openai_api_key:
            raise RuntimeError("OPENAI_API_KEY is not configured in backend/.env.")

        from openai import OpenAI

        client = OpenAI(api_key=config.openai_api_key)
        completion = client.chat.completions.create(
            model=config.openai_model,
            response_format={"type": "json_object"},
            messages=[
                {
                    "role": "system",
                    "content": (
                        "Return ONLY JSON with keys: explanation (string), original_snippet (exact substring from input), "
                        "proposed_snippet (targeted replacement). Never replace entire files unnecessarily."
                    ),
                },
                {
                    "role": "user",
                    "content": f"File: {target_file}\nInstruction: {instruction}\n\nCode:\n{original_content[:10000]}",
                },
            ],
        )
        parsed = json.loads(completion.choices[0].message.content or "{}")
        orig = str(parsed.get("original_snippet", original_content))
        prop = str(parsed.get("proposed_snippet", original_content))
        patch_id = f"patch-{uuid.uuid4().hex[:10]}"
        record = {
            "id": patch_id,
            "target_file": target_file,
            "explanation": str(parsed.get("explanation", "Proposed modification.")),
            "original_snippet": orig,
            "proposed_snippet": prop,
            "unified_diff": self.build_diff(orig, prop, target_file),
            "status": "pending",
            "created_at": datetime.utcnow().isoformat(),
        }
        self._patches[patch_id] = record
        return record

    def apply_patch(self, patch_id: str, workspace_root: Path) -> dict[str, Any]:
        patch = self._patches.get(patch_id)
        if not patch:
            raise KeyError("Patch not found.")

        target = (workspace_root / patch["target_file"]).resolve()
        if not str(target).startswith(str(workspace_root.resolve())):
            raise ValueError("Path traversal outside workspace root is blocked.")

        backup = self.backup_dir / f"{patch_id}.bak"
        if target.exists():
            shutil.copy2(target, backup)
            current = target.read_text(encoding="utf-8")
            updated = (
                current.replace(patch["original_snippet"], patch["proposed_snippet"], 1)
                if patch["original_snippet"] and patch["original_snippet"] in current
                else patch["proposed_snippet"]
            )
            target.write_text(updated, encoding="utf-8")
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(patch["proposed_snippet"], encoding="utf-8")

        patch["status"] = "applied"
        return patch

    def rollback_patch(self, patch_id: str, workspace_root: Path) -> dict[str, Any]:
        patch = self._patches.get(patch_id)
        if not patch:
            raise KeyError("Patch not found.")
        target = (workspace_root / patch["target_file"]).resolve()
        backup = self.backup_dir / f"{patch_id}.bak"
        if backup.exists():
            shutil.copy2(backup, target)
            patch["status"] = "rolled_back"
            return patch
        raise FileNotFoundError("Rollback backup missing.")

    def run_dotnet_command(self, action: str, target_path: Path) -> dict[str, Any]:
        if action not in {"build", "test"}:
            raise ValueError("Action must be 'build' or 'test'.")
        if not shutil.which("dotnet"):
            return {"status": "unavailable", "output": ".NET SDK is not installed on this machine."}
        result = subprocess.run(
            ["dotnet", action, str(target_path), "--nologo"],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        return {
            "status": "passed" if result.returncode == 0 else "failed",
            "exit_code": result.returncode,
            "output": (result.stdout + "\n" + result.stderr).strip()[:4000],
        }
