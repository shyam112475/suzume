from __future__ import annotations

import uuid
from typing import Any

from backend.config import config
from backend.services.database import DatabaseService
from backend.services.file_system import FileSystemService
from backend.services.memory_service import MemoryService
from backend.services.permissions import PermissionManager
from backend.services.task_planner import TaskPlanner
from backend.services.terminal_service import TerminalService
from backend.services.window_monitor import WindowMonitorService


class AgentOrchestrator:
    """Executes planned multi-step agent tasks with permission pausing and error recovery."""

    def __init__(
        self,
        db: DatabaseService,
        permissions: PermissionManager,
        memory: MemoryService,
    ) -> None:
        self.db = db
        self.permissions = permissions
        self.memory = memory
        self.planner = TaskPlanner()
        self.fs = FileSystemService(config.projects_root)
        self.terminal = TerminalService(config.projects_root)
        self.windows = WindowMonitorService()

    def _run_step_tool(self, tool_name: str, args: dict[str, Any]) -> str:
        if tool_name == "inspect_project":
            lines = self.fs.inspect_structure(str(args.get("relative_path", ".")))
            return "\n".join(lines)
        if tool_name == "search_files":
            hits = self.fs.search_content(
                query=str(args.get("query", "")),
                extension=args.get("extension"),
                relative_path=str(args.get("relative_path", ".")),
            )
            return "\n".join(f"{h['file']}:{h['line']} {h['preview']}" for h in hits) or "No matches found."
        if tool_name == "read_document":
            return self.fs.read_document(str(args.get("relative_path", "")))
        if tool_name == "write_file":
            return self.fs.write_document(str(args.get("relative_path", "")), str(args.get("content", "")))
        if tool_name == "run_terminal":
            return self.terminal.run_safe(str(args.get("command", "")))
        if tool_name == "detect_windows":
            return str(self.windows.detect_windows())
        if tool_name == "save_memory":
            saved = self.memory.upsert(
                str(args.get("key", "note")),
                str(args.get("value", "")),
                str(args.get("category", "note")),
                source="agent",
            )
            return f"Saved memory {saved['key']}."
        raise ValueError(f"Unsupported agent tool: {tool_name}")

    def execute_goal(self, goal: str) -> dict[str, Any]:
        task_id = f"task-{uuid.uuid4().hex[:10]}"
        planned_steps = self.planner.create_plan(goal, self.memory.prompt_context())
        executed_steps: list[dict[str, Any]] = []
        paused = False

        for index, step in enumerate(planned_steps, start=1):
            tool_name = str(step.get("tool_name", ""))
            args = step.get("arguments") or {}
            title = str(step.get("title", f"Step {index}"))

            risk, needs_approval, summary = self.permissions.assess(tool_name, args)
            if needs_approval or (tool_name == "run_terminal" and not self.terminal.is_allowlisted(str(args.get("command", "")))):
                action_id = f"act-{uuid.uuid4().hex[:10]}"
                self.db.save_action(action_id, tool_name, args, risk.value, "awaiting_approval", summary, "")
                executed_steps.append(
                    {
                        "index": index,
                        "title": title,
                        "tool_name": tool_name,
                        "status": "awaiting_approval",
                        "action_id": action_id,
                    }
                )
                paused = True
                break

            try:
                output = self._run_step_tool(tool_name, args)
                executed_steps.append(
                    {
                        "index": index,
                        "title": title,
                        "tool_name": tool_name,
                        "status": "completed",
                        "output": output[:1500],
                    }
                )
            except Exception as exc:
                executed_steps.append(
                    {
                        "index": index,
                        "title": title,
                        "tool_name": tool_name,
                        "status": "failed",
                        "error": str(exc),
                    }
                )

        return {
            "id": task_id,
            "goal": goal,
            "status": "awaiting_approval" if paused else "completed",
            "steps": executed_steps,
        }
