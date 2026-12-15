# 插件管家 · 运营（OPS）

> 0.4.7 起，节奏、门禁、排障与发布都在这一篇；设计口径见 `DESIGN.md`。
>
> 名字：斜杠命令 `/plugin-vitals`（旧名 `/plugin-ops` 保留到 0.6.0）；Host 工具名固定为 `plugin_ops`，
> 下文 `plugin_ops action=...` 都是工具调用。

## 1. 节奏：一次 report = 一期

- 没有「月报」与「季度复盘」两套时钟：**跑一次 `report` 就结一期**。
- 冷却期 `history.cooldownDays = 7`：7 天内重复跑 report 只覆盖同一期，不新增期数。
- 连续性（「连续挂起 N 期」）只看 period；日常 scan 写的 daily 不参与。
- 工具内提示：`status` 与面板底栏显示「距上次结账 X 天（冷却 7 天）」，没结过账显示「尚未结账」；到点会带 `⏰ 该结账了`。
- **建议节奏**：连续 4 周、每周固定一天跑一次 `report`，攒够 4 期再回头看「连续挂起」和环比——只跑一两次看不出趋势。

## 2. 三个固定动作

### A. 定期体检（每周一次，或想起来就跑）

```
plugin_ops action=scan force wait=true     # 强制重采 + 等结果（首次含安全扫描，1–5 分钟）
plugin_ops action=verdict                  # 先看安全与待办，再看 WATCH
plugin_ops action=report out=<工作区>/output/YYYY-MM.md   # 写月报并结一期
```

顺序理由：先安全、再行动、最后留档；`report` 是结账事件，别在没看 `verdict` 前就跑。

### B. 安装/更新前门禁（装任何插件之前）

```
plugin_ops action=cost      # 看装进去会让工具面涨多少（在册交集）
plugin_ops action=status    # 看 admission.blockReasons：p0-unverified / over-budget
```

- 超预算：一次只进一个，先在 `config.json` 的 `decisions.disableCandidates` 写替代对象（「一进一出」）。
- 有未核实 P0：先复核或写 `security.overrides`，不要带病安装。

### C. 季度复盘（约 3 个月一次）

- 只做两件事：核对 `formulaVersion` 是否要升版；把 `friction.md` 里的重复条目归纳成下一版需求。
- 不在这个动作里改阈值——要改就升 `formulaVersion`，并同步 `frozenSince`。

## 3. 怎么读表

| 看到 | 含义 |
| --- | --- |
| 顶部「每轮工具面（最近）」 | 现在每轮**实付**的 token（`latestTokens`） |
| 表格「工具面」列 | 该插件占的份额；排名用的上限口径（启用插件） |
| 「距上次结账」 | 治理节奏；期内重复 report 只覆盖 |
| 待办卡里的「N 期」 | 已连续挂起 N 期未处置，建议这次给结论 |
| 能力面「高/中/低」 | 只是能力声明（可联网/可读写），不等于有漏洞 |
| 表格「形态」列 | 横轴五形态；形态决定看哪个透镜，不改分 |
| 「供应组合」行 | 纵轴 SRM：strategic / leverage / routine，`bottleneck` 只认人工标注；`leverage` 必须有遥测证据 |
| `P0_SECURITY` | 缺陷型红线未核实，先读代码 |
| `IDLE_EXPENSIVE` | 贵而不用；它压住 WATCH，不会再出现两个码 |
| `DISABLE_CANDIDATE` | 透镜 <50 且 0 调用；与 `IDLE_EXPENSIVE` 可同时出现（前者看透镜，后者看开销） |
| `DECIDED` | 你已拍板停用；执行后重跑一次复核 |

## 4. 决策写在 config.json（不由插件代写）

`$DSH_HOME/storages/plugin-vitals/config.json`：

```json
{
  "security": { "overrides": { "某插件": { "score": 70, "note": "为什么可以接受" } } },
  "decisions": { "disableCandidates": [{ "name": "某插件", "reason": "装上没用过", "at": "2026-11-20" }] },
  "benefit": { "essential": ["某基础设施"] },
  "toolOwnership": { "rules": [{ "prefix": "某前缀_", "owner": "某插件" }] }
}
```

- `overrides` 也可以只写数字；`note` 会出现在 `explain` 里。
- defaults 里的 `security.overrides` 永远是空的（随包分发，个人豁免只能写在自己的 config）。
- 写配置不需要重装；下一次调用即生效（configStamp 变了会重新加载）。

