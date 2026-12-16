# 插件管家 · 设计（DESIGN）

> 0.4.7 起，本文与 `OPS.md` 是项目仅有的两篇设计/操作文档；01–09 旧文档已归档到
> `archive/2026-11/dsh-plugin-vitals-docs/`（原文可查，但以本文为准）。

## 1. 定位与边界

**回答三个问题**：装了什么？在花多少？该动谁？

- **只读**：插件不启停、不卸载、不改宿主配置。所有动作只输出「可复制的命令 + 追问提示词」，执行永远由用户在对话里确认。
- **单入口**：一个工具 `plugin_ops`（10 个 action）+ `/plugin-vitals` 命令 + 只读面板 + 自带 skill。
- **按 B 设计、按 A 交付**：内核按「插件治理基础设施」设计（可扩展采集器、外部 JSON 覆盖、冻结公式版本），但当前只作个人内部工具，不发布 npm。
- **self 单列**：`dsh-plugin-vitals` 自己不评分、不产建议，只报自身开销。

## 2. 架构

0.5.0 起按依赖方向分五层，`build/selfcheck.mjs` 会读 import 断言（白名单见 `LAYER_ALLOWED`：`contract → {app, domain}`、`app → 全部`、`ingest → {ingest, domain}`、`domain → domain`、`persist → persist`；跨层只能经 app 注入的端口）：

```
contract → app → { domain, ingest, persist }
```

```
host 半边（bundle/index.js 只做装配）
  contract/    对外接口：tool(plugin_ops 定义/渲染) · command(/plugin-vitals) · routes(宿主鉴权 GET，webServer auth:'required') · skill(SKILL.md)
  app/         编排：runtime（配置/路径/单飞/后台扫描/持久化）→ 给下层注入 io 与 configOf 端口
  domain/      纯逻辑，零 IO：score · dimensions · security · verdict · history · signals · cadence
               · format · tables · report · hints · versions · util
  ingest/      collectors/ 7 个采集器，目录自动发现，按 order 串行，失败隔离
    inventory 10  profile/package.json + 每个包的 cordis.patch.yml → 已装/启用/行 id
    sessions  20  会话日志（多帧 zstd）→ 调用/错误/活跃天/工具面 token（按码点估算）
    cost      30  工具归属 + 在册交集 → 每插件 token
    usage     40  按 owner 聚合调用与错误率
    market    50  npm registry + downloads（24h 缓存）
    ops       60  plugin-operations/operations.jsonl → 安装/更新失败
    trust     70  dsh-trust-check（按包指纹增量，7d/30d 兜底）
  persist/     磁盘：paths（含旧目录迁移）· store（原子写/WriteBlocked）· overrides（defaults ⊕ config.json）

client 半边（src/client → esbuild → bundle/client.js）
  index.js · components/{Overview,TriageCard,PluginTable,TrendBlock,FooterBar}
  locale.js(语言真源) · styles.js(CSS 类) · api.js · util.js
```

端口约定：采集器不 import `persist`，读写走注入的 `runtime.io`，配置走 `runtime.configOf()`；domain 不 import 其它层（`history` 的读写同样走 `runtime.io`）。这样采集器与评分都能用假端口单测。

构建：`node build/client.mjs`（banner 带 src 摘要）；`--check` 只比对不写盘，CI 用它拦「改了 src 忘记重建」。产物必须是单文件（宿主只加载 `exports["./client"]`）。

## 3. 数据与口径

### 落盘

| 文件 | 内容 | 生命周期 |
| --- | --- | --- |
| `state.json` | 最近一次采集结果（v2） | 6h，`force` 重算 |
| `history.json` | daily + period 账本（v4） | 120 daily / 200 period |
| `usage-cache.json` | 每会话文件的解析结果 | 按 mtime+size 复用；>90 天剔除 |
| `trust-cache.json` | 按包指纹的安全结论 | 指纹命中即 0 次 CLI |
| `market-cache.json` | npm 版本与发布时间 | 24h |
| `scan-progress.json` | 后台扫描进度（含 pid） | 成功后置 finishedAt |
| `config.json` | 用户覆盖（含人工回填、决策） | 用户维护 |
| `reports/YYYY-MM.md` | 月报（结账文档） | 每次 report 覆盖 |

### 四个 token 口径

| 字段 | 含义 | 用在哪 |
| --- | --- | --- |
| `latestTokens` | **最近一次请求**的工具面 | 顶部 KPI、趋势（现在每轮实付） |
| `headerTokens` | 窗口内**最宽一次**（在册交集） | 预算对比、历史峰值 |
| `toolTokens` | 各插件工具面之和（启用插件上限） | 评分排名（理论上限） |
| `staticTokens` | 技能描述折算（3.5 字符/token） | 成本并入、单独披露 |

