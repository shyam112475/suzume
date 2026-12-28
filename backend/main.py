from __future__ import annotations

import tempfile
import uuid
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, HTTPException, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from backend.models.schemas import (
    ActionStatus,
    ApprovalDecisionRequest,
    CommandRequest,
    CommandResponse,
    SpeakRequest,
    SystemInfoResponse,
    ToolActionResult,
)
from pydantic import BaseModel, Field

from backend.services.agent_orchestrator import AgentOrchestrator
from backend.services.ai_service import AIService
from backend.services.coding_agent import CodingAgentService
from backend.services.database import DatabaseService
from backend.services.execution_logger import ExecutionLoggerService
from backend.services.git_service import GitService
from backend.services.ide_bridge import IDEBridgeService
from backend.services.memory_service import MemoryService
from backend.services.permissions import PermissionManager
from backend.services.scheduler import SchedulerService
from backend.services.voice_service import VoiceService
from backend.services.window_monitor import WindowMonitorService
from backend.services.windows_automation import WindowsAutomationService

app = FastAPI(title="Suzume Phase 4 Backend", version="4.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

db = DatabaseService()
permissions = PermissionManager()
memory = MemoryService()
monitor = WindowMonitorService()
orchestrator = AgentOrchestrator(db, permissions, memory)
ide_bridge = IDEBridgeService()
coding_agent = CodingAgentService()
windows = WindowsAutomationService()
voice = VoiceService()
ai_service = AIService()
logger = ExecutionLoggerService()
git_service = GitService()
scheduler = SchedulerService(logger, git_service, windows)


@app.on_event("startup")
def on_startup() -> None:
    scheduler.start()
    logger.log("info", "server", "Suzume Phase 4 backend started.")


@app.on_event("shutdown")
def on_shutdown() -> None:
    scheduler.stop()


class MemoryUpsertRequest(BaseModel):
    key: str = Field(..., min_length=1, max_length=80)
    value: str = Field(..., min_length=1, max_length=800)
    category: str = Field(default="note", pattern="^(preference|project|environment|note)$")


class TaskGoalRequest(BaseModel):
    goal: str = Field(..., min_length=1, max_length=2000)


class ScheduledTaskCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    kind: str = Field(default="system_check", pattern="^(system_check|git_status|agent_goal|ts_check)$")
    payload: str = Field(default="", max_length=600)
    intervalMinutes: int = Field(default=30, ge=1, le=1440)


def _dispatch_tool(tool_name: str, arguments: dict[str, Any]) -> str:
    if tool_name == "get_system_info":
        info = windows.system_info()
        top_apps = ", ".join(p["name"] for p in info["running_apps"][:6] if p.get("name"))
        return (
            f"{info['os_name']} ({info['hostname']}), {info['free_memory_gb']} GB free / "
            f"{info['total_memory_gb']} GB RAM. Top apps: {top_apps}"
        )
    if tool_name == "open_application":
        return windows.open_application(str(arguments.get("app_name", "")), arguments.get("target_path"))
    if tool_name == "close_application":
        return windows.close_application(str(arguments.get("app_name", "")))
    if tool_name == "open_website":
        return windows.open_website(str(arguments.get("url", "")))
    if tool_name == "create_folder":
        return windows.create_folder(
            str(arguments.get("folder_name", "")),
            str(arguments.get("location", "desktop")),
        )
    if tool_name == "write_file":
        return windows.write_file(
            str(arguments.get("relative_path", "")),
            str(arguments.get("content", "")),
            str(arguments.get("location", "desktop")),
        )
    if tool_name == "delete_file_or_folder":
        return windows.delete_file_or_folder(
            str(arguments.get("relative_path", "")),
            str(arguments.get("location", "desktop")),
        )
    if tool_name == "take_screenshot":
        return windows.take_screenshot(arguments.get("save_name"))
    if tool_name == "keyboard_mouse_action":
        return windows.keyboard_mouse_action(
            str(arguments.get("action_type", "")),
            str(arguments.get("value", "")),
        )
    if tool_name == "run_powershell":
        return windows.run_powershell(str(arguments.get("command", "")))
    raise ValueError(f"Unknown tool: {tool_name}")


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "suzume-phase4"}