## 5. 排障

| 症状 | 原因与处置 |
| --- | --- |
| `scan` 很慢（1–5 分钟） | 安全扫描是静态分析，慢是正常的；`scan refresh` 才重跑扫描，`force` 只重算 state |
| `scan` 返回「已在后台扫描」 | 默认异步；要等结果加 `wait:true`，或看 `status` 的进度行 |
| 「上次扫描中断（进程已不在）」 | 宿主重启留下的僵尸进度；`scan force` 重扫即可 |
| 面板空白 | 客户端渲染期抛错被错误边界吞；看 DSH 日志，跑 `node --test test/client-states.test.mjs` |
| 面板没有图标 | `factory()` 抛错导致槽位没注册；同样靠 `test/client-states.test.mjs` 复现 |
| 路由 401/403 | 宿主 `webServer` 的 `auth: 'required'` 拒绝未认证请求；直接 `fetch` 不带凭据就是 401，属预期 |
| 「存储不可写，结果只在内存里」 | `storages/` 权限或磁盘问题；修好后再 `scan force`，否则历史不会累积 |
| 月报里某维度是 `—` | 该维度「不适用」（无工具面/无数据），不是 0 分 |

## 6. 发布步骤（只在自己机器上）

1. `cd projects/dsh-plugin-vitals && node build/client.mjs`（改了 `src/client` 必须重建）
2. `node --test`（全绿）→ `node build/selfcheck.mjs` → `node tools/ws-check.mjs`
3. `plugin_manager` `remove_bundle` → `install_bundle`（HMR 开着必须成对）
4. 冒烟：`status` / `scan force wait=true` / `verdict` / `explain` / `report out=…`；路由 `401`；槽位复查
5. `git add` → `node tools/commit.mjs -m "…"`（工作区是唯一真源）
6. `node build/snapshot-publish.mjs --remote <公开仓 git-url> --tag v<version>`（白名单快照 + leak-scan，永不 force；Git for Windows 不能 spawn `.sh` 形式的 `GIT_ASKPASS`，用临时 remote URL 带凭据，推完立刻还原）
7. `node build/release.mjs --tag v<version>`（`npm pack` + Release 附件；`RELEASE_REPO=owner/repo` 可覆盖仓库探测）→ 等 CI 绿
8. 发布结果回填 CHANGELOG 后再 `git commit` 一次；**公开仓的 tag 不移动**，tag 只随快照发布新增

## 7. 迭代护栏（取代「停码期」）

- 外部审查第五轮撤回了「一切冻结两周」：真实缺口在**没有护栏的连续改版**，不是改版本身。
- 现在改用三条机械护栏，而不是靠自觉：
  1. **一次一个假设**：每个版本只推进一个可验证的假设（如「按包增量 trust」），其余只做修补。
  2. **每日 friction 记账**：`friction.md` 只追加不改写，任何「用着别扭」当场写一行，不靠回忆。
  3. **里程碑后第二读者**：每个 minor 之后新开一个会话做只读审计（不看代码作者的解释），发现的问题进下一版。
- 两次 `report` 之间不搬架构；`formulaVersion` 在冻结期内只升不改（改权重必须升 minor 并写明理由）。

## 8. 历次专家裁定（索引）

原文都在 `archive/2026-11/`：

| 轮次 | 目录 | 主题 |
| --- | --- | --- |
| 第一轮 | `dsh-plugin-vitals-review-2/REVIEW.md` | 技术细节与 20 问 |
| 第二轮 | `dsh-plugin-vitals-review-3/REVIEW.md` | 产品/三方关系/流程 |
| 第三轮 | `dsh-plugin-vitals-review-4/REVIEW.md` | 公式手算与暗伤 |
| 第四轮 | `dsh-plugin-vitals-review-5/REVIEW.md` | 全量复盘（含 ERRATA） |
| UI | `dsh-plugin-vitals-ui-review/REVIEW.md` | 面板信息架构与盲操作 |

## 9. 已知限制

- `dsh-trust-check` 单次 80–280s；默认超时 600s，按包增量后通常 0 次 CLI。
- 会话日志格式由宿主决定；格式变了会显式告警并拒绝出分，而不是给 0 分。
- 归属靠声明 + 前缀表；出现 `unattributed` 就说明该补规则了。
- 数据都在本地 JSON；没有多机同步（config-manager 可作为外部手段）。
