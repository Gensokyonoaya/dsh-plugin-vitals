/**
 * 评分：把各 collector 的事实压成「每个插件一行」的分与建议。
 *
 * 设计约束：
 * - 分数只依赖事实 + 可覆盖的规则（defaults.json / config.json），不含随机性；
 * - self（自己）单列，不参与排名、不产建议 —— 插件不给自己打绩效；
 * - 拿不到的维度记「未测」并给中性分，而不是 0 分误杀；
 * - 维度函数彼此独立，换权重/换阈值不需要改代码（只改 defaults.json 或 config.json）。
 */
import { compareVersions, minorBehind } from './versions.js';
import { verdictsFor, canonicalCodes } from './verdict.js';
import { securityDimension, capabilityOf } from './security.js';
import { benefitDimension, costDimension, reliabilityDimension, maintenanceDimension, gradeOf } from './dimensions.js';
import { countGrades, clientBytes, installedAtOf, installedAtSource, unattributedPrefix, trackedTokens } from './util.js';
import { classifyPlugin } from './classify.js';
import { healthOf, groupForms } from './health.js';
import { totalsOf, admissionOf } from './admission.js';
import { lensFor, rankWithinForm } from './lenses.js';
import { readHistory, baselineTokens } from './history.js';

export { benefitDimension, costDimension, reliabilityDimension, maintenanceDimension, gradeOf };
export { securityDimension, capabilityOf, gateOf } from './security.js';

const SELF_NAME = 'dsh-plugin-vitals';
/** 0.5.0 前的旧包名：同一条目仍算 self，避免升级后自己突然开始给自己排名。 */
const SELF_NAMES = new Set([SELF_NAME, 'dsh-plugin-butler']);

