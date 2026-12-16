/**
 * 建议码字典、判定与分组。
 *
 * 0.3.0 起收敛为 6 个核心码（专家裁定 Q10）：
 *   P0_SECURITY / IDLE_EXPENSIVE / DISABLE_CANDIDATE / UPDATE_ISSUE / WATCH / DECIDED
 * 旧码（REPLACE_CANDIDATE、DISABLE_DECIDED、UPDATE_AVAILABLE、UPDATE_FAILED）
 * 在读取历史时用 LEGACY_CODE_MAP 翻译，保证 21 期旧记录仍可读。
 *
 * 声明式与评分解耦：score.js 只算数值，这里决定「码是什么意思、多严重、怎么排」。
 * self 永远不在这里出现 —— 插件不给自己开药方。
 */

export const VERDICT_META = {
  P0_SECURITY: {
    severity: 0,
    zh: '安全红线',
    en: 'Security red line',
    advice: '扫描器报出「非能力型」红线：先人工确认，确认是真问题再停用；已核实是误报的，把插件名与人工判定分写进 config.json 的 security.overrides，下期不再报。',
  },
  IDLE_EXPENSIVE: {
    severity: 1,
    zh: '高耗低频',
    en: 'Expensive but idle',
    advice: '每请求占用 >1500 token 且窗口内调用 ≤3 次：这是「贵而不用」的典型形态，建议停用或换成更省的同类插件；确实按需使用就写进 config.json 的 essential 豁免。',
  },
  UPDATE_ISSUE: {
    severity: 2,
    zh: '版本需要处理',
    en: 'Update needs attention',
    advice: '有可用更新，或存在安装/更新失败记录：更新由你手动执行；失败记录看 operations.jsonl 的 exitCode，修好再重试，别连续重装。',
  },
  DISABLE_CANDIDATE: {
    severity: 3,
    zh: '停用候选',
    en: 'Disable candidate',
    advice: '透镜分低于 50 且窗口内零调用：可以停用释放工具面 token；先确认不是按需场景（如月报类插件）。',
  },
  DECIDED: {
    severity: 4,
    zh: '已拍板',
    en: 'Decided',
    advice: '你已在 config.json 的 decisions.disableCandidates 里定了：停用/卸载后重跑一次 scan 复核，工具面与评分会自动更新。',
  },
  WATCH: {
    severity: 5,
    zh: '观察',
    en: 'Watch',
    advice: '透镜分低于 65：继续观察一个月，或按 usage 明细决定是否收窄用途；连续两期仍是观察且零调用会进月报的「待办清零区」。',
  },
};

export const CORE_CODES = Object.keys(VERDICT_META);

/** 旧码 → 新码（0.2.x 写入的 history.json / state.json 仍可能带旧码）。 */
export const LEGACY_CODE_MAP = {
  REPLACE_CANDIDATE: 'DISABLE_CANDIDATE',
  UPDATE_AVAILABLE: 'UPDATE_ISSUE',
  UPDATE_FAILED: 'UPDATE_ISSUE',
  DISABLE_DECIDED: 'DECIDED',
  NEW_GRACE: null,
};

/** 把任意码（新/旧/未知）规范成新码集合里的一项；未知码原样返回便于暴露问题。 */
export function canonicalCode(code) {
  if (LEGACY_CODE_MAP[code] === null) return null;
  return LEGACY_CODE_MAP[code] ?? code;
}

export function canonicalCodes(codes) {
  const out = [];
  for (const code of codes ?? []) {
    const mapped = canonicalCode(code);
    if (mapped !== null && !out.includes(mapped)) out.push(mapped);
  }
  return out;
}

export const SEVERITY_ORDER = Object.entries(VERDICT_META)
  .sort((a, b) => a[1].severity - b[1].severity)
  .map(([code]) => code);

export function groupVerdicts(plugins) {
  const groups = new Map();
  // 已拍板的插件不再出现在「更新/观察/高耗」组：它已退役，重复出现只会制造重复动作（专家 0.4.6 P0）。
  // 安全红线除外——停用前它仍是风险，必须继续可见。
  const decided = new Set(plugins.filter((plugin) => (plugin.verdicts ?? []).includes('DECIDED')).map((plugin) => plugin.name));
  const retiredNoise = new Set(['UPDATE_ISSUE', 'WATCH', 'IDLE_EXPENSIVE']);
  for (const plugin of plugins) {
    for (const code of plugin.verdicts ?? []) {
      if (retiredNoise.has(code) && decided.has(plugin.name)) continue;
      const bucket = groups.get(code) ?? [];
      bucket.push(plugin);
      groups.set(code, bucket);
    }
  }
  return SEVERITY_ORDER.filter((code) => groups.has(code)).map((code) => ({
    code,
    ...VERDICT_META[code],
    plugins: groups.get(code).sort((a, b) => (a.lensScore ?? 999) - (b.lensScore ?? 999)),
  }));
}

export function verdictLabel(code, locale = 'zh') {
  const meta = VERDICT_META[code];
  if (meta === undefined) return code;
  return locale === 'en' ? meta.en : meta.zh;
}

/** decisions.disableCandidates 支持字符串或 {name,reason,at}，统一成 name → {reason,at}。 */
export function decidedMap(config) {
  const list = config.decisions?.disableCandidates ?? [];
  const map = new Map();
  for (const entry of list) {
    if (typeof entry === 'string') map.set(entry, { reason: null, at: null });
    else if (entry && typeof entry.name === 'string') map.set(entry.name, { reason: entry.reason ?? null, at: entry.at ?? null });
  }
  return map;
}

