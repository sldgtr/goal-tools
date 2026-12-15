# Goal Tools

A session goal toolkit for OpenCode, Codex, Claude Code and DeepSeek Harness (DSH). Node.js 20+, MIT. No npm dependencies. [中文安装说明](#中文安装说明)

Run `node scripts/package-adapters.mjs` from this checkout. Install **one complete directory** from `dist/` per client. Source adapters share `packages/core/` and cannot be copied alone. Run `node --test` to check the implementation.

### OpenCode
Use a version exposing `ctx.tool.transform` and the built-in `/goal` command. Put the absolute file URL of `dist/opencode/index.mjs` in the `plugin` array of your OpenCode configuration, e.g. `{"plugin":["file:///path/to/dist/opencode/index.mjs"]}`. Reload and call `goal_status`. The native judge owns continuation and completion. Deadline actions require an exact objective match in the English “Goal active” status. Manual replacement with identical text is indistinguishable.

### Codex
Merge `dist/codex/config.toml.example` into `~/.codex/config.toml`, adjusting the absolute server path and project working directory. Copy `dist/codex/SKILL.md` to `.agents/skills/goal/SKILL.md` in the project or add its instructions to `AGENTS.md`. Restart the session and invoke the goal skill.

The stdio MCP server stores goals, evidence and deadlines across turns. **This integration has no client-side Stop hook.** It cannot initiate a turn or interrupt a running command. Check `goal_status` before work and record `goal_checkpoint` with string `progress` and optional string `evidence` after milestones. Each checkpoint consumes a round. Use a distinct stable `session_id` per conversation. Fallback order is GOAL_SESSION_ID, CODEX_THREAD_ID, then a shared “default” within the workspace.

### Claude Code
Run `claude --plugin-dir "/absolute/path/to/dist/claude-code"` from the project. Invoke `/goal-tools:goal` with your objective. Keep Node on PATH. The skill passes the current Claude session ID to the MCP server. If CLAUDE_SESSION_ID is exported, it takes precedence. The server and Stop hook must use the same project root (CLAUDE_PROJECT_DIR, then GOAL_WORKSPACE, then working directory).

The Node Stop hook blocks exit while active, including repeated Stop events. Each block consumes one round. A cap of two allows two continuation requests, then pauses at the next Stop. Explicit checkpoints also count. Use a finite limit to prevent indefinite continuation. Missing or unreadable state allows exit. No bash or jq script is required.

### DSH
Install `dist/dsh` as described in the [native plugin guide](adapters/dsh/README.en.md). The Cordis adapter delegates to the host GoalService and uses the live agent revision. The host controls goal rounds.

### Contracts and storage
All adapters expose `goal_set`, `goal_status`, `goal_pause`, `goal_resume`, `goal_clear`. DSH and MCP also expose `goal_complete`. Only MCP exposes `goal_checkpoint`.

Example arguments to `goal_set`

```json
{"objective":"Fix the parser and verify the regression suite","max_minutes":30,"on_deadline":"pause","max_rounds":8}
```

Omit max_rounds on OpenCode. Use 1–4000 characters and at most one deadline, either a positive number of minutes or an ISO ends_at timestamp with timezone, within seven days. Default expiry clears the goal. Manual pause cancels the deadline. Resume does not reinstate it. Set again to renew a cap or deadline.

OpenCode and DSH timers live in memory and are lost on plugin unload. MCP checks time at tool calls and Claude Stop events. MCP writes plaintext `.goal-tools/state.json` atomically under the workspace. Keep this directory out of version control and store no secrets in objectives or evidence. If a forced termination leaves `state.json.lock`, confirm no writer is running before removing the empty lock directory.

## 中文安装说明

需要 Node.js 20 或更高版本，无需安装 npm 依赖。在仓库根目录运行 `node scripts/package-adapters.mjs`，再按客户端选用 `dist/` 下的完整子目录。源码依赖共享核心，单独复制源码适配器会缺文件。

- **OpenCode** 在配置的 `plugin` 数组加入 `dist/opencode/index.mjs` 的绝对文件 URL，重载后调用 `goal_status`。需要宿主提供原生 `/goal` 和工具注册接口。宿主负责续跑和判定完成。到期前会核对英文状态及完整目标，同文案手动替换无法区分。
- **Codex** 把 `dist/codex/config.toml.example` 合并到 `~/.codex/config.toml`，改好服务器绝对路径和项目工作目录。将同目录的 `SKILL.md` 放到项目的 `.agents/skills/goal/SKILL.md`，也可把执行规则写入 `AGENTS.md`。重开会话后使用 goal 技能。此接入没有客户端 Stop 钩子，MCP 只负责跨轮保存目标、证据与期限，不能自行发起下一轮。每次工作前调用 `goal_status`，每个里程碑用 `goal_checkpoint` 提交进展和证据。每次检查点计一轮。建议每个会话固定传不同的 `session_id`，否则按 GOAL_SESSION_ID、CODEX_THREAD_ID、工作区共享 default 的顺序取值。
- **Claude Code** 在项目中运行 `claude --plugin-dir "打包后 claude-code 目录的绝对路径"`，用 `/goal-tools:goal` 设置目标。技能会传入会话 ID，服务与钩子应使用相同的项目根目录。Node Stop 钩子每阻止一次退出计一轮，重复触发也计数。手动检查点也占轮数。达到上限、暂停、清除、完成或到期时放行。状态不可读时放行。建议明确设置轮数上限。
- **DSH** 按[原生插件说明](adapters/dsh/README.md)安装 `dist/dsh`。原生 GoalService 负责目标、版本和轮次。

设置示例见上方 JSON，OpenCode 需去掉 max_rounds。目标为 1 至 4000 个字符，期限在七天内，带时区的 ends_at 和 max_minutes 二选一。到期默认清除，也可选 pause。主动暂停会撤销期限，恢复后需另设期限。OpenCode 和 DSH 的计时器随插件卸载失效。MCP 在工具调用时检查到期，Claude 在停止时也检查。状态以明文保存在工作区 `.goal-tools/state.json`，请忽略该目录，目标和证据中不要写入敏感信息。异常终止后如残留空锁目录 `state.json.lock`，确认没有写入进程后再移除。
