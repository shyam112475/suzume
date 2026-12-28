from __future__ import annotations

import json
from typing import Any

from backend.config import config

PLANNER_PROMPT = """
You are Suzume's Phase 2 Task Planner.
Given a user goal and persistent memories, produce a short ordered JSON plan of concrete steps.
Format:
{
  "steps": [
    { "title": "Brief human step title", "tool_name": "inspect_project | search_files | read_document | write_file | run_terminal | detect_windows | save_memory | run_powershell", "arguments": {} }
  ]
}
""".strip()


class TaskPlanner:
    def create_plan(self, goal: str, memory_context: str) -> list[dict[str, Any]]:
        if not config.openai_api_key:
            raise RuntimeError("OPENAI_API_KEY is not configured in backend/.env.")

        from openai import OpenAI

        client = OpenAI(api_key=config.openai_api_key)
        completion = client.chat.completions.create(
            model=config.openai_model,
            response_format={"type": "json_object"},
            messages=[
                {"role": "system", "content": PLANNER_PROMPT},
                {"role": "user", "content": f"Memories:\n{memory_context}\n\nGoal: {goal}"},
            ],
        )
        raw = completion.choices[0].message.content or "{}"
        parsed = json.loads(raw)
        steps = parsed.get("steps", [])
        return [s for s in steps if isinstance(s, dict) and s.get("title")]
