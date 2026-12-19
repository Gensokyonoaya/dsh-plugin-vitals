# CHANGELOG

## 0.7.0（2026-12-19）

- 面板概览补 `toolTokens`（此前恒 0），文案改为「含自身与已停用」。
- 扫描轮询改静默（不再每 3 秒切换 loading/禁用按钮）；面板同一时刻只保留一个在途请求：手动刷新中止旧的，轮询撞上进行中跳过，卸载时中止。
- 「阻断」徽标补专属样式、「未测」用虚线；趋势跳过缺口径旧账本条目（契约给 `null`，不再补 0）并显示跳过条数；`refused` 文案改正并显示 `detail`，健康分布补 `unknown`。
- token 环比进面板（行内 `↑x%` 与抽屉整行）；准入门禁在预算条下列 P0/超预算与替换对象；建议分组可展开，已拍板行给撤销决策复制命令；概览补供应组合分布。
- 复制兜底：clipboard 失败退回 `execCommand`，再失败把命令文本摆出来；复位定时器清理并对状态区加 `aria-live`。
- 体检表加名字搜索、成本列右对齐、健康态不再重复 pill；行展开改为插件名内按钮（`aria-expanded/controls`）；趋势标记点改 HTML 覆盖层（不再被压成椭圆）并加读屏列表。
- 清 11 个未用词典键与 4 条未用 CSS；客户端体积闸门 36KB→40KB（`build/client.mjs`、`build/selfcheck.mjs`、`bundle/README.md`、`docs/DESIGN.md` 与 `tools/ws-check.mjs` 五处同步），产物 37,174 B。
- `leak-scan` 允许 `docs/OPS.md` 的审查归档目录引用旧包名（与 CHANGELOG 同理）。

## 0.6.1（2026-12-16）

- `report out` 收口：默认只允许写 `$DSH_HOME/storages/plugin-vitals/reports/*.md`，外部路径须在 `config.report.allowExternalPaths` 显式白名单；拒绝相对路径与非 `.md`。
- token 估算按 Unicode 码点：ASCII / 4.45，非 ASCII（中文/emoji）× 1.25（`cost.nonAsciiTokensPerChar`），替代按 UTF-8 字节除以 4.45 的低估；会话缓存版本升 6。
- 零调用按「未观测」：可靠分 50（可被安装失败扣至地板 40），护栏可用分 50、网关成本 50、执行型摊销封顶 30；`explain` 注明未观测。
- 分类改两层：硬证据（网关/能力声明/常驻技能/纯界面）优先，名称与描述只做软证据；网关不进 leverage；SRM leverage 需同时满足 token 下限、占比 ≥6% 且调用 <50 次。
- `verdictDetailsFor` 返回被挡下的建议码及原因（更高优先级、人工拍板、宽限期、瓶颈豁免），`explain` 列出未触发行。
- 写盘失败重试（EPERM/EBUSY/EACCES，20/60/150ms）；`build/test.mjs` 串行测试入口（Windows 并发卡死）；参数表生成器改为严格字段校验，`PARAMS.md` 由 `build/params.mjs` 生成并由 selfcheck 校验。
- `build/leak-scan.mjs` 增扫 `tmp/` 与 GitHub token 前缀；`build/git-askpass.sh` 静态脚本，PAT 只经环境变量传给 git，不落磁盘。
- 测试 157 例（`node build/test.mjs` 25 个文件全绿）；`selfcheck` 0 fail / 0 warn / 4 ok。
- 发布：v0.6.1，见 <https://github.com/Gensokyonoaya/dsh-plugin-vitals/releases/tag/v0.6.1>，CI run 49807429756 成功。

## 0.6.0（2026-12-15）