**双口径契约**：顶部与趋势说「现在每轮实付」，排名说「启用插件的理论上限」；UI 与月报都必须同时给出，不允许只报一个。

### 工具归属（四级顺序）

1. 插件 `package.json` 声明 `dsh.tools` / `contributes.tools`（优先）；
2. `toolOwnership.rules` 名字前缀；
3. `toolOwnership.hostTools` 宿主内置清单（45 个）→ 归 `dsh`，不评分；
4. 其余进 `unattributed`，给出数量/token/最长公共前缀（≥2 个工具才算前缀）——这是「该补规则了」的信号。

**在册交集**：只有仍安装且**启用**的插件 + 宿主内置计入当前工具面；停用行与已卸载插件的历史 schema 只留在 `tools[]` 并标 `unregistered`。

## 4. 形态、透镜与建议

0.5.5 起**不再算跨物种总分**：横向先判形态（网关 / 护栏 / 知识 / 界面 / 执行），再按形态专属**透镜**给出 0–100 的绝对分，最后落健康态四档（阻断 / 待行动 / 观察 / 健康）。

五维（安全 / 效益 / 成本 / 可靠 / 维护）仍是透镜的输入；阈值全部在 `bundle/defaults.json`，可用 `config.json` 深合并覆盖。同形态内给名次，样本 ≥5 才给百分位；跨形态不排名。

### 安全（25）

优先级：**人工回填 > 扫描器连续分 > band 映射**（green100 / yellow65 / red30；未测 55）。

- 人工回填 `security.overrides[包名]` 支持数字或 `{score, note}`；defaults 里**必须为空**（随包分发，含个人豁免=供应链漏洞，selfcheck 会拦）。
- 缺陷型红线未核实 → `P0_SECURITY`，健康态直接落**阻断**（不再有等级上限机制）。
- **能力面**：红线全部是 `credential|network|literal ip|plaintext|http://|secret` 且不同时出现「凭据 + 联网」→ 视为能力声明，不压 P0，分值不低于 `capabilityOnlyFloor`(70)，单独给 `capability.level`（high/medium/low/unknown）。
- 同时出现「读凭据」与「联网/明文 http/字面 IP」→ 仍按缺陷处理（防止数据外泄型插件被自动放行）。

### 效益（30）

```
perTool = perToolTiers(calls / max(toolCount, 1))      # 0/1/3/10/30/100 → 20/45/60/75/88/100
active  = activeDayTiers(activeDays / windowDays)      # 0/0.1/0.25/0.4/0.6 → 20/60/75/88/100
value   = round(0.5 × perTool + 0.5 × active)
```

活跃天 = 当天至少 1 次工具调用（本地日期去重）。无工具面的插件该维度**不参与加权**（显示 `—`），不是记 60。`essential` 名单下限 70。

### 成本（25）

```
T = estimateTokens(工具 schema 文本) + staticTokens
estimateTokens: 每个 Unicode 码点分开算 —— ASCII 码点 / 4.45，非 ASCII（中文/emoji）码点 × 1.25
T ≤ 2000            : cost = 100 − T/2000 × 20        # 100→80
2000 < T < 6000     : cost = 80 − (T−2000)/4000 × 80  # 80→0
T ≥ 6000            : 0
```

不注册工具 → 成本 100 且 `noTools`（不是「未测 70」）；已停用 → 100 且 `disabled`。

### 可靠（10）

`clamp(base − 安装/更新失败次数 × 15, 40, 100)`；`base` 有调用时为 `100 × (1 − 工具错误率)`，零调用按未观测 50（不是满分）；失败来自 `operations.jsonl`（有 started 无 settled 或 exitCode≠0）；调用 <5 时标「样本少」。

### 维护（10）

最近发布 ≤30d→100、≤90d→85、≤180d→70、≤365d→50、更久→30；非 npm 来源 60；落后 ≥2 minor −10。

### 建议码（6 个，收敛后不再扩）

| 码 | 触发 | 动作 |
| --- | --- | --- |
| `P0_SECURITY` | 缺陷型红线未回填 | 先读代码，真问题停用 |
| `IDLE_EXPENSIVE` | 工具面 >1500 token 且 30 天调用 ≤3 | 占预算不用：停用/换轻量/写 essential |
| `UPDATE_ISSUE` | 有更新，或安装/更新失败 | 看退出码重试或回滚 |
| `DISABLE_CANDIDATE` | D 级且 0 调用 | 建议停用 |
| `DECIDED` | 在 `decisions.disableCandidates` | 已拍板，执行后复核 |
| `WATCH` | C/D 级且无其它码 | 观察 |

