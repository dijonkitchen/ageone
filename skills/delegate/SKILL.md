---
name: delegate
description: How to hand a task to another agent and which model to give it. Use before starting a subagent or worker, or when asked to delegate.
---

# Delegate

1. Hand off only work with a clear finish and a check you can run, and put both in the brief with everything else the worker needs: it can't see your conversation.
2. Name the model, or the worker may inherit yours.
   Use the `default` role in [`harness/models.json`](../../harness/models.json), or `cheap` for lookups and small edits.
   Don't pick a stronger one because the task looks hard: models guess that badly.
3. Run the check yourself; a worker saying it passed isn't a check.
4. After two failed checks, start a new worker one role up (`cheap`, `default`, `frontier`), from where the first one started.
5. Start on `frontier` only when the user asks for it, or when a mistake can't be undone.

If your harness can't run those models, use its own smallest, everyday, and strongest ones.
pi has no subagents: start a worker from the shell ([harness](../../harness/README.md#use)).

Why, and when to delete this skill: [Model Roles](../../docs/decisions/2026-12-24-model-roles.md#which-role-a-worker-gets).
