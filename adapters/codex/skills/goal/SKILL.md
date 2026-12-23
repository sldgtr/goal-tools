---
name: goal
description: Track an explicitly requested workspace goal with bounded continuation.
---
Read goal_status before work. Omit session_id for workspace hooks. Only set a goal when requested.
Use finite rounds and a deadline. Record distinct milestones and evidence with goal_checkpoint.
Call goal_complete after verification. Use goal_pause for blockers or cancellation.
Respect user stops, paused goals and exhausted budgets. Never reset limits automatically.
