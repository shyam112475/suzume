from __future__ import annotations

import json
from typing import Any

from backend.config import config
from backend.models.schemas import ToolCallPlan

SYSTEM_PROMPT = """
You are Suzume, a calm, concise Windows 11 desktop voice assistant (Phase 1).
Respond ONLY as valid JSON with this structure:
{
  "reply": "Short plain-English response suitable for speech output.",
  "tools": [
    {
      "tool_name": "get_system_info | open_application | close_application | open_website | create_folder | write_file | delete_file_or_folder | take_screenshot | keyboard_mouse_action | run_powershell",
      "arguments": {},
      "explanation": "Why this tool is called"
    }
  ]
}
Leave "tools" empty for ordinary conversational questions.
Never invent unsafe commands or claim an unapproved sensitive command already ran.
""".strip()


class AIService:
    """Provider-agnostic AI reasoning service (supports OpenAI or Gemini)."""

    def plan_command(self, prompt: str, history: list[dict[str, str]]) -> tuple[str, list[ToolCallPlan]]:
        if config.ai_provider == "openai":
            return self._call_openai(prompt, history)
        raise RuntimeError(
            f"Unsupported AI_PROVIDER '{config.ai_provider}'. Set AI_PROVIDER=openai and OPENAI_API_KEY in .env."
        )

    def _call_openai(self, prompt: str, history: list[dict[str, str]]) -> tuple[str, list[ToolCallPlan]]:
        if not config.openai_api_key:
            raise RuntimeError("OPENAI_API_KEY is not configured in backend/.env.")

        from openai import OpenAI

        client = OpenAI(api_key=config.openai_api_key)
        messages: list[dict[str, str]] = [{"role": "system", "content": SYSTEM_PROMPT}]
        for item in history[-6:]:
            role = item["role"] if item["role"] in {"user", "assistant"} else "user"
            messages.append({"role": role, "content": item["content"]})
        messages.append({"role": "user", "content": prompt})

        completion = client.chat.completions.create(
            model=config.openai_model,
            response_format={"type": "json_object"},
            messages=messages,
        )
        raw = completion.choices[0].message.content or "{}"
        parsed = json.loads(raw)
        reply = str(parsed.get("reply", "Done."))
        plans: list[ToolCallPlan] = []
        for entry in parsed.get("tools", []):
            if isinstance(entry, dict) and entry.get("tool_name"):
                plans.append(
                    ToolCallPlan(
                        tool_name=str(entry["tool_name"]),
                        arguments=entry.get("arguments") or {},
                        explanation=str(entry.get("explanation", "")),
                    )
                )
        return reply, plans