@app.get("/api/system", response_model=SystemInfoResponse)
def get_system() -> SystemInfoResponse:
    return SystemInfoResponse(**windows.system_info())


@app.get("/api/actions")
def list_actions(status: str | None = None) -> dict[str, Any]:
    return {"actions": db.list_actions(status=status)}


@app.post("/api/command", response_model=CommandResponse)
def run_command(request: CommandRequest) -> CommandResponse:
    db.add_message("user", request.prompt, request.source)
    history = db.recent_messages(limit=10)

    try:
        reply, plans = ai_service.plan_command(request.prompt, history)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    results: list[ToolActionResult] = []
    requires_any_approval = False

    for plan in plans:
        action_id = f"act-{uuid.uuid4().hex[:10]}"
        risk, needs_approval, summary = permissions.assess(plan.tool_name, plan.arguments)

        if needs_approval:
            requires_any_approval = True
            db.save_action(
                action_id=action_id,
                tool_name=plan.tool_name,
                arguments=plan.arguments,
                risk_level=risk.value,
                status=ActionStatus.AWAITING_APPROVAL.value,
                summary=summary,
                output="Waiting for explicit user approval.",
            )
            results.append(
                ToolActionResult(
                    id=action_id,
                    tool_name=plan.tool_name,
                    arguments=plan.arguments,
                    risk_level=risk,
                    status=ActionStatus.AWAITING_APPROVAL,
                    summary=summary,
                    output="Waiting for explicit user approval.",
                )
            )
            continue

        try:
            output = _dispatch_tool(plan.tool_name, plan.arguments)
            status = ActionStatus.COMPLETED
        except Exception as exc:
            output = str(exc)
            status = ActionStatus.FAILED

        db.save_action(
            action_id=action_id,
            tool_name=plan.tool_name,
            arguments=plan.arguments,
            risk_level=risk.value,
            status=status.value,
            summary=summary,
            output=output,
        )
        results.append(
            ToolActionResult(
                id=action_id,
                tool_name=plan.tool_name,
                arguments=plan.arguments,
                risk_level=risk,
                status=status,
                summary=summary,
                output=output,
            )
        )

    db.add_message("assistant", reply, "text")
    return CommandResponse(reply=reply, actions=results, requires_approval=requires_any_approval)


@app.post("/api/approvals/{action_id}")
def resolve_approval(action_id: str, payload: ApprovalDecisionRequest) -> dict[str, Any]:
    record = db.get_action(action_id)
    if not record:
        raise HTTPException(status_code=404, detail="Action not found.")
    if record["status"] != ActionStatus.AWAITING_APPROVAL.value:
        raise HTTPException(status_code=400, detail="Action is no longer pending approval.")

    if payload.decision == "deny":
        db.update_action_status(action_id, ActionStatus.DENIED.value, "Denied by user.")
        return {"id": action_id, "status": ActionStatus.DENIED.value, "output": "Denied by user."}

    try:
        output = _dispatch_tool(record["tool_name"], record["arguments"])
        status = ActionStatus.APPROVED_EXECUTED.value
    except Exception as exc:
        output = str(exc)
        status = ActionStatus.FAILED.value

    db.update_action_status(action_id, status, output)
    return {"id": action_id, "status": status, "output": output}


@app.post("/api/voice/transcribe")
async def transcribe_audio(file: UploadFile = File(...)) -> dict[str, str]:
    suffix = Path(file.filename or "audio.webm").suffix or ".webm"
    data = await file.read()
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(data)
        tmp_path = Path(tmp.name)

    try:
        text = voice.transcribe_file(tmp_path)
        return {"text": text}
    finally:
        if tmp_path.exists():
            tmp_path.unlink()


@app.post("/api/voice/speak")
async def speak_text(request: SpeakRequest) -> Response:
    audio_bytes = await voice.synthesize_speech(request.text, request.voice)
    return Response(content=audio_bytes, media_type="audio/mpeg")


