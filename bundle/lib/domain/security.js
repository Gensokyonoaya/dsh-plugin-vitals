/**
 * 安全维度与「固有权限」拆分（专家裁定 Q5 / 第三轮 C5）。
 *
 * 为什么拆出来：
 * - trust-check 把「能联网 + 能读文件」「明文 http」「字面 IP」这类**能力组合**一律标红，
 *   它们说明「权限面宽」，不是「有漏洞」；把能力和缺陷混在一个分数里，会让十几个正常插件
 *   集体掉进 B/C 级（狼来了），也会让真正的漏洞被稀释。
 * - 所以这里做两件事：`securityDimension` 给分（能力型只兜底不压级），
 *   `capabilityOf` 给独立的「权限面」标签（面板/explain 展示），
 *   `gateOf` 只负责「红线 + 无人核实 → 等级压顶」这一条闸门。
 */
import { clamp } from './util.js';

export function securityDimension(trustFacts, config) {
  const cfg = config.security ?? {};
  if (trustFacts === undefined) return { value: cfg.unmeasured ?? 55, untested: true, band: 'unknown', redLines: [] };
  const band = trustFacts.band ?? 'unknown';
  const override = cfg.overrides?.[trustFacts.name];
  // 人工回填可写成数字，或写成 { score, note } 以便把「为什么这么判」留在数据里（explain 会打印 note）。
  const overrideScore =
    typeof override === 'number' ? override : typeof override?.score === 'number' ? override.score : undefined;
  const overrideNote = typeof override === 'object' && override !== null ? override.note : undefined;
  const score = typeof trustFacts.score === 'number' ? trustFacts.score : null;
  // 取值优先级：人工回填 > 扫描器连续评分 > 等级映射。
  // 用连续分是因为扫描器的 red 覆盖了 0–59 一大片，全压 30 会把 18 分和 43 分抹平；
  // 评分本身已含扣分项，故有 score 时不再叠加红线惩罚。
  const base =
    overrideScore !== undefined
      ? overrideScore
      : score !== null
        ? score
        : typeof cfg[band] === 'number'
          ? cfg[band]
          : (cfg.unmeasured ?? 55);
  const redLines = Array.isArray(trustFacts.redLines) ? trustFacts.redLines : [];
  const penalty = score === null && redLines.length > 0 && overrideScore === undefined ? (cfg.unverifiedRedLinePenalty ?? 20) : 0;
  const capabilityOnly = isCapabilityOnly(redLines, overrideScore);
  const floor = Number.isFinite(cfg.capabilityOnlyFloor) ? cfg.capabilityOnlyFloor : 70;
  const value = capabilityOnly ? Math.max(clamp(base - penalty), floor) : clamp(base - penalty);
  const gated = gateOf({ score, redLines, override: overrideScore ?? null, capabilityOnly }, config).gated;
  return {
    value,
    untested: band === 'unknown',
    band,
    score,
    redLines,
    override: overrideScore ?? null,
    overrideNote: overrideNote ?? null,
    gated,
    capabilityOnly,
  };
}

/**
 * 红线是否属于「能力型」（联网/凭据/明文 http/字面 IP），而不是漏洞型。
 *
 * 例外：「读凭据/密钥」+「联网外发」同时出现时**不算**能力型。这是数据外泄型插件的
 * 典型组合，若按能力面兜底到 70 分并免掉闸门，等于把最需要人看一眼的组合自动放行。
 * 单能力（只会联网，或只会读本地文件）仍走兜底；组合能力要求一次性人工核实
 * （0.5.0 会把它接到对话确认写入账本，0.4.1 先压 C + 出 P0）。
 */
export function isCapabilityOnly(redLines, overrideScore) {
  if (overrideScore !== undefined) return false;
  if (!Array.isArray(redLines) || redLines.length === 0) return false;
  const lines = redLines.map((line) => String(line));
  const capabilityRe = /credential|network|literal ip|plaintext|http:\/\/|secret/i;
  if (!lines.every((line) => capabilityRe.test(line))) return false;
  const hasCredential = lines.some((line) => /credential|secret/i.test(line));
  const hasNetwork = lines.some((line) => /network|literal ip|plaintext|http:\/\//i.test(line));
  return !(hasCredential && hasNetwork);
}

/**
 * 安全闸门：红线存在、扫描器没有连续分、也没人核实过、且不是纯能力型 → 等级压到 ceiling（默认 C）。
 * 压 C 而不是 D：多数红线只是「能力面宽」，需要人看一眼，但不该直接进停用候选。
 */
export function gateOf(security, config) {
  const gate = config?.security?.gate ?? {};
  const gated =
    security?.gated === true ||
    (security?.score === null && (security?.redLines ?? []).length > 0 && security?.override === null && security?.capabilityOnly !== true);
  return { gated, enabled: gate.enabled !== false, ceiling: gate.ceiling ?? 'C' };
}

/**
 * 固有权限（capability risk）：只展示、不直接扣分。
 * 依据 trust-check 的 capabilities 列表归类，缺数据时记 unknown。
 */
export function capabilityOf(trustFacts, config) {
  const caps = Array.isArray(trustFacts?.capabilities) ? trustFacts.capabilities : [];
  const text = caps.join(' ').toLowerCase();
  const hasNet = /network|http|fetch|socket/.test(text);
  const hasFs = /file|fs|path|read|write|exec|shell|process|credential|secret/.test(text);
  let level = 'unknown';
  if (caps.length > 0) {
    if (hasNet && hasFs) level = 'high';
    else if (hasNet || hasFs) level = 'medium';
    else level = 'low';
  }
  const cfg = config?.capability ?? {};
  return {
    level,
    label: (cfg.labels ?? {})[level] ?? level,
    reasons: caps.slice(0, 6),
  };
}
