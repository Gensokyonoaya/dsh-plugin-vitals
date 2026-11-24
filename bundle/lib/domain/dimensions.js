/**
 * 五维打分函数（从 score.js 拆出，专家裁定 C5：单文件 <12KB）。
 *
 * 每个函数只做「事实 → 0..100」的纯计算，不读磁盘、不看全局状态，
 * 这样权重/阈值变化只影响 defaults.json，测试也能逐个维度锁住行为。
 */
import { compareVersions, minorBehind } from './versions.js';
import { clamp } from './util.js';

/**
 * 效益：0.5 × 按工具数均摊的调用分 + 0.5 × 活跃天数占比（专家裁定 Q3/Q4）。
 *
 * 为什么去掉「绝对调用量」和「低频保底」：
 * - 绝对量会奖励「工具少、被脚本刷」的插件；
 * - 低频保底（1–5 次给 55 分）会把「装了 30 天只误触 1 次」的僵尸插件抬进 B 级。
 * 活跃天数 = 窗口内出现过 tool/call 的自然日数量（当天 ≥1 次即算），用占比表达「是否融入日常工作流」。
 */
export function benefitDimension(usageFacts, config, essential, extra = {}) {
  const cfg = config.benefit ?? {};
  const toolCount = Math.max(0, extra.toolCount ?? 0);
  const windowDays = Math.max(1, extra.windowDays ?? cfg.windowDays ?? 30);
  if (extra.degraded === true) {
    return { value: cfg.unmeasured ?? 60, untested: true, calls: 0, toolCount, activeDays: 0, degraded: true };
  }
  if (usageFacts === undefined) {
    return { value: cfg.unmeasured ?? 60, untested: true, calls: 0, toolCount, activeDays: 0 };
  }
  const calls = usageFacts.calls ?? 0;
  const activeDays = Math.min(windowDays, Math.max(0, usageFacts.activeDays ?? (calls > 0 ? 1 : 0)));
  const ratio = activeDays / windowDays;

  const pick = (tiers, input) => {
    let value = 0;
    for (const tier of [...(tiers ?? [])].sort((a, b) => b.min - a.min)) {
      if (input >= tier.min) {
        value = tier.score;
        break;
      }
    }
    return value;
  };

  const perToolScore = pick(cfg.perToolTiers, calls / Math.max(toolCount, 1));
  const activeScore = pick(cfg.activeDayTiers, ratio);
  let value = Math.round(0.5 * perToolScore + 0.5 * activeScore);
  if (essential) value = Math.max(value, cfg.essentialFloor ?? 70);
  return { value: clamp(value), calls, toolCount, perToolScore, activeScore, activeDays, activeRatio: Math.round(ratio * 1000) / 1000, untested: false };
}

/**
 * 成本：分段陡峭曲线（专家裁定 Q2）。
 *
 * 旧的 `100 - tokens/120` 到 12K 才归零，3.6K 的重型插件还能拿 70 分 —— 在 19.5K 的预算下
 * 单个插件占掉 20% 已经很重。现在：
 *   tokens ≤ softLimit(2000)：100 → 80（温和，避免小插件互踩）
 *   tokens >  softLimit     ：80 → 0（每多 1000 token 掉 20 分，hardLimit 6000 归零）
 */
export function costDimension(costFacts, config, usage) {
  const cfg = config.cost ?? {};
  if (costFacts === undefined) return { value: 70, untested: true, tokens: 0, toolCount: 0 };
  const tokens = costFacts.tokens ?? 0;
  const soft = cfg.softLimit ?? 2000;
  const hard = Math.max(soft + 1, cfg.hardLimit ?? 6000);
  let value;
  if (tokens <= soft) value = 100 - (tokens / soft) * (cfg.softPenalty ?? 20);
  else value = 80 - ((tokens - soft) / (hard - soft)) * 80;
  // 成本与效益联动（专家 D2）：高频主力插件（默认 30 天 ≥500 次）不该因为「工具面宽」被打成 D 级。
  // 不做特例豁免（不写死 dsh-ops），而是用「调用量」这条可解释的门槛锁下限，explain 会打印依据。
  const floorCfg = cfg.callsFloor ?? {};
  const calls = usage?.calls ?? 0;
  const floored = calls >= (floorCfg.minCalls ?? 500) && clamp(value) < (floorCfg.floor ?? 50);
  if (floored) value = floorCfg.floor ?? 50;
  return {
    value: clamp(value),
    tokens,
    toolCount: costFacts.toolCount ?? 0,
    staticTokens: costFacts.staticTokens ?? 0,
    untested: false,
    calls,
    flooredCalls: floored,
  };
}

export function reliabilityDimension(opsFacts, config, usageFacts) {
  const cfg = config.reliability ?? {};
  const failures = opsFacts?.failures ?? 0;
  const calls = usageFacts?.calls ?? 0;
  const errorRate = usageFacts?.errorRate ?? 0;
  // 运行时失败率是主体（调用越多越可信），装/更新失败是额外扣分；样本不足（<5 次调用）时不把 0 错误当满分。
  const base = calls > 0 ? 100 * (1 - errorRate) : 100;
  const value = clamp(base - failures * (cfg.installFailurePenalty ?? 15), 40, 100);
  const result = { value, failures, calls, errorRate };
  if (calls > 0 && calls < 5) result.lowSample = true;
  return result;
}

export function maintenanceDimension(marketFacts, installedVersion, config) {
  const cfg = config.maintenance ?? {};
  if (marketFacts === undefined || marketFacts.error !== undefined) {
    return { value: cfg.unmeasured ?? 60, untested: true, publishedAt: null, behind: 0 };
  }
  const publishedAt = marketFacts.publishedAt ?? marketFacts.modifiedAt ?? null;
  const days = publishedAt === null ? Number.POSITIVE_INFINITY : (Date.now() - Date.parse(publishedAt)) / 86400000;
  let value = cfg.unmeasured ?? 60;
  for (const band of cfg.bands ?? []) {
    if (band.maxDays === null || days <= band.maxDays) {
      value = band.score;
      break;
    }
  }
  const behind =
    installedVersion !== null && installedVersion !== undefined && marketFacts.latest !== null && marketFacts.latest !== undefined
      ? minorBehind(installedVersion, marketFacts.latest)
      : 0;
  if (behind >= (cfg.minorBehindThreshold ?? 2)) value -= cfg.minorBehindPenalty ?? 10;
  return { value: clamp(value), publishedAt, behind };
}

export function gradeOf(score, config) {
  const entries = Object.entries(config.grades ?? {}).sort((a, b) => b[1] - a[1]);
  for (const [grade, min] of entries) {
    if (score >= min) return grade;
  }
  return 'D';
}
