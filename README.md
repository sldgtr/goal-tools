# Goal Tools

[![CI](https://github.com/sldgtr/goal-tools/actions/workflows/ci.yml/badge.svg)](https://github.com/sldgtr/goal-tools/actions/workflows/ci.yml)

[简体中文](README.zh-CN.md) · Node.js 20+ · MIT · Zero runtime dependencies

Keep an agent working toward an explicit goal. If it tries to finish repeatedly without recording progress, let it stop. Checkpoints survive restarts and supported hosts can restore context after compaction.

![Goal Tools stop-hook continuation and stagnation circuit breaker demo](./assets/demo.gif)

## Run from source with Node.js 20+ (no npm install required)

~~~sh
git clone --depth 1 https://github.com/sldgtr/goal-tools.git
cd goal-tools
node bin/goal-tools.mjs --help
~~~

## Quick start

Switch to your trusted target project root. Replace the quoted path with the absolute CLI path in your clone. Review the first command’s preview before applying. Replace all with one agent name for a smaller install.

```sh
node "/path/to/goal-tools/bin/goal-tools.mjs" setup --agent all
node "/path/to/goal-tools/bin/goal-tools.mjs" setup --agent all --apply
node "/path/to/goal-tools/bin/goal-tools.mjs" set "Fix the failing parser test" --max-minutes 30 --max-rounds 10
```

Restart the client, review hook permissions, enable MCP and ask for goal_status. MCP and hooks run local source without fetching Goal Tools from npm. Keep Node.js 20+ on the client’s PATH. Settings are machine-specific. Uninstall before moving the clone or Node executable, then rerun setup. For standalone plugins run `npm run build` and load from dist/.

npm publication is on hold. `server.json.example` is a future MCP registry submission template. Do not import it as client configuration.

| Agent | Setup target | Continuation and recovery |
| --- | --- | --- |
| Codex | `codex` | Stop, isolated SubagentStop, compact/resume context, MCP and skill |
| Claude Code | `claude` | Stop, compact/resume context, MCP and skill |
| Cursor | `cursor` | Completed stop follow-up, MCP and rule |
| Gemini CLI / Antigravity | `gemini`, `antigravity` | Gemini AfterAgent retry, SessionStart and skill. Antigravity CLI gets MCP only |
| Windsurf | `windsurf` | MCP and rules. Import the project snippet into Cascade or use global setup |
| Cline / Roo Code | `cline`, `roo` | MCP and rules. Import the Cline snippet in the extension. Global Cline targets its CLI |
| OpenCode | `opencode` | Native plugin for hosts exposing /goal and ctx.tool.transform |
| DeepSeek Harness | `dsh` | Stages a Cordis plugin. Enable it in the target profile |

Project scope is the default. `--global` uses home paths, including ~/.codex/config.toml. Project-only rules and Roo settings in a home directory may need importing in the host. Run `setup --agent all --uninstall --apply` in the same scope to restore originals. Existing files get timestamped .bak copies. Keep adjacent .goal-tools-install receipts. Setup refuses conflicts, invalid JSON and changes made since installation. Review those files manually. A multi-file install can partially succeed on an I/O failure.

## What stops the loop?

The workspace store counts consecutive stop attempts. With `--max-stagnant-stops 3`, two attempts request more work. The third pauses the goal and releases the terminal. Only a new, distinct checkpoint progress string resets this counter during work. A checkpoint or a blocked stop costs one round. Set a hard round limit too, since a model can reword progress. Missing, locked or invalid state allows exit. Hooks cannot interrupt a running tool.

`--ends-at` accepts an ISO timestamp with timezone instead of minutes, up to seven days ahead. Expiry clears the goal unless you select `--on-deadline pause`. Time is checked on calls and hooks. Pause cancels the deadline. Resume resets stagnation and retains consumed rounds. Use `status`, `pause`, `resume`, `complete`, `clear` or `doctor` after the quoted CLI path. Doctor checks local state and lock access.

For a deterministic gate, pass `--verify-cmd "npm test"` to both `set` and `complete`, or supply `GOAL_VERIFY_CMD` in the trusted CLI/MCP environment. Only a matching command with exit code zero permits completion. The store saves a digest. The shell timeout is 30 seconds. Never enable a verifier for untrusted code. See [Security](SECURITY.md).

## Integration notes

- `node bin/goal-tools.mjs mcp` serves stdio from the checkout. Call goal_set, goal_status, goal_checkpoint (progress and optional evidence), goal_pause, goal_resume, goal_complete or goal_clear. Do not pass session_id for the shared workspace goal. Use the same GOAL_WORKSPACE and GOAL_SESSION_ID in CLI, server and hook for isolation. Codex subagents only affect goals keyed by their agent_id. Compact recovery includes the latest five checkpoints.
- Keep plaintext .goal-tools/ out of Git. If state.json.lock remains after a crash, confirm no writer is active before removing the empty lock directory.
- Use either setup or the standalone Codex/Claude plugin, to avoid duplicate hooks. Standalone Claude uses the session ID from its skill. Native OpenCode and DSH goals are separate from the CLI store. Their hosts control continuation, and deadline timers disappear on unload. Enable the [DSH bundle](adapters/dsh/README.en.md) from .dsh/plugins/dsh-goal-tools with the native goal service enabled.
- Run `npm test`, `npm run build` and `npm pack --dry-run` for local checks. Native hosts are mocked in tests.
