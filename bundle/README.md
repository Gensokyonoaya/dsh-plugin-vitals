# 插件管家（dsh-plugin-vitals）

> 本地 DSH 插件的运营助手：把「装了哪些插件、各自多贵、值不值得留」变成一张随时可查的表。
> 只读采集、只给建议；启停、卸载、改配置全部由你手动执行。
>
> **Internal tooling — not published to npm.** 0.2.0 起按内部工具打磨：先在自己的 profile 上跑稳，
> 再考虑对外发布。

## 它解决什么问题

DSH 每发一次请求，都会把**所有已注册工具的 schema** 塞进上下文。插件装多了，这笔开销会悄悄吃掉
几千甚至上万 token —— 而哪个插件贡献了多少、上次用到是什么时候，平时根本看不见。

插件管家把这些事实拼在一起：

| 维度 | 权重 | 数据来源 |
| --- | --- | --- |
| 安全 | 25 | `dsh-trust-check` 静态扫描（band + 红线），支持人工回填已核实的误报 |
| 效益 | 30 | 会话日志里近 30 天的真实工具调用次数 |
| 成本 | 25 | 会话 `request/header` 里每个工具 schema 的字节数 ÷ 4.45 |
| 可靠 | 10 | 工具调用失败率 + 安装/更新失败记录 |
| 维护 | 10 | npm 最近发布时间、落后 minor 数 |

分数 → 等级（A≥80 / B≥65 / C≥50 / D<50）→ 建议码（安全红线、停用候选、替换候选、观察、有更新、更新失败）。

## 怎么用

- 面板：侧栏「插件管家」（只读四块：概览 / 评分表 / 趋势 / 建议）
- 命令：`/plugin-ops`（`status`、`scan`、`cost`、`usage`、`market`、`verdict`、`explain <插件名>`）
- 工具：`plugin_ops`，`action` 取 `status|scan|evaluate|cost|usage|market|report|explain|verdict`；
  `scan`/`evaluate` 默认**后台扫描**并立即返回进度（冷启动要跑 ~90 秒的安全扫描），要阻塞等结果加 `wait:true`
- 月报：`plugin_ops action=report` 写 `$DSH_HOME/storages/plugin-vitals/reports/YYYY-MM.md`
- 剧本：随包提供 skill `plugin-vitals`，加载后按「每月一次体检」的流程走

## 权限面

| 能力 | 用途 | 可关闭 |
| --- | --- | --- |
| 读 `$DSH_HOME/sessions` | 统计调用次数/错误/活跃天数（隐私白名单，见仓库 `docs/DESIGN.md` §5） | `disabledCollectors: ["sessions"]` |
| 读 `$DSH_HOME/logs/plugin-operations` | 安装/更新失败记录 | `disabledCollectors: ["ops"]` |
| 读 profile 的 `package.json` / `cordis.patch.yml` | 已装清单与启停 | 无（核心功能） |
| 子进程跑 `dsh-trust-check` | 安全分 | `disabledCollectors: ["trust"]` |
| HTTPS 访问 npm registry（可选） | 版本落后与更新提示 | `market.catalogEnabled=false`，或 `disabledCollectors: ["market"]` |
| 写 `$DSH_HOME/storages/plugin-vitals/` | state/history/缓存/月报 | 无 |
| 本机 HTTP `GET /api/plugin-vitals/state` | 面板取数（需已认证 Peer） | 卸载即无 |

不读对话正文、不读凭据、不改任何插件配置；`/plugin-ops` 与 `plugin_ops` 都是只读。

## 数据与隐私

- 全部数据留在本机 `$DSH_HOME/storages/plugin-vitals/`：`state.json`、`history.json`、各类缓存、`reports/`。
- 唯一的外部请求是 npm 公共接口（版本/下载量/发布时间），可用 `config.json` 关掉。
- 安全扫描调用你已安装的 `dsh-trust-check` CLI；没装就记「未测」，不会假装通过。
  0.2.0 起结果按**内容指纹**（插件版本 + `cordis.patch.yml` mtime + 扫描器版本）永久复用，插件没变就不再跑 CLI。
- 会话日志只解析 `tool/call`、`tool/result`、`request/header` 三类记录；错误文本只取前 400 字符且不落盘。
  细节见仓库 `docs/DESIGN.md` §5「隐私与数据边界」。
