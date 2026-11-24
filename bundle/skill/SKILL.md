---
name: plugin-vitals
description: 本地 DSH 插件运营：每月体检一次，按评分与建议决定停用/替换/更新；也可以随时查某个插件的成本、用量与版本。需要看插件绩效、工具面开销或维护状态时加载。
---

# 插件运营剧本（插件管家）

> 目标：每个月花 10 分钟，把「贵而不用」的插件清掉、把「该更新」的插件更新掉，
> 并且让每一次判断都留下可复查的证据。**插件管家只出建议，动手的是你。**

## 每月体检（5 步）

1. **全景**：`plugin_ops` → `{"action":"scan"}`。看三件事：
   - 等级 D 的插件有哪些；
   - `工具面 token/请求` 与上期比是涨还是降；
   - 采集告警（安全扫描失败、会话日志读不到会在这里说）。

2. **优先看安全**：`{"action":"verdict"}`。`P0_SECURITY` 一律先人工确认：
   - 真问题 → 向用户建议停用（附红线条目与代码位置）；
   - 误报 → 让用户确认后写进 `$DSH_HOME/storages/plugin-vitals/config.json` 的
     `security.overrides`（键=插件名，值=人工判定分），下个月就不会再顶红。

3. **看贵而不用**：`{"action":"cost"}` 对齐 `{"action":"usage"}`。
   `DISABLE_CANDIDATE` / `REPLACE_CANDIDATE` 的插件，先在 `usage` 里确认窗口内确实 0 调用，
   再向用户提「停用」或「换替代品」两类选项（各自说清代价）。

4. **看维护**：`{"action":"market"}`。`UPDATE_AVAILABLE` 只提示，不代更新；
   若某插件上次更新失败过（`UPDATE_FAILED`），先查 `operations.jsonl` 的退出码再建议重试。

5. **留档**：`{"action":"report"}` 写月报，然后把结论摘要发给用户：
   - 本期建议了几件事、用户批了哪些；
   - 改动之后工具面 token 的变化（下次 scan 对比）。

## 单个插件排查

`{"action":"explain","plugin":"<包名>"}` 会给出五个维度的分数、依据（band、调用次数、token、失败次数、发布时间）
和当前建议码。回答用户「为什么它是 D」时引用这些数字，不要凭印象。

## 纪律

- **只读**：不要用 `plugin_manager` 或改 profile 文件来「顺手修好」。启停与升级必须用户明确批准后执行。
- **不自评**：本插件的 `self` 行不参与排名，也不要拿它当「新插件该有的分数」的参照。
- **不猜**：拿不到的维度（比如没装 trust-check）显示「未测」；不要用推断值填分。
- **窗口一致**：比较两期分数时确认 `windowDays` 相同（默认 30 天）。

## 数据位置

- 状态：`$DSH_HOME/storages/plugin-vitals/state.json`
- 历史：同目录 `history.json`（每次 scan 追加一条，保留最近 120 条）
- 月报：同目录 `reports/YYYY-MM.md`
- 覆盖配置：同目录 `config.json`