**优先级（不可反转）**：P0 / IDLE / DISABLE 先占位 → `DECIDED` 覆盖它们 → `WATCH` 只在零码时兜底。所以 IDLE 命中时不会再有 WATCH（`x/history.test.mjs` 与 `test/verdict.test.mjs` 双重锁定）。

宽限期：新装 30 天不判 D；`IDLE_EXPENSIVE` 只要求装机满 14 天。时间基准是**本机安装时间**（operations.jsonl 的 settled 记录 → 包目录 mtime），不是 npm 发布时间。

### 预算与准入

软预算 `budget.latestTokens = 24000`（超了不拦截，只给「一进一出」提示 + `state.admission.blockReasons`）；未核实的 P0 让新装被标记 `p0-unverified`。月报与 `status` 都打印这两项。

### 治理时钟与冻结

- `daily`：每次 scan/status 重新采集时写；`period`：`report` 结账时写，冷却期内（`history.cooldownDays = 7`）覆盖同一期。
- 连续性只看 `period`；`report` 即「一期」，不再用「月度/季度」两套词。
- `formulaVersion = '0.5.5'`、`frozenSince = '0.5.5'`：0.5.5 退役了旧五维总分（`score/grade` 不再存在），排序与建议改用 `lensScore` + 健康态，属结构性变更，故升 minor。
- `cadence`：`status`/面板显示「距上次结账 X 天（冷却 7 天）」，没有 period 时显示「尚未结账」。

### 双轴：形态（横）与供应组合（纵）

同一个「0 调用」在护栏插件和工具插件里含义相反，所以先判形态，再挑评分口径。

**横轴五形态**（两层判定：硬证据优先，名称/描述只做软证据兜底）：

1. `guardrail`：能力声明命中 policy/guard/safety/veto/shield（硬守卫证据），或名称/描述命中安全护栏词 —— 看「在不在岗」，零调用按未观测 50，被停用等于缺失。
2. `knowledge`：0 工具且带常驻技能描述、能力声明命中 memory/knowledge/recall/rag/notes/wiki，或名称/描述命中记忆/知识词 —— 成本看静态注入 token。**排在 ui 之前**：带面板的知识/技能插件同样要接受常驻 token 审计。
3. `gateway`：只认硬证据 —— 工具名以 `mcp__` 开头、包名含 mcp 网关词、能力里精确含 `mcp`/`gateway`、或 ≥2 个显式命名空间（`srv__tool` / `srv:tool`）。单下划线前缀（`git_status`）是业务动词，不算网关；普通业务词（office、manager）也不算。
4. `ui`：**不注册任何工具**、靠客户端交付（`clientBytes > 0` 或声明 `dsh.client`）—— 成本看客户端字节，不看模型 token。
5. `execution`：兜底 —— 看效益与**单次调用摊销**（`tokens / max(calls,1)`），零调用时成本摊销封顶 30。

用户可在 `config.tiers.byPlugin` 覆写形态与供应组合，覆写后 `formSource = 'override'`，报告与 `explain` 里会区分。

**透镜分 `lensScore`（0–100 绝对分）**：按形态加权的绝对分，不使用同组分位反推。网关也要看成本（`0.3 安全 + 0.3 可靠 + 0.2 子服务成本 + 0.2 维护`）——否则多工具网关会变成躲开成本审计的后门。同形态内另给 `peerRank`（恒有）与 `peerPercentile`（该形态 `≥ lenses.minPeers`，默认 5，才计算，否则 `null`）。0.5.5 起 `score` / `grade` 已退役，排序、建议与面板都只看 `lensScore` + 健康态。`explain` 会额外列出被更高优先级、人工拍板、宽限期或瓶颈豁免挡下的建议码及原因（`blockedReasons`）。

**纵轴 SRM**（工具只推断能由遥测证明的三档）：

- `strategic`：在 essential 名单，或调用占比 ≥ `tiers.strategicSpikePct`（25%）且 ≥ 50 次；
- `leverage`：占用 ≥ `tiers.leverMinTokens`（1500）token、占工具面 ≥ `tiers.leverTokenSharePct`（6%）且调用 < `tiers.strategicMinCalls`（50）次 —— 「贵，且没在跑」；护栏与网关不自动落 leverage；
- `routine`：其余默认（界面/执行）；
- `bottleneck`：**只认人工标注**（`config.tiers.byPlugin.<包名>.srm`）。低频刚需只有业务方知道，自动推断等于给僵尸插件发免死金牌。标注后豁免 `IDLE_EXPENSIVE` 与 `DISABLE_CANDIDATE`，但绝不豁免 `P0_SECURITY` 与 `UPDATE_ISSUE`。