- 面板路由 `GET /api/plugin-vitals/state` 走宿主连接鉴权；拿不到连接服务时 fail-closed 返回 503。

## 配置

默认值在包内 `defaults.json`；覆盖写在 `$DSH_HOME/storages/plugin-vitals/config.json`（深合并，数组整体替换）。
常用覆盖：

```json
{
  "weights": { "security": 20, "benefit": 35, "cost": 25, "reliability": 10, "maintenance": 10 },
  "security": { "overrides": { "billion-context": 90 } },
  "benefit": { "windowDays": 60, "normalize": false },
  "security": { "gate": { "enabled": true, "ceiling": "C" } },
  "history": { "staleMonths": 2 },
  "disabledCollectors": ["market"]
}
```

`benefit.normalize` 控制「调用次数」是否与「每个工具的调用密度」各占一半；关掉退回纯绝对量。
`security.gate` 决定「红线未核实」时是否把等级压到上限（默认 C）——压级不是判停用，只是要求人工看一眼。

`security.overrides` 是人工核实后的分数：静态扫描报红、但你已读代码确认是误报的插件写在这里，
避免它每个月都被顶成「安全红线」。

## 边界（0.2 明确不做）

- 不启停、不卸载、不改任何插件配置 —— 只出建议。
- 不给自己评分（`self` 单列）。
- 只看当前 profile；`profile` 参数会被忽略并注明。
- 不监听工具注册事件（宿主暂无稳定接口），新插件需要下次扫描才出现。
- 不建定时任务：节奏由你（或 skill 剧本）触发。

## 安装

```bash
# 工作区内用官方安装器：目标为包里含 dsh.bundle.patch 的目录（绝对路径）
# plugin_manager action=install_bundle target=<绝对目录>
```

HMR 开启时重装同名包会报 `already-installed`，需先 `remove_bundle` 再 `install_bundle`。

MIT © 解天成

## 预算与冻结

- 软预算 `budget.latestTokens = 24000`（按窗口内在册交集的最宽一次请求计），超预算时 `verdict` 顶部给出「一进一出」提示；
- 存在未核实 P0 红线时，`state.admission.blockReasons` 记 `p0-unverified`，安装新插件前应先核实；
- 评分公式自 `0.4.0` 起冻结一个季度（`scoring.frozenSince`），改公式必须升 `scoring.formulaVersion`；
- 月报与 `status` 会打印本插件自身的工具面与 `client.js` 体积，防止治理工具自己膨胀。

## 缓存与「一期」（0.4.1）

- trust 缓存按包指纹：版本 + `package.json`/入口/patch 的 mtime + 扫描器版本。只有变动包会被重扫（`--dir --spec`），清单没变时 0 次 CLI；`refresh:true` 才强制全量。
- 一「期」由 `report` 结账：距上一条 period 不足 `history.cooldownDays`（默认 7 天）覆盖同一期，超过才新建。scan 只写 daily。
- 宿主重启后 `scan-progress.json` 的 pid 不匹配会被判 `aborted`，status/面板提示可重扫。
- `security.overrides` 默认为空（随包分发不含个人豁免）；组合「读凭据 + 联网」红线按 P0 处理。

## 面板与构建（0.4.5）

- 面板源码在 `src/client/**`（locale/styles/api/util + 5 个组件），`bundle/client.js` 由 `node build/client.mjs` 用 esbuild 打成单文件；**不要手改产物**。
- `node build/client.mjs --check` 校验产物 banner 摘要与 `bundle/locale/*.json` 是否和源码同步（CI 与 selfcheck 都跑）。
- 面板只读：停用/卸载命令与追问提示词只复制到剪贴板，由你把命令贴回对话执行。
- `bundle/client.js` 体积上限 32KB（宿主只加载单文件），源码仍受 20KB/文件约束。

0.4.6 起：概览是 4 格 KPI + 8px 预算条（主口径永远 `latestTokens`，第三方插件只作副口径）；分诊区只有「已拍板 / 停用候选 / 安全待核实」给停用与卸载命令，「观察 / 更新问题」只给追问提示词；健康表点行展开五维，筛选三态（全部 / 占工具面 / 需关注）；趋势点不足时自动改柱状。