- 下线旧契约：移除旧路由 `/api/plugin-butler/state` 与旧命令别名 `/plugin-ops`，统一为 `/api/plugin-vitals/state` 与 `/plugin-vitals`；保留 `storages/plugin-butler/` 数据迁移与旧包名映射。
- 运营结账：2026-12 月报写入 `output/2026-12.md`，`report` 写入新一期 period。
- 发布：v0.6.0，见 <https://github.com/Gensokyonoaya/dsh-plugin-vitals/releases/tag/v0.6.0>，CI run 49560853395 成功。
- 评审报告：新增 `output/EXPERT-REVIEW-0.6.0.md`（面向新专家的现状、口径、验证快照与已知问题清单）。

## 0.5.7（2026-12-15）

- 适配 DSH 0.3.0-rc.2：路由鉴权交给宿主 `webServer`（显式 `auth: 'required'`），不再依赖已删除的 `connection.requestRejection`，也不在 handler 内直接调用 `connection.admit`；`bundle/package.json` 的 `engines.dsh` 改为 `>=0.3.0-rc.2 <0.4.0-0`，`peerDependencies.react` 改为 `^19.0.0`。
- 新增 `test/routes.test.mjs`：覆盖新旧路径注册与鉴权、`POST` 405、旧路径 `deprecation` 头、无 connection 服务时 GET 仍返回只读快照；`node --test` 303 例全绿。
- `build/leak-scan.mjs` 允许 `test/routes.test.mjs` 提及旧路由别名（共享鉴权的回归测试）。
- 发布：v0.5.7，见 <https://github.com/Gensokyonoaya/dsh-plugin-vitals/releases/tag/v0.5.7>，CI run 49555493122 成功。

## 0.5.6（2026-12-06）

- 按 `friction.md` 修三处可见性：`status` 现在会显示扫描进度与已跑秒数；结账到点带 `⏰ 该结账了`；复制停用命令后附一行「执行后 scan 会看到它消失」。
- 界面类插件的工具面列显示 `client.js` 体积（如 `12.4KB`），不再整列空白。
- `OPS.md` 补「连续 4 周、每周一次 report」的建议节奏。
- 发布脚本：`snapshot-publish.mjs` 用 `--force-with-lease` 覆盖旧快照、支持 `PUBLISH_PROXY`；`release.mjs` 可重复上传同名附件（先删后传）。
- 发布：`v0.5.6`，见 <https://github.com/Gensokyonoaya/dsh-plugin-vitals/releases/tag/v0.5.6>。

## 0.5.3（2026-12-05，未发布）

- **butler 残留清理**：`build/publish.mjs` 默认 `--remote` 由 `butler` 改为 `vitals-publish`（工作区发布 remote 已同步改名），子树临时分支改为 `vitals-baseline`/`vitals-publish`，临时目录前缀与环境变量（`VITALS_GIT`、`VITALS_PROXY`）去旧名；`build/release.mjs` 只探测 `vitals-publish`，不再回退 `butler`；`build/client.mjs` 产物的 IIFE 全局名 `ButlerClient` → `VitalsClient`（已重建，运行时行为不变）；`bundle/docs/DETAIL.md` 截图 alt 改「Plugin Vitals panel」、`bundle/icon.svg` aria-label 改「Plug-in Vitals」。旧私有仓 `dsh-plugin-butler` 已删除，发布链路只留 `vitals-publish`。

## 0.5.5（2026-12-05）

> 发布：<https://github.com/Gensokyonoaya/dsh-plugin-vitals/releases/tag/v0.5.5>（未发 npm）