**token 环比（`row.spike`）**：`tokens` 已包含 `staticTokens`（`trackedTokens(plugin)` 直接取 `plugin.tokens`），基线取过去 `tiers.baselineDays`（7）天 daily 里同一值的均值；基线 < `tiers.baselineMinTokens`（200）或没有历史时 `spike = null`（不拿 0 做分母、不让 40→55 这种抖动报警）；涨幅 ≥ `tiers.spikePct`（50%）标 `alarm`，`explain` 里会提示「明显上涨，确认是否为预期增长」。

**健康态**：由建议码与开关推出 `blocked / action / watch / healthy` —— 分数回答「好不好」，健康态回答「要不要动手」。

### 记录：三类 `record`

`plugin_ops action=record` 是唯一写入口，只写插件自己的 `$DSH_HOME/storages/plugin-vitals/config.json`：

| kind | value | 写入位置 | 说明 |
| --- | --- | --- | --- |
| `decision` | `disable` / `keep` | `decisions.disableCandidates` | 只是「已拍板停用」，不会自动卸载 |
| `security_override` | 0–100 | `security.overrides[名] = {score, note}` | `note` 必填，说明为什么这么判 |
| `classify` | `form:<五形态>` / `srm:<四组合>` | `tiers.byPlugin[名]` | 人工修正自动推断 |

校验只有三条（kind 白名单、插件存在、value 形态）；没有备份文件、没有二次确认口令、没有哈希校验——这是刻意的取舍：功能简单，易用优先于额外保障。

## 5. 关键参数

权重、分档、宽限期、预算等数字见 [PARAMS.md](PARAMS.md)（由 `bundle/defaults.json` 生成，CI 校验整篇一致）。

## 6. 隐私与数据边界

- 只读文件：`$DSH_HOME/sessions/**/session.v4.jsonl.zstd`、`profiles/*/package.json`、各包 `cordis.patch.yml`、`logs/plugin-operations/operations.jsonl`、`storages/dsh-context`（可选）。
- 会话日志预筛 `"type"` 后只解析 `tool/call`/`tool/result`/`request/header`；错误只取 `content[0].text` 前 400 字；**正文与参数不落事实、不进缓存、不进报告**。
- 网络只访问：`registry.npmjs.org`、`api.npmjs.org`（版本/下载量）；`dsh-trust-check` 子进程本地运行（`--dir`/`--spec`/`--profile`）。
- 凭据：不读 `~/.dsh/.credentials.yaml`；`build/publish.mjs`/`release.mjs` 从 `mcp_connector.json` 取 PAT，经环境变量交给静态 `build/git-askpass.sh`（文件内不含 token），不写 `.git/config`、不进命令行；`build/leak-scan.mjs` 也会扫描 `tmp/` 与 GitHub token 前缀。

## 7. UI（五区）

| 区 | 内容 | 关键交互 |
| --- | --- | --- |
| L1 健康卡 | 4 格 KPI（最近工具面/启用插件/30 天调用/健康分布）+ 6px 预算条 | 75–95% 暖黄、>100% 红 |
| L2 分诊卡 | 待办（含连续 N 期）+ stale 名单 + 6 码分组 | 复制停用/卸载命令、复制追问提示词 |
| L3 健康表 | 排序（透镜/工具面/调用）、筛选（全部/占工具面/需关注） | 行首 ▸/▾ 展开五维抽屉、`aria-expanded` |
| L4 趋势 | `latestTokens` 折线（单点居中、少点柱状）+ 三口径说明 | `role="img"` + 明细 title |
| L5 底栏 | 自身预算、结账节奏、告警折叠 | 默认 3 条 |

**按钮边界**：只有 `DECIDED`/`DISABLE_CANDIDATE`/`P0_SECURITY` 给停用+卸载命令；「观察/更新」只给追问提示词——避免误操作。已停用插件的 `disable` 为空，只给卸载。

**可访问性**：只用 `--dsw-alias-*` 主题 token、零硬编码色；`progressbar`/`alert`/`status`/`region` 有角色与 `aria-*`；行名与操作可键盘触发。

**体积策略**：客户端是浏览器本地代码，不消耗模型 token（模型只见 `plugin_ops` schema 378 + SKILL 描述）。闸门统一 **36KB**（ws-check / selfcheck / build 三处一致），只为防失控，不要求为字节数删功能。

**三次静默失效的防线**：0.4.1 图标消失（`factory` 抛错）、0.4.3 面板空白（渲染期缺常量）、0.4.4 火花线不可见（点太少）。现由「跑起来」的测试兜底：沙箱加载 + 渲染两遍 + 契约测试。

## 8. 明确不做

- 不启停/卸载/改宿主配置（0.5.0 只写自己的 `config.json` 账本）。
- 不发布 npm；不监听宿主工具注册事件（暂无公开接口）；不引入前端框架；不迁 TypeScript。
- 不做定时任务（节奏靠 `report` 与工具内提示）。