@app.get("/api/memories")
def list_memories(query: str = "", category: str | None = None) -> dict[str, Any]:
    return {"memories": memory.list_all(query=query, category=category)}


@app.post("/api/memories")
def save_memory(payload: MemoryUpsertRequest) -> dict[str, Any]:
    entry = memory.upsert(payload.key, payload.value, payload.category, source="user")
    return {"memory": entry, "memories": memory.list_all()}


@app.delete("/api/memories/{memory_id}")
def remove_memory(memory_id: str) -> dict[str, Any]:
    deleted = memory.delete(memory_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Memory entry not found.")
    return {"ok": True, "memories": memory.list_all()}


@app.get("/api/processes")
def list_processes(limit: int = 20) -> dict[str, Any]:
    return {"processes": monitor.list_processes(limit=limit)}


@app.get("/api/windows")
def list_windows() -> dict[str, Any]:
    return {"windows": monitor.detect_windows()}


@app.post("/api/tasks/run")
def run_agent_task(payload: TaskGoalRequest) -> dict[str, Any]:
    try:
        return orchestrator.execute_goal(payload.goal)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/ide/context")
def get_ide_context() -> dict[str, Any]:
    return ide_bridge.get_context()


@app.post("/api/ide/context")
def sync_ide_context(payload: dict[str, Any]) -> dict[str, Any]:
    return ide_bridge.update_context(payload)


@app.post("/api/ide/diagnostics")
def push_ide_diagnostics(payload: dict[str, Any]) -> dict[str, Any]:
    return ide_bridge.update_diagnostics(str(payload.get("ide", "vscode")), payload.get("diagnostics", []))


@app.post("/api/ide/propose-edit")
def propose_ide_edit(payload: dict[str, Any]) -> dict[str, Any]:
    try:
        return coding_agent.propose_edit(
            target_file=str(payload.get("target_file", "")),
            instruction=str(payload.get("instruction", "")),
            original_content=str(payload.get("original_content", "")),
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@app.get("/api/git/status")
def get_git_status() -> dict[str, Any]:
    return {"git": git_service.status_report()}


@app.get("/api/logs")
def get_logs(level: str | None = None, limit: int = 150) -> dict[str, Any]:
    return {"logs": logger.list_logs(level=level, limit=limit)}


@app.post("/api/logs/clear")
def clear_logs() -> dict[str, Any]:
    logger.clear_logs()
    return {"logs": []}


@app.get("/api/scheduler")
def list_scheduled_tasks() -> dict[str, Any]:
    return {"tasks": scheduler.list_tasks()}


@app.post("/api/scheduler")
def create_scheduled_task(payload: ScheduledTaskCreateRequest) -> dict[str, Any]:
    task = scheduler.create_task(
        name=payload.name,
        kind=payload.kind,
        payload=payload.payload or payload.name,
        interval_minutes=payload.intervalMinutes,
    )
    return {"task": task, "tasks": scheduler.list_tasks(), "logs": logger.list_logs()}


@app.post("/api/scheduler/{task_id}/toggle")
def toggle_scheduled_task(task_id: str) -> dict[str, Any]:
    task = scheduler.toggle_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Scheduled task not found.")
    return {"task": task, "tasks": scheduler.list_tasks(), "logs": logger.list_logs()}


@app.post("/api/scheduler/{task_id}/run")
def run_scheduled_task(task_id: str) -> dict[str, Any]:
    task = scheduler.run_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Scheduled task not found.")
    return {"task": task, "tasks": scheduler.list_tasks(), "logs": logger.list_logs()}


@app.delete("/api/scheduler/{task_id}")
def delete_scheduled_task(task_id: str) -> dict[str, Any]:
    if not scheduler.delete_task(task_id):
        raise HTTPException(status_code=404, detail="Scheduled task not found.")
    return {"ok": True, "tasks": scheduler.list_tasks(), "logs": logger.list_logs()}