- 退役跨物种总分：删 `score/grade/gradeGate` 与 `weights`，排序、建议、月报、面板统一改用 `lensScore` + 健康态四档。
- 建议码判据改透镜：`DISABLE_CANDIDATE` = 透镜 <50 且 0 调用；`WATCH` = 透镜 <65；删 `cost.callsFloor`（成本按 2000/6000 分段曲线）。
- 新增 `plugin_ops({action:'record'})`：写三类私有账本（`decision` / `security_override` / `classify`），只动自己的 `config.json`，无备份、无二次确认、无哈希——刻意保持简单。
- 面板：列改「健康 / 形态 / 透镜 / 插件 / 工具面+调用」，筛选按健康态，概览第 4 格改健康分布，底栏删权重行；同时压缩留白、修表头列错位与 `statusPills` 崩溃。
- 月报新增「供应组合（SRM 四象限）」节：计数 + 透镜中位数 + 代表插件。
- 新增 `test/record.test.mjs`；`node --test` 293 例；`docs/DESIGN.md §4` 重写并补「三类 record」表。

## 0.5.2（2026-11-26）

- **gateway 归位**：包名含网关词（`(^|[-/])mcp($|[-/])`）也算硬证据。0.5.1 只认工具前缀，导致 `dsh-mcp-connector` 这类真网关因为 mcp 工具被归属到虚拟 owner `mcp:github` 而判成 execution，网关形态一度归零。
- **SRM 收紧**：删掉「按形态缺省 leverage」，所有形态缺省 `routine`；`leverage` 只认遥测可证（占用 ≥ `tiers.leverMinTokens` 且调用 < 50 次）；`guardrail` 再贵也不落 `leverage`。实测：strategic 1 / leverage 3 / routine 21 / bottleneck 0。
- **健康态补漏**：`WATCH` 覆盖 D 级（撤销停用决策后不能落 healthy）；`IDLE_EXPENSIVE` 与 `DISABLE_CANDIDATE` 保持可同时出现（前者按开销、后者按等级），优先级仍是 IDLE 压住 WATCH。
- **撤销 `dsh-univer-office` 停用决策**：用户重新启用后从 `decisions.disableCandidates` 移除，不加任何野字段；它现在按 execution 计分，健康态由建议码推出。
- **命令名收口**：主名 `/plugin-vitals`，旧名 `/plugin-ops` 作为弃用别名保留到 0.6.0（描述里注明）；**Host 工具名始终是 `plugin_ops`**，README/SKILL/OPS 已显式区分。
- **参数表单列一篇**：`build/params.mjs` 改为生成 `docs/PARAMS.md`（整篇由 `defaults.json` 生成、CI 校验整篇），DESIGN/OPS 只链接，正文不再被参数表顶过 15KB。
- **`formulaVersion` 升到 `'0.5.2'`**：gateway 归位会让 `lensScore` 结构性跳变，按冻结约定升 minor。
- **面板徽标对比度**：等级徽标边框 2px + 主文本色 + 半粗，暗色下不再靠 1px 细线区分。
- **新增测试**：gateway 名称正/负例、SRM 三条判据、命令双注册、WATCH 覆盖 D、IDLE 与 DISABLE 可并存、空 profile 端到端（`fs.mkdtempSync` 真实空目录）。
- **发布**：[v0.5.2](https://github.com/Gensokyonoaya/dsh-plugin-vitals/releases/tag/v0.5.2) 快照 `4929e9c1`、tag `v0.5.2`、附件 `dsh-plugin-vitals-0.5.2.tgz`（87.1 KB），CI run `45827244184` success。
- **发布脚本修正**：`build/release.mjs` 不再固定读 `butler` remote，改按 `vitals` → `butler` 顺序探测并支持 `RELEASE_REPO=owner/repo`；此前误把 v0.5.2 Release 建到旧私有仓 `dsh-plugin-butler`，已删除该 Release 与 tag 引用。
- **英文品牌收口**：面板标题、`bundle/locale/en.json`、`bundle/README.en.md` 里的 `Plugin Butler` 统一改为 `Plugin Vitals`（中文「插件管家」不变）。另清掉 profile `node_modules/` 里 0.5.0 改名遗留的 `dsh-plugin-butler` 符号链接——它指向已不存在的旧目录，DSH 插件页会把坏链接当已装插件列出来，于是界面仍显示旧包名。

## 0.5.1（2026-11-26）

- **分类收紧**：gateway 只认硬证据（`mcp__` 工具名、能力精确含 `mcp`/`gateway`、≥2 个显式命名空间 `__`/`:`）；单下划线前缀不再算网关。`knowledge` 移到 `ui` 之前（带面板的记忆/技能插件也要接受常驻 token 审计）。
- **网关透镜补成本项**：`0.3 安全 + 0.3 可靠 + 0.2 子服务成本 + 0.2 维护`，多工具网关不能靠「形态」躲开成本审计。
- **SRM 真落地**：`leverage` 由遥测可证（占用 ≥1500 token 且调用 <50）；`bottleneck` **只认人工标注**，标注后豁免 `IDLE_EXPENSIVE`/`DISABLE_CANDIDATE`，绝不豁免 `P0_SECURITY`/`UPDATE_ISSUE`；`state.totals.bySrm` 与 `status`/面板可见。
- **token 环比**：`trackedTokens = 工具面 + 常驻` 统一函数，`signalsOf` 落盘、当前值、基线三处同源；基线 <200 或缺失时 `spike=null`；涨幅 ≥50% 标 `alarm` 并在 `explain` 提示。
- **参数表闸门**：新增 `build/params.mjs`，`docs/DESIGN.md` 的关键参数表由 `defaults.json` 生成，selfcheck 比对，文档与代码不一致直接红。
- **文档真源修正**：DESIGN 五形态顺序/证据、OPS 用「迭代护栏」取代「停码期」、SKILL 清理已退休的建议码；`archive/.../review-6/ERRATA.md` 更正复盘报告里的 5 处误读。
- 测试 135 例（新增 token 环比、bottleneck 豁免、网关成本、panelView 透传、history tokens 落盘）。

- 发布工具：`build/snapshot-publish.mjs` 幂等（无变更可重跑、tag 已存在跳过）；`build/leak-scan.mjs` 对 CHANGELOG 的迁移历史放行 old-package/old-route。
- 公开仓快照补 `package.json`/`package-lock.json`/`src`/`test`/四个 build 脚本，CI 可直接 `npm ci` + 构建校验 + 测试。
- 公开发布：<https://github.com/Gensokyonoaya/dsh-plugin-vitals/releases/tag/v0.5.1>（tgz 附件）；npm 链路以 `npm pack`（50 文件）+ `npm publish --dry-run` 验证，未真正发布。公开仓 CI（npm ci → client --check → selfcheck → node --test）run 45810640801 通过。


- explain：自身数据不显示「同形态第 undefined/undefined」，自身行不参与排名。


- 评分元数据：`formulaVersion` 0.4 → 0.5、`frozenSince` 0.5.0（双轴与形态透镜随版本走）；DESIGN §4 同步。


## 0.5.0 · P2 双轴分类与形态透镜

- 横轴五形态自动推断（guardrail → ui → knowledge → gateway → execution），用户可用 `config.tiers.byPlugin` 覆写；纵轴 SRM 分层按 essential、调用占比与形态默认给出。
- 每个插件新增 `lensScore`（0–100 绝对分，按形态加权）与 `lensDetail`；同形态内给 `peerRank`，样本 ≥5 才给 `peerPercentile` —— 一律由绝对分派生，不用分位反推。
- 成本口径分形态：ui 看客户端字节、knowledge 看常驻 token、execution 看单次调用摊销（`tokens / max(calls,1)`），取代「活跃天数」的错误摊销。
- 健康态 `blocked / action / watch / healthy` 由建议码与开关推出；`DECIDED` 且仍启用归 action，已停用归 watch。
- 新增 `domain/{classify,lenses,health,admission}.js`；`score.js` 从 14.2KB 拆到 11.5KB（总量汇总与准入逻辑移到 `admission.js`）。
- `inventory` 采集客户端产物字节（`exports['./client']` → `clientBytes`）；`panelView` 透传形态、透镜、排名、健康态与 `forms`。
- 面板：评分表加「形态」「透镜」两列、可按形态分组或按行动优先级浏览；词典 120 键中英对齐。
- `scan` 主表加形态/透镜列，`explain` 显示形态证据与同形态名次。测试 125 例通过。
- P3/P4 修复：面板组标题用 `th scope=colgroup` 并补 `.pb-group-row` 样式；按形态视图下隐藏无效排序按钮；未知形态进「其他」分组不再消失；`health.unknown` 有文案；`panelView` 透传 `lensDetail`。
- 安全修复：`report out=` 只能写到插件数据目录内（`resolveReportOut`）；`connection` 存在但无鉴权方法时返回 503 而非放行；`market` 补回 `fetchJson`/`pool`（重构时丢失导致市场维度静默失效）；`tool.js` 补 `ensureDir`/`writeText` 导入（月报曾抛 ReferenceError）。
- 新增 `build/leak-scan.mjs`（公开前敏感词扫描）与 `build/snapshot-publish.mjs`（白名单快照发布，退役 git subtree）。

## 0.5.0 · P1 五层分层

行为不变的纯结构重构，为后续双轴与市场复用打底。

- 目录按依赖方向重排：`lib/contract/`（工具/命令/路由/skill）→ `lib/app/runtime.js`（编排）→ `lib/domain/`（纯逻辑）、`lib/ingest/collectors/`（采集）、`lib/persist/`（磁盘）。
- 采集器不再 import 持久层：读写走注入的 `runtime.io`，配置走 `runtime.configOf()`；`domain` 不 import 其它层（`history` 的读写同样经端口）。
- `compareVersions` / `minorBehind` 抽到 `domain/versions.js`，`market` 改 import 它，消除 domain→ingest 的反向依赖。
- `build/selfcheck.mjs` 新增分层断言：按 `LAYER_ALLOWED` 检查每个文件的 import，越界即 fail（提示见 `docs/DESIGN.md §2`）。
- 验证：`node --test` 112 例通过；selfcheck 0 fail / 0 warn / 3 ok（含「分层依赖方向正确（30 个文件）」）；装机后 `plugin_ops status` 与重构前一致。

## 0.5.0（开发中）· P0 改名与数据传承

公开前先在本地完成改名，暂不推送任何仓库。

- 包名 `dsh-plugin-butler` → `dsh-plugin-vitals`，目录同名迁移；patch 行 id `plugin-butler` → `plugin-vitals`，工具名仍是 `plugin_ops`，命令 `/plugin-vitals`，skill 名 `plugin-vitals`。
- 数据传承：`storages/plugin-butler/` 的 `config.json`、`history.json`、`trust-cache.json` 首启复制到 `storages/plugin-vitals/`（只复制不删，目标已存在不覆盖）；迁移结果写进 state 告警，`status` 可见。
- 旧配置继续生效：`security.overrides`、`decisions.disableCandidates`、`essential`、`toolOwnership.byTool` 里的旧包名在读取时映射到新名。
- 旧条目仍算 self：`SELF_NAMES` 含旧包名，升级后自己不会突然开始给自己排名。
- 路由：新路径 `/api/plugin-vitals/state`；旧路径 `/api/plugin-butler/state` 保留一版，同一鉴权入口并回 `deprecation: true`。
- 新增 3 例迁移测试（复制、不覆盖、旧名映射）。`node --test` 112 例通过。
## 0.4.0–0.4.8（2026-11-22 ~ 23，历史摘要）

- **0.4.0**：history v3 双轨（daily/period，7 天冷却结账）、成本分段（2000/6000）+ 高频下限（500 次锁 50）、展示取整、软预算 24,000 与准入门禁、可复制命令、`installedAt` 宽限期、拆 score/format。
- **0.4.1**：`defaults.json` 清空个人安全豁免（随包分发即供应链漏洞，selfcheck 加断言）；trust 改按包指纹增量（`--dir --spec`，单包 ~3s，命中 0 次 CLI）；收紧 capabilityOnly（凭据+联网组合照常出 P0）；在册交集剔除停用行；扫描进度带 pid 防僵尸。
- **0.4.2 / 0.4.3**：两次「面板静默失效」修复 —— 压体积删掉样式常量导致 `factory` 抛错（入口消失）、`F16` 未定义导致渲染抛错（面板空白）；补 `node:vm` 沙箱渲染测试。
- **0.4.4**：趋势火花线在 2 个数据点时不可见，改 SVG 折线（单点居中、面积填充）。
- **0.4.5 / 0.4.6**：面板五区重构（预算条、分诊卡、可排序可展开健康表、SVG 趋势、底栏口径），口径统一为「最近一次请求」+ 独立行标注，宽屏 1040px，三态筛选。
- **0.4.7**：优先级锁定（IDLE 先于 WATCH 本已如此，补测试 + 报告 ERRATA）、双口径、usage-cache 过期清理、畸形输入测试、挂起期数与结账倒计时、文档收敛为 README + DESIGN + OPS（01–09 归档）、三处闸门 36KB、`friction.md` + 两周停码。
- **0.4.8**：selfcheck 的语法检查区分「子进程被拒」与「真语法错」（前者合并为一条 warn），提交闸门不再被迫 `--no-verify`。

## 0.3.0（2026-11-22）

按第二轮专家审查落地「减法 + 固化契约」：建议码 9 → 6（旧码一次性映射）、新增 `IDLE_EXPENSIVE`、效益改「均摊调用 + 活跃天数」、成本改分段曲线、`headerTokens` 改在册交集、工具归属声明优先、安全拆 `capability` 与漏洞红线、`staleWatchlist` 升级月报待办区、`score.js` 拆分；测试 48 例；发布 tag `v0.3.0`。

## 0.2.1（2026-11-22）

- **缓存语义修正（复查发现的 P0 回归）**：`force` 曾绕过 trust 指纹与 market 24h 缓存，`scan force` 每次重跑 ~90s；改为只重算派生数据，`refresh:true` 才重跑内容型采集（99s → 1.4–1.6s）。
- 新增 `test/cache.test.mjs`；`publish.mjs` 加固（代理传递、HTTP/1.1、postBuffer、重试、`--no-tag`、stale lease 自动 fetch 重试）。
- 发布 tag `v0.2.1` + Release。

## 0.2.0（2026-11-22）

- GitHub 私有仓库发布链路（subtree split + 临时 GIT_ASKPASS + tag + Release 附件），milestone `0.2.0` 11/11 关闭，基线 tag `v0.1.7`。
- 安全采集：trust 内容指纹缓存、`scan` 默认后台扫描 + `wait:true`。
- 评分口径：效益「绝对 + 均摊」各半、成本纳入技能描述、安全闸门压 C、未归属桶、日志格式探针、隐私白名单。
- 数据与历史：`state.json` v2、`history.json` 记 `signals`、`staleWatchlist`。
- 工程：`test/` 41 例、`build/selfcheck.mjs`、`build/publish.mjs`、CI。

## 0.1.x（2026-11-21，历史摘要）

- 0.1.1：零工具插件成本 100、零调用按 0 次给 20、工具面双口径、安全分优先级。
- 0.1.2：`market` 拆分「有可用更新」与「信息未取到」。
- 0.1.3：`market` 单包失败沿用旧缓存并标 stale。
- 0.1.4：补 free-search 归属；无工具面插件效益从加权剔除。
- 0.1.5：修 defaults 模块级缓存坑。
- 0.1.6：Electron 下 trust-check 用 `ELECTRON_RUN_AS_NODE=1`。
- 0.1.7：安全回填支持 `{score, note}`；新增 `decisions.disableCandidates` 与 `DISABLE_DECIDED`。
