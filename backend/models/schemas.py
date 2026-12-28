from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any
from pydantic import BaseModel, Field


class RiskLevel(str, Enum):
    SAFE = "safe"
    MODERATE = "moderate"
    SENSITIVE = "sensitive"


class ActionStatus(str, Enum):
    COMPLETED = "completed"
    AWAITING_APPROVAL = "awaiting_approval"
    APPROVED_EXECUTED = "approved_executed"
    DENIED = "denied"
    FAILED = "failed"


class CommandRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=4000)
    source: str = Field(default="text", pattern="^(text|voice)$")


class ToolCallPlan(BaseModel):
    tool_name: str
    arguments: dict[str, Any] = Field(default_factory=dict)
    explanation: str = ""


class ToolActionResult(BaseModel):
    id: str
    tool_name: str
    arguments: dict[str, Any] = Field(default_factory=dict)
    risk_level: RiskLevel
    status: ActionStatus
    summary: str
    output: str = ""
    created_at: datetime = Field(default_factory=datetime.utcnow)


class CommandResponse(BaseModel):
    reply: str
    actions: list[ToolActionResult] = Field(default_factory=list)
    requires_approval: bool = False


class ApprovalDecisionRequest(BaseModel):
    decision: str = Field(..., pattern="^(approve|deny)$")


class SpeakRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)
    voice: str | None = None


class SystemInfoResponse(BaseModel):
    os_name: str
    os_version: str
    hostname: str
    cpu_count: int
    total_memory_gb: float
    free_memory_gb: float
    running_apps: list[dict[str, Any]] = Field(default_factory=list)
