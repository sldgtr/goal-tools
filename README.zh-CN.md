# Goal Tools

[![CI](https://github.com/sldgtr/goal-tools/actions/workflows/ci.yml/badge.svg)](https://github.com/sldgtr/goal-tools/actions/workflows/ci.yml)

[English](README.md) · Node.js 20+ · MIT · 零运行时依赖

给编程助手设一个明确目标。它提前收工时，钩子可以要求继续。连续几次没有新进展，就暂停目标、放行退出。检查点会保存在本地，支持上下文压缩的客户端还可以在压缩后找回进度。

![Goal Tools 续跑钩子与空转熔断实录演示](./assets/demo.gif)

## 从源码试用（Node.js 20 以上，无需安装依赖）

~~~sh
git clone --depth 1 https://github.com/sldgtr/goal-tools.git
cd goal-tools
node bin/goal-tools.mjs --help
~~~

## 快速上手

切换到可信的目标项目根目录，把下方路径换成刚克隆的 CLI 绝对路径，保留引号。第一条只预览，确认后再执行第二条。只用一个客户端时，把 all 换成下表的安装参数。

```sh
node "/path/to/goal-tools/bin/goal-tools.mjs" setup --agent all
node "/path/to/goal-tools/bin/goal-tools.mjs" setup --agent all --apply
node "/path/to/goal-tools/bin/goal-tools.mjs" set "修复解析器测试失败" --max-minutes 30 --max-rounds 10
```

重启客户端，审核钩子并启用 MCP，然后让助手读取 goal_status。MCP 和钩子直接运行本地源码，无需从 npm 下载 Goal Tools。请确保客户端能在 PATH 中找到 Node.js 20+。配置与本机路径绑定，移动源码或更换 Node 路径前请先卸载，之后重新安装。执行 `npm run build` 可在 dist 下生成独立插件。

npm 发布暂缓。`server.json.example` 仅供将来注册 MCP 服务时参考，请勿作为客户端配置导入。

| 客户端 | 安装参数 | 续跑与恢复能力 |
| --- | --- | --- |
| Codex | codex | Stop、独立子代理目标、压缩及恢复时注入进度、MCP 和技能 |
| Claude Code | claude | Stop、压缩及恢复时注入进度、MCP 和技能 |
| Cursor | cursor | 正常结束时发出后续消息、MCP 和规则 |
| Gemini CLI / Antigravity | gemini、antigravity | Gemini 支持 AfterAgent 重试、会话恢复和技能，Antigravity CLI 接入 MCP |
| Windsurf | windsurf | MCP 和规则，项目配置片段需导入 Cascade，也可全局安装 |
| Cline / Roo Code | cline、roo | MCP 和规则，Cline 扩展需导入片段，全局配置面向 Cline CLI |
| OpenCode | opencode | 原生插件，宿主需要提供 /goal 和 ctx.tool.transform |
| DeepSeek Harness | dsh | 生成 Cordis 插件，需在目标配置中启用 |

默认写入项目，指定 `--global` 才会写入用户目录，包括 ~/.codex/config.toml。部分客户端只在项目内识别规则和 Roo 配置，放在主目录时可能需要手工导入。用相同范围执行 `setup --agent all --uninstall --apply` 可还原。已有文件会先生成带时间戳的 .bak 备份，请保留同目录的 .goal-tools-install 安装记录。遇到冲突、无效 JSON 或安装后又被修改的文件会停止，避免覆盖手改内容。多文件写入遇到磁盘故障时可能只完成一部分。

## 什么时候放行

默认 `--max-stagnant-stops 3`。连续两次要求续跑后，第三次仍无新检查点就暂停并放行。只有未出现过的进展文本才会重置连续次数。每次检查点和实际拦截各消耗一轮。模型可能改写同一条进展，建议同时设置总轮数。状态缺失、损坏或锁异常时放行。钩子无法中断正在执行的工具。

`--ends-at` 可代替分钟数，使用带时区的 ISO 时间，最长七天。到期默认清除，也可指定 `--on-deadline pause`。每次调用工具或触发钩子时检查时间。手动暂停取消期限，恢复时清零空转次数，保留已消耗轮数。终端支持 status、pause、resume、complete、clear 和 doctor，doctor 检查状态与锁能否正常访问。

需要命令验收时，在 set 和 complete 两次都传入 `--verify-cmd "npm test"`，或在可信的终端及 MCP 环境设置 GOAL_VERIFY_CMD。状态只记录摘要，命令匹配且退出码为零才能完成。命令解释器限时 30 秒，仅用于可信代码。详见[安全说明](SECURITY.md)。

## 接入细节

- 在源码目录运行 `node bin/goal-tools.mjs mcp` 可启动标准输入输出服务。MCP 支持 goal_set、goal_status、goal_checkpoint、goal_pause、goal_resume、goal_complete、goal_clear。检查点传 progress 和可选的 evidence。共享目标请省略 session_id。需要隔离时，在终端、服务和钩子中设置相同的 GOAL_WORKSPACE 和 GOAL_SESSION_ID。Codex 子代理只检查以自身 agent_id 命名的目标。压缩后恢复最近五条检查点。
- .goal-tools/ 保存明文状态，请勿提交。崩溃后若残留 state.json.lock，先确认没有写入进程，再移除空锁目录。
- 独立插件和直接安装二选一，避免重复触发。独立 Claude 插件使用技能传入的会话编号。OpenCode 与 DSH 的原生目标独立于终端状态，宿主决定续跑，卸载后内存计时器失效。DSH 需要启用原生目标服务，再按[插件说明](adapters/dsh/README.md)加载 .dsh/plugins/dsh-goal-tools。
- 本地验证运行 `npm test`、`npm run build` 和 `npm pack --dry-run`。原生客户端测试使用模拟宿主。