export async function buildState(runtime, bag) {
  const config = await configForScore(runtime);
  const weights = config.weights ?? {};
  const inventory = bag.inventory?.plugins ?? [];
  const essential = new Set(config.essential ?? config.benefit?.essential ?? []);
  const costByOwner = bag.cost?.byOwner ?? {};
  const usageByOwner = bag.usage?.byOwner ?? {};
  const trustByPackage = bag.trust?.byPackage ?? {};
  const marketByPackage = bag.market?.byPackage ?? {};
  const opsByPackage = bag.ops?.byPackage ?? {};

  // 环比基线：只读账本，读不到就当没有历史（不猜、不拿 0 做分母）。
  const historyDoc = await readHistory(runtime).catch(() => ({ entries: [] }));
  const tierCfg = config.tiers ?? {};
  const baselineDays = Number(tierCfg.baselineDays ?? 7);
  const baselineMin = Number(tierCfg.baselineMinTokens ?? 200);
  const spikePct = Number(tierCfg.spikePct ?? 50);

  const rows = [];
  const shipped = [];
  const totalCalls = Object.values(usageByOwner).reduce((sum, item) => sum + (item?.calls ?? 0), 0);
  for (const plugin of inventory) {
    if (plugin.kind !== undefined && plugin.kind !== 'installed') {
      if (plugin.kind === 'shipped') shipped.push({ name: plugin.name, version: plugin.version, enabled: plugin.enabled !== false });
      continue;
    }
    const self = SELF_NAMES.has(plugin.name);
    const trust = trustByPackage[plugin.name] === undefined ? undefined : { ...trustByPackage[plugin.name], name: plugin.name };
    const marketFacts = marketByPackage[plugin.name];
    // 「没数据」和「测出来是 0」必须分开：
    // - 成本：byOwner 里没有该插件 = 它不注册任何工具 = 每请求占用确实是 0，记满分而不是「未测」70。
    // - 效益：没有任何调用记录，但插件确实注册了工具 → 说明「有工具却 0 调用」，按 0 次实测给分；
    //   只有连工具面都没有的纯 UI/命令插件，调用量才「不适用」，记未测 60。
    const costFacts = costByOwner[plugin.name];
    const usageFacts = usageByOwner[plugin.name];
    const hasToolSurface = (costFacts?.toolCount ?? 0) > 0;
    // 会话日志格式没认出来时，「0 调用」不是事实：效益记未测，避免把整张表按没用来打低分。
    const degraded = bag.sessions?.degradation !== null && bag.sessions?.degradation !== undefined;
    const benefit = benefitDimension(
      usageFacts === undefined && hasToolSurface ? { calls: 0 } : usageFacts,
      config,
      essential.has(plugin.name),
      { toolCount: costFacts?.toolCount ?? 0, degraded, windowDays: bag.usage?.windowDays ?? config.benefit?.windowDays ?? 30 },
    );
    if (usageFacts === undefined && !hasToolSurface) benefit.notApplicable = true;
    const cost =
      costFacts === undefined
        ? { value: 100, tokens: 0, toolCount: 0, untested: false, noTools: true }
        : costDimension(costFacts, config, usageFacts);
    const dims = {
      security: securityDimension(trust, config),
      benefit,
      cost,
      reliability: reliabilityDimension(opsByPackage[plugin.name], config, usageByOwner[plugin.name]),
      maintenance: maintenanceDimension(marketFacts, plugin.version, config),
    };
    // 已停用的插件不占当前工具面：成本记满分（不是「未测」），并在 explain 里注明。
    if (plugin.enabled === false) {
      dims.cost.disabled = true;
      if (!hasToolSurface) {
        dims.cost = { value: 100, tokens: 0, toolCount: 0, untested: false, disabled: true };
      }
    }
    // 效益不适用（插件不注册任何工具）时不参与加权，其余维度按比例归一 ——
    // 否则「没有工具面」会被当成 60 分硬塞进总分，工具型插件的横向对比就被拉平了。
    const weightOf = (key, fallback) => (dims[key].notApplicable === true ? 0 : (weights[key] ?? fallback));
    const weightSum =
      weightOf('security', 25) +
      weightOf('benefit', 30) +
      weightOf('cost', 25) +
      weightOf('reliability', 10) +
      weightOf('maintenance', 10);
    const score =
      weightSum === 0
        ? 0
        : (dims.security.value * weightOf('security', 25) +
            dims.benefit.value * weightOf('benefit', 30) +
            dims.cost.value * weightOf('cost', 25) +
            dims.reliability.value * weightOf('reliability', 10) +
            dims.maintenance.value * weightOf('maintenance', 10)) /
          weightSum;
    const usage = usageByOwner[plugin.name];
    // 安全闸门：扫描器报了红线、却没人核实过，等级上限压到 C ——
    // 「未测 55 分」比「红线 30 分」还高，这个倒挂会让最该看的插件反而排在中间。
    let grade = gradeOf(score, config);
    let gradeGate = null;
    const gate = config.security?.gate ?? {};
    const gated = dims.security.gated === true || (dims.security.score === null && dims.security.redLines.length > 0 && dims.security.override === null);
    if (gate.enabled !== false && gated) {
      gradeGate = 'security';
      const ceiling = gate.ceiling ?? 'C';
      const ceilingScore = config.grades?.[ceiling] ?? 50;
      if (score >= ceilingScore) grade = ceiling;
    }
    // 形态（横轴）+ 供应组合（纵轴）：先判形态，再用该形态的透镜评。
    // 旧 score/grade 保留为历史可比口径，lensScore 才是同形态内的比较依据。
    const clientBytesOfPlugin = plugin.clientBytes ?? 0;
    const ownerTools = (bag.cost?.tools ?? []).filter((tool) => tool.owner === plugin.name);
    const staticTokens = costFacts?.staticTokens ?? 0;
    const classified = classifyPlugin({
      plugin: { ...plugin, capabilities: trust?.capabilities ?? [] },
      tools: ownerTools,
      staticTokens,
      clientBytes: clientBytesOfPlugin,
      calls: dims.benefit.calls ?? 0,
      tokens: dims.cost.tokens ?? 0,
      totalCalls,
      config,
    });
    const lens = lensFor({
      form: classified.form,
      dims,
      tokens: dims.cost.tokens ?? 0,
      calls: dims.benefit.calls ?? 0,
      clientBytes: clientBytesOfPlugin,
      staticTokens,
      enabled: plugin.enabled !== false,
      config,
    });
    rows.push({
      name: plugin.name,
      version: plugin.version,
      installed: plugin.installed !== false,
      enabled: plugin.enabled !== false,
      self,
      essential: essential.has(plugin.name),
      rows: plugin.rows ?? [],
      disabledRows: plugin.disabledRows ?? [],
      tokens: dims.cost.tokens,
      toolCount: dims.cost.toolCount,
      calls: dims.benefit.calls,
      errorRate: usage?.errorRate ?? 0,
      lastUsedAt: usage?.lastUsedAt ?? null,
      publishedAt: dims.maintenance.publishedAt,
      installedAt: installedAtOf(plugin, opsByPackage[plugin.name]),
      installedAtSource: installedAtSource(plugin, opsByPackage[plugin.name]),
      latest: marketFacts?.latest ?? null,
      updateAvailable:
        marketFacts?.latest !== null && marketFacts?.latest !== undefined && plugin.version !== null && plugin.version !== undefined
          ? compareVersions(marketFacts.latest, plugin.version) > 0
          : false,
      dims,
      skills: plugin.skills ?? { count: 0, catalogChars: 0, bodyBytes: 0 },
      capability: capabilityOf(trust, config),
      staticTokens: costFacts?.staticTokens ?? 0,
      form: classified.form,
      formSource: classified.formSource,
      formEvidence: classified.formEvidence,
      srm: classified.srm,
      srmSource: classified.srmSource,
      srmEvidence: classified.srmEvidence,
      subServices: classified.subServices,
      clientBytes: clientBytesOfPlugin,
      lensScore: lens.value,
      lensDetail: lens.detail,
      score: Math.round(score * 10) / 10,
      ...spikeFacts(plugin.name, trackedTokens({ tokens: dims.cost.tokens, staticTokens }), historyDoc, { days: baselineDays, minBaseline: baselineMin, spikePct }),
      grade,
      gradeGate,
      verdicts: [],
    });
  }

  const decidedNames = (config.decisions?.disableCandidates ?? [])
    .map((item) => (typeof item === 'string' ? item : item?.name))
    .filter((name) => typeof name === 'string' && name !== '');
  const judged = rows.filter((row) => !row.self).sort((a, b) => a.score - b.score);
  const selfRow = rows.find((row) => row.self) ?? null;
  const state = {
    version: 2,
    generatedAt: new Date().toISOString(),
    profile: { name: runtime.profileName, dir: runtime.profileDir },
    windowDays: bag.usage?.windowDays ?? config.benefit?.windowDays ?? 30,
    weights,
    totals: totalsOf({ rows, judged, bag, config, countGrades, unattributedPrefix, selfRow }),
    degradation: bag.sessions?.degradation ?? null,
    self: selfRow,
    plugins: judged,
    shipped,
    warnings: [...(bag.warnings ?? [])],
    sources: Object.fromEntries((bag.collectors ?? []).map((meta) => [meta.id, { ok: meta.ok, ms: meta.ms ?? null }])),
  };

  const verdictCtx = { config, ops: opsByPackage };
  // 日志格式异常时拒绝出总分（专家 D3）：宁可缺席，不可误导。
  // 只保留不依赖日志的维度里最能行动的那条（P0 安全），其余码基于「0 调用」会全部失真。
  const refusedFormat = bag.sessions?.format?.refused === true;
  if (refusedFormat) {
    const kind = bag.sessions?.degradation?.sessions ?? 'unrecognized-format';
    state.refused = {
      reason: 'log-format',
      detail: bag.sessions?.degradation?.message ?? `会话日志格式未识别（${kind}），本期不出总分。`,
      kind,
    };
  }
  for (const row of state.plugins) {
    const codes = canonicalCodes(verdictsFor(row, verdictCtx));
    row.verdicts = refusedFormat ? codes.filter((code) => code === 'P0_SECURITY') : codes;
    if (refusedFormat) {
      row.score = null;
      row.grade = '—';
    }
    row.health = refusedFormat ? 'unknown' : healthOf(row);
  }
  if (refusedFormat) state.totals.grades = { '—': state.plugins.length };
  rankWithinForm(state.plugins, { minPeers: config.lenses?.minPeers ?? 5 });
  state.forms = groupForms(state.plugins);
  state.totals.byForm = Object.fromEntries(Object.entries(state.forms).map(([form, group]) => [form, group.count]));

  state.admission = admissionOf(state, config, decidedNames);
  state.totals.bySrm = countBy(state.plugins, 'srm');

  // 自身预算：插件自己也要被看见（self 单列，但成本不隐藏）。
  state.selfBudget = { toolTokens: Math.round(selfRow?.tokens ?? 0), clientBytes: clientBytes() };
  return state;
}


/**
 * 单插件 token 环比：当前值（trackedTokens）对过去 N 天 daily 基线的涨幅。
 * 基线太小（冷启动、几乎没工具面）时返回 null —— 40→55 这种抖动不算暴涨。
 */
function spikeFacts(name, current, doc, { days, minBaseline, spikePct }) {
  const baseline = baselineTokens(doc, name, { days });
  if (baseline === null || baseline < minBaseline || baseline <= 0) return { spike: null };
  const change = ((current - baseline) / baseline) * 100;
  if (change < spikePct) return { spike: { current, baseline, change: Math.round(change) } };
  return { spike: { current, baseline, change: Math.round(change), alarm: true } };
}

function countBy(rows, key) {
  const out = {};
  for (const row of rows) {
    const value = row?.[key];
    if (typeof value !== 'string' || value === '') continue;
    out[value] = (out[value] ?? 0) + 1;
  }
  return out;
}

async function configForScore(runtime) {
  if (typeof runtime.configOf === 'function') return runtime.configOf();
  return runtime.config ?? {};
}
