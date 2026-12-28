"""Freehand's own Harbor adapter, as evals/run runs it (specs/SPEC-2026-12-06-freehand-crossover.md).

Two changes, nothing else:
- It declares the reasoning_effort capability, which Harbor (0.27 and 0.28) checks before a run and Freehand's adapter
  (written for Harbor 0.22, unchanged from 0.1.2 to 0.1.5) doesn't declare, so `--ak reasoning_effort=...` would be
  refused.
- It puts the workspace's AGENTS.md (or CLAUDE.md) in the first message, in the block Freehand's command-line tool
  uses in a trusted folder, since its Harbor runtime leaves it out and pi loads it itself.
"""

from __future__ import annotations

from harbor.agents.capabilities import AgentCapabilities
from freehand.integrations.harbor import FreehandAgent as _FreehandAgent

WORKDIR = "/app"
PROJECT_FILES = ("AGENTS.md", "CLAUDE.md")
MAX_CHARS = 40000  # as freehand.session.context_block


class FreehandAgent(_FreehandAgent):
    capabilities = AgentCapabilities(**{**_FreehandAgent.capabilities.model_dump(), "reasoning_effort": True})

    async def run(self, instruction, environment, context):
        for name in PROJECT_FILES:
            path = f"{WORKDIR}/{name}"
            r = await environment.exec(f"cat {path}")
            if r.return_code == 0 and (r.stdout or "").strip():
                text = r.stdout
                if len(text) > MAX_CHARS:
                    text = text[:MAX_CHARS] + f"\n…[truncated; full file: {path}]"
                instruction = f'<project_instructions path="{path}">\n{text.strip()}\n</project_instructions>\n\n{instruction}'
                break
        return await super().run(instruction, environment, context)
