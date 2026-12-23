# Goal Tools

Keep deadline validation in packages/core/goal.mjs, durable transitions in state.mjs and host response formats in hook.mjs. MCP and the CLI share the store. OpenCode and Cordis own their native goals. Keep generated dist files out of source control.

Run npm test, npm run build, the packaged adapter tests in CI and npm pack --dry-run before proposing a release.

## Code Review Rules

For @codex review, prioritize these regressions.

- Stop must fail open on missing, malformed or locked state, expired budgets and stagnation. A damaged file must never trap the terminal. Never revive a cancelled goal.
- Serialize state transitions and publish files by same-directory atomic rename. Preserve unrelated configuration and back up existing files before setup changes.
- Treat paths, objectives, transcripts and MCP arguments as untrusted data. Check Windows and POSIX quoting, spaces and metacharacters. Only a trusted CLI or environment can provide an executable verifier.
- Preserve stdout for protocol messages. Bound subprocesses, release stdin on EOF and dispose native timers.
- Keep zero third-party npm runtime dependencies and require no paid review API key.
