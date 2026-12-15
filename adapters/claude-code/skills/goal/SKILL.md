---
name: goal
description: Set, inspect or stop an explicit goal for this Claude Code session.
---
For all goal-tools calls use session_id "${CLAUDE_SESSION_ID}". Read goal_status first.
Set a measurable objective only when requested. Prefer a finite max_rounds and a deadline.
The Stop hook consumes a round on each continuation. Manual checkpoints also consume rounds.
Call goal_complete after verifying evidence, goal_pause on blockers and goal_clear on cancellation.
Never reset a cap automatically or override a user's stop request.
