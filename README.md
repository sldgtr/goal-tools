# t3-goal-tools

[English](#english) | [中文](#中文)

---

## English

A small OpenCode plugin that gives the model tool-level control over OpenCode's native `/goal` loop. Normally only the user can type `/goal`; this plugin exposes the same capability as tools so an assistant can set, inspect, pause, resume, and clear the goal itself.

It deliberately does **not** implement a second goal loop or a separate goal store. Every tool delegates to the built-in `goal` command through `ctx.session.command`, so OpenCode's goal judge, continued turns, pause/resume/clear behavior, and T3 Code's goal indicator all keep working exactly as before.

### Features

- Model-callable goal control without copy-pasting `/goal ...` prompts.
- Easy reset: `goal_set` replaces the current goal; `goal_clear` removes it.
- Optional deadlines: `goal_set` accepts `ends_at` (ISO 8601) or `max_minutes`, and either clears or pauses the goal when the deadline passes.
- Deadline state is tracked per session and reported by `goal_status`.
- Backed entirely by the native goal loop; no extra state machine.

### Tools

| Tool | Description |
| --- | --- |
| `goal_set` | Set or replace the session's goal. Required: `objective` (max 4000 characters). Optional: `ends_at`, `max_minutes` (max 10080, i.e. 7 days), `on_deadline` (`clear` default, or `pause`). |
| `goal_status` | Read the current goal status, objective, rounds, reason, and any deadline scheduled by this plugin. |
| `goal_pause` | Pause the goal. Continued turns stop, but the objective is kept for `goal_resume`. |
| `goal_resume` | Resume a paused goal. |
| `goal_clear` | Clear the goal completely. This stops the loop and removes the objective. |

### Installation

The plugin is a user-level OpenCode plugin. Copy this directory to your OpenCode plugin directory:

```bash
# macOS / Linux
~/.config/opencode/plugin/t3-goal-tools/
```

```powershell
# Windows PowerShell
$env:USERPROFILE\.config\opencode\plugin\t3-goal-tools\
```

The installed directory should look like:

```text
t3-goal-tools/
  index.js
  package.json    # {"name":"t3-goal-tools","type":"module", ...}
```

After installation, OpenCode's file watcher reloads plugins automatically, and new sessions receive the tools. If an existing session has already cached its tool list, start a new session/thread or restart the provider session.

### Example Tool Call

When a task should continue until a condition is met, the model can call `goal_set` directly:

```json
{
  "objective": "Finish refactoring X; done when the test suite passes and the diff has been reviewed",
  "max_minutes": 60,
  "on_deadline": "pause"
}
```

When the deadline is reached, the plugin invokes the native `/goal clear` (default) or `/goal pause`. Native goal state events still update the goal indicator in T3 Code, and the deadline text is returned by `goal_status`.

### OpenCode Compatibility Notes

- Requires **OpenCode >= 2.2.5** with the native `goal` session command. It relies on `ctx.session.command({ sessionID, name: "goal", text })`, the `ctx.tool.transform` plugin API, and tool option `codemode: true`.
- The plugin reads goal status by sending a bare `/goal` and parsing the command's response/error text. If OpenCode changes those messages significantly, `goal_status` output may need adjustment.
- Deadline timers live in the OpenCode server process memory. If the server restarts, pending timers are lost; however, the native goal itself is paused on restart, so it cannot silently keep running without a timer.
- If the Permission mode in your client asks for approval when a new tool appears, the first call may prompt once. After approval, calls follow the session's normal policy.
- `objective` cannot be exactly `pause`, `resume`, or `clear`, because those words are reserved by the native command.

### Verification and Uninstall

- Syntax check: `node --check index.js` (the package is ESM via `"type": "module"`).
- Inspect OpenCode logs for `t3-goal-tools` or `loading plugin`:
  - macOS / Linux: `~/.local/share/opencode/log/opencode.log`
  - Windows: `$env:USERPROFILE\.local\share\opencode\log\opencode.log`
- Uninstall: delete the `t3-goal-tools` directory under `~/.config/opencode/plugin/`. The native `/goal` command is unaffected.

### License

MIT. See [LICENSE](LICENSE).

---

## 中文

给 OpenCode 加一组模型可调用的 `/goal` 控制工具。原本只有用户能手动输入 `/goal`，装了这个插件后，模型可以自己设置、查看、暂停、继续和清空 goal。

插件**不会**另起一套 goal 循环或单独保存状态：每个工具都通过 `ctx.session.command` 调用 OpenCode 自带的 `goal` 命令。因此 OpenCode 的 goal 评审器、续跑、暂停/继续/清空行为，以及 T3 Code 侧栏的 Goal 状态都保持不变。

### 功能特性

- 模型可以直接设置或替换 goal，不用再生成一段提示词让用户手动复制粘贴。
- 重置简单：`goal_set` 直接替换旧 goal，`goal_clear` 一键清空。
- 可选截止时间：`goal_set` 支持 `ends_at`（ISO 8601 时间）或 `max_minutes`（分钟），到点自动 clear 或 pause。
- 每个会话的 deadline 状态由插件记录，并在 `goal_status` 中返回。
- 底层完全复用原生 goal 循环，不引入多余状态。

### 工具

| 工具 | 说明 |
| --- | --- |
| `goal_set` | 设置或替换当前会话的 goal。必填 `objective`（最多 4000 字符）；可选 `ends_at`、`max_minutes`（最大 10080，即 7 天）和 `on_deadline`（默认 `clear`，可选 `pause`）。 |
| `goal_status` | 读取当前 goal 的状态、objective、rounds、reason，以及本插件记录的 deadline。 |
| `goal_pause` | 暂停 goal：停止继续运行回合，但保留 objective，可用 `goal_resume` 恢复。 |
| `goal_resume` | 继续一个已暂停的 goal。 |
| `goal_clear` | 彻底清空 goal，停止循环并移除 objective。 |

### 安装

这是一个 OpenCode 用户级插件。把本目录复制到 OpenCode 的插件目录：

```bash
# macOS / Linux
~/.config/opencode/plugin/t3-goal-tools/
```

```powershell
# Windows PowerShell
$env:USERPROFILE\.config\opencode\plugin\t3-goal-tools\
```

安装后的目录结构：

```text
t3-goal-tools/
  index.js
  package.json    # {"name":"t3-goal-tools","type":"module", ...}
```

安装后 OpenCode 的文件监视会自动重新加载插件，新会话会拿到这些工具。如果旧会话已经缓存了工具列表，请新开一个会话/线程，或重启 provider session。

### 调用示例

当任务需要“持续做到某个条件”时，模型应直接调用 `goal_set`，例如：

```json
{
  "objective": "把 X 重构完；完成证据是测试全绿且 diff 已检查",
  "max_minutes": 60,
  "on_deadline": "pause"
}
```

到期后插件会调用原生 `/goal clear`（默认）或 `/goal pause`。T3 Code 中的 Goal 状态仍会随原生事件更新，deadline 信息会出现在 `goal_status` 的返回文本里。

### OpenCode 兼容性说明

- 需要 **OpenCode >= 2.2.5**，并使用原生 `goal` 会话命令。插件依赖 `ctx.session.command({ sessionID, name: "goal", text })`、`ctx.tool.transform` 插件 API 以及工具的 `codemode: true` 选项。
- 插件通过发送不带参数的 `/goal` 并解析命令的返回/报错文本来读取 goal 状态。如果 OpenCode 大幅修改这些提示文本，`goal_status` 的输出可能需要同步调整。
- deadline 定时器保存在 OpenCode 服务进程内存中，服务重启后会丢失；不过原生 goal 在重启后本来就会暂停，所以不会出现“以为还在跑”的情况。
- 如果客户端权限模式要求确认新工具，第一次调用可能弹一次批准；批准后按会话策略执行。
- `objective` 不能恰好是 `pause`、`resume` 或 `clear`，这些词被原生命令保留。

### 验证与卸载

- 语法检查：`node --check index.js`（已通过 `"type": "module"` 声明为 ESM）。
- 查看 OpenCode 日志，搜索 `t3-goal-tools` 或 `loading plugin`：
  - macOS / Linux：`~/.local/share/opencode/log/opencode.log`
  - Windows：`$env:USERPROFILE\.local\share\opencode\log\opencode.log`
- 卸载：删除 `~/.config/opencode/plugin/` 下的 `t3-goal-tools` 整个目录即可，不影响原生 `/goal`。

### 许可证

MIT，详见 [LICENSE](LICENSE)。