/**
 * 建议码判定（0.3.0）。
 *
 * 与 0.2.x 的差别：
 * - 新增 IDLE_EXPENSIVE：脱离「必须 D 级」的限制，直接抓「贵而不用」；
 * - UPDATE_AVAILABLE / UPDATE_FAILED 合并成 UPDATE_ISSUE；
 * - 能力型红线（读凭据 + 联网这类组合）由 security 维度降级为提示，不再压 P0，由 capability 字段展示。
 */
export function verdictDetailsFor(plugin, ctx) {
  const { config, ops } = ctx;
  if (plugin.self) return { codes: [], blockedReasons: [] };
  const cfg = config.verdicts ?? {};
  const codes = new Set();
  const blocked = [];
  const block = (code, reason) => {
    if (blocked.some((entry) => entry.code === code && entry.reason === reason)) return;
    blocked.push({ code, reason });
  };
  const security = plugin.dims?.security ?? {};

  const securityReviewed = security.override !== null && security.override !== undefined;
  const securityRed = security.redLines?.length > 0 && security.band === 'red';
  if (securityRed && !securityReviewed && security.capabilityOnly !== true) {
    codes.add('P0_SECURITY');
  } else if (securityRed && securityReviewed) {
    block('P0_SECURITY', `已人工回填安全分 ${security.override}${security.overrideNote ? `（${security.overrideNote}）` : ''}`);
  } else if (securityRed && security.capabilityOnly === true) {
    block('P0_SECURITY', '能力型红线（仅能力组合提示，不压 P0）');
  }

  // 宽限期必须按**本机安装时间**算，不能按 npm 发布时间（第三轮 D9）：
  // 否则一个闲置重型插件只要每两周发个 patch，publishedAt 永远很新，就永久躲过闲置审查。
  const ageDays = (reference) => {
    if (reference === null || reference === undefined || reference === '') return Number.POSITIVE_INFINITY;
    const at = Date.parse(reference);
    return Number.isFinite(at) ? (Date.now() - at) / 86400000 : Number.POSITIVE_INFINITY;
  };
  const installedAge = ageDays(plugin.installedAt);
  const disableGraceDays = cfg.newPluginGraceDays ?? 30;
  // IDLE_EXPENSIVE 的宽限期更短：装机满 idleGraceDays(14) 天即可判定「装上就没用过」。
  const idleGraceDays = cfg.idleGraceDays ?? 14;

  const idleMaxCalls = cfg.idleMaxCalls ?? 3;
  const idleMinTokens = cfg.idleMinTokens ?? 1500;
  // bottleneck = 人工标注的「低频但刚需」：只有用户能判断，所以只有 override 才产生行为。
  // 它豁免 IDLE_EXPENSIVE / DISABLE_CANDIDATE（这两条判定只看「没在用」），
  // 但绝不豁免 P0_SECURITY 与 UPDATE_ISSUE —— 安全与版本问题与是否刚需无关。
  const bottleneck = plugin.srm === 'bottleneck';
  const idleCrossed = (plugin.calls ?? 0) <= idleMaxCalls && (plugin.tokens ?? 0) > idleMinTokens;
  if (idleCrossed && !bottleneck && installedAge >= idleGraceDays) {
    codes.add('IDLE_EXPENSIVE');
  } else if (idleCrossed && bottleneck) {
    block('IDLE_EXPENSIVE', '已由用户标为瓶颈型，豁免低频闲置建议');
  } else if (idleCrossed && !bottleneck && installedAge < idleGraceDays) {
    block('IDLE_EXPENSIVE', `安装未满 ${idleGraceDays} 天宽限期`);
  }

  const disableMaxLens = cfg.disableMaxLens ?? 50;
  const disableCrossed = (plugin.lensScore ?? 999) < disableMaxLens && (plugin.calls ?? 0) === 0;
  if (disableCrossed && !bottleneck && installedAge >= disableGraceDays) {
    codes.add('DISABLE_CANDIDATE');
  } else if (disableCrossed && bottleneck) {
    block('DISABLE_CANDIDATE', '已由用户标为瓶颈型，豁免停用候选');
  } else if (disableCrossed && !bottleneck && installedAge < disableGraceDays) {
    block('DISABLE_CANDIDATE', `安装未满 ${disableGraceDays} 天宽限期`);
  }

  const decided = decidedMap(config);
  const isDecided = decided.has(plugin.name);
  if (isDecided) {
    codes.delete('IDLE_EXPENSIVE');
    codes.delete('DISABLE_CANDIDATE');
    codes.delete('WATCH');
    codes.add('DECIDED');
  }
  // WATCH = 「能用但低于预期」：透镜分低于 65 的常规观察；已停用或拍板的由 DECIDED 分支处理。
  // 优先级（不可反转）：P0/IDLE/DISABLE 先占位 → 人工拍板的 DECIDED 覆盖它们 → WATCH 只在 codes 为空时兜底。
  // 也就是说「高耗低频（IDLE_EXPENSIVE）」一定压住「观察（WATCH）」，不会同时出现两个。
  const watchMaxLens = cfg.watchMaxLens ?? 65;
  const watchCrossed = plugin.lensScore !== null && plugin.lensScore !== undefined && plugin.lensScore < watchMaxLens;
  if (watchCrossed) {
    if (codes.size === 0 && !isDecided) codes.add('WATCH');
    else if (isDecided) block('WATCH', '已拍板，由 DECIDED 处理');
    else block('WATCH', `已有更高优先级建议：${[...codes].join('、')}`);
  }
  if (plugin.updateAvailable === true || (ops?.[plugin.name]?.failures ?? 0) > 0) codes.add('UPDATE_ISSUE');
  return { codes: [...codes], blockedReasons: blocked };
}

export function verdictsFor(plugin, ctx) {
  return verdictDetailsFor(plugin, ctx).codes;
}
