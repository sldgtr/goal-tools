---
name: goal
description: Track an explicitly requested durable goal across Codex turns using goal-tools.
---
Read goal_status first. Use the same session_id on every call, especially when sharing a workspace.
Set only on explicit request. Include a measurable objective and respect the user's limits.
Before each step check status. Record progress and evidence with goal_checkpoint after each milestone.
Complete only after verification. Stop when paused, cleared, capped or complete. Pause on blockers.
This MCP server cannot intercept stopping or launch a new turn. Report remaining work honestly.
