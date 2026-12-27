# DSH 目标工具

[English](README.en.md) · MIT

这是 DeepSeek Harness 的原生 Cordis 插件。目标和轮次由宿主保存，插件提供六个模型工具和进程内计时器。

使用独立包，或在通用仓库运行 `node scripts/package-adapters.mjs` 后使用 `dist/dsh`。在完整插件目录运行 `npm pack`，将生成的 tgz 通过本地插件管理器安装，或在目标配置的包目录运行 `npm install /path/to/dsh-goal-tools-1.0.0.tgz`。启用包声明的 `cordis.patch.yml` 并重载配置。自定义配置需启用 `@deepseek-ai/dsh-goal`、agents 和 tools 服务。调用 `goal_status` 检查是否加载。

```json
{"objective":"修复导入并通过回归测试","max_rounds":6,"max_minutes":30,"on_deadline":"pause"}
```

用上述参数调用 `goal_set`。也可将 max_minutes 换成带时区的 ISO 时间 ends_at，期限不超过七天。默认到期清除。活动目标原地编辑，保留已用轮次，max_rounds 必须大于已用轮次。已完成的目标由宿主直接创建新目标替换。暂停或阻塞时保留原目标，可用 goal_resume 继续。只有确定要放弃原目标时才先调用 goal_clear 再调用 goal_set，清除后创建失败无法恢复。

`goal_pause` 暂停，`goal_resume` 恢复，`goal_complete` 完成，`goal_clear` 清除。手动操作会撤销计时器。到期前核对目标 ID 和版本，避免操作已替换的目标。宿主重启、插件卸载、智能体失效或外部编辑都会使原期限失效。用 `node --test` 运行模拟宿主测试。
