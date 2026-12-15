# DSH Goal Tools

[中文](README.md) · MIT

A native Cordis plugin for DeepSeek Harness. Use the standalone package or build the universal checkout with `node scripts/package-adapters.mjs` and use `dist/dsh`. Run `npm pack` in the complete plugin directory. Install the tarball with your local plugin manager or run `npm install /path/to/dsh-goal-tools-1.0.0.tgz` in the target profile package directory. Enable the bundled `cordis.patch.yml` and reload the profile. Custom profiles need `@deepseek-ai/dsh-goal`, agents and tools enabled. Check registration with `goal_status`.

Call `goal_set` with e.g. `{"objective":"Verify import tests","max_rounds":6,"max_minutes":30,"on_deadline":"pause"}`. Use a timezone-qualified ISO ends_at in place of max_minutes if preferred. Deadlines are limited to seven days and default to clear. Editing an active goal preserves consumed rounds. Paused, blocked, complete or exhausted goals are cleared and recreated. If creation fails after clearing, set a new goal.

Use `goal_pause`, `goal_resume`, `goal_complete` and `goal_clear` for native transitions. These cancel timers. DSH owns persisted goals and rounds. Timers are in memory and check goal ID and revision before acting. Restart, unload, a stale agent or an external edit invalidates a timer. Run `node --test` for mock host tests.
