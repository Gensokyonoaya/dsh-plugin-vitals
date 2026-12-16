/**
 * 形态专属透镜（绝对分 0–100）与同形态内的相对位置。
 *
 * 铁律：
 * - lensScore 是**绝对分**，由各维度分与形态权重算出；排名/百分位只能由它派生，绝不反过来用分位反推分数。
 * - 小样本时百分位没有意义：同形态不足 `minPeers`（默认 5）只给排名（peerRank），百分位为 null。
 */

function clamp(value, min = 0, max = 100) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function weighted(pairs) {
  let sum = 0;
  let weight = 0;
  for (const [value, w] of pairs) {
    if (typeof value !== 'number' || Number.isNaN(value) || w <= 0) continue;
    sum += value * w;
    weight += w;
  }
  return weight === 0 ? 0 : sum / weight;
}

/** UI 的成本是客户端字节（浏览器本地代码），不是模型 token。 */
export function clientCostScore(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return 100;
  if (bytes <= 16 * 1024) return 100;
  if (bytes <= 32 * 1024) return 85;
  if (bytes <= 48 * 1024) return 70;
  return 50;
}

/** 知识类插件的成本是常驻提示词（技能描述、静态注入），不是工具 schema。 */
export function staticCostScore(tokens) {
  if (!Number.isFinite(tokens) || tokens <= 0) return 100;
  if (tokens <= 800) return 92;
  if (tokens <= 2000) return 80;
  if (tokens <= 5000) return 62;
  if (tokens <= 10000) return 45;
  return 30;
}

/** 单次调用摊销：高频工具的「总额高」不等于「贵」，看每次调用摊到多少 token。 */
export function amortizedCostScore(tokens, calls) {
  const perCall = tokens / Math.max(1, calls ?? 0);
  if (!Number.isFinite(perCall) || perCall <= 0) return 100;
  if (perCall <= 80) return 100;
  if (perCall <= 200) return 90;
  if (perCall <= 500) return 75;
  if (perCall <= 1000) return 60;
  if (perCall <= 3000) return 40;
  return 20;
}

/**
 * 按形态算透镜分。
 * 每个形态的权重写在配置 `lenses.forms[form]`，这里只是缺省值（与 docs/DESIGN.md §4 对齐）。
 */
export function lensFor({ form, dims, tokens = 0, calls = 0, clientBytes = 0, staticTokens = 0, enabled = true, config }) {
  const security = dims?.security?.value;
  const benefit = dims?.benefit?.notApplicable === true ? null : dims?.benefit?.value;
  const reliability = dims?.reliability?.value;
  const maintenance = dims?.maintenance?.value;
  let value = 0;
  let detail = {};
  if (form === 'guardrail') {
    // 护栏看「在不在岗 + 有没有短板」：被停用等于不在岗；零调用按未观测 50，不白拿满分。
    const availability = enabled ? (calls > 0 ? 100 : 50) : 0;
    value = weighted([
      [security, 0.5],
      [reliability, 0.3],
      [availability, 0.2],
    ]);
    detail = { security, reliability, availability };
  } else if (form === 'ui') {
    const clientCost = clientCostScore(clientBytes);
    value = weighted([
      [maintenance, 0.5],
      [security, 0.3],
      [clientCost, 0.2],
    ]);
    detail = { maintenance, security, clientCost };
  } else if (form === 'knowledge') {
    const staticCost = staticCostScore(staticTokens);
    value = weighted([
      [benefit, 0.3],
      [security, 0.3],
      [maintenance, 0.2],
      [staticCost, 0.2],
    ]);
    detail = { benefit, security, maintenance, staticCost };
  } else if (form === 'gateway') {
    // 网关自己也可能很重：如果不看成本，多工具网关就成了「逃避成本审计的后门」。
    // 零调用时成本无法摊销，按未观测 50。
    const subServiceCost = calls > 0 ? amortizedCostScore(tokens, calls) : 50;
    value = weighted([
      [security, 0.3],
      [reliability, 0.3],
      [subServiceCost, 0.2],
      [maintenance, 0.2],
    ]);
    detail = { security, reliability, subServiceCost, maintenance };
  } else {
    // 执行型零调用：成本无法摊销，封顶 30，避免「0 次调用」拿到高摊销分。
    const amortized = calls > 0 ? amortizedCostScore(tokens, calls) : Math.min(30, amortizedCostScore(tokens, 1));
    value = weighted([
      [benefit, 0.4],
      [amortized, 0.25],
      [security, 0.2],
      [maintenance, 0.15],
    ]);
    detail = { benefit, amortized, security, maintenance };
  }
  return { value: clamp(Math.round(value * 10) / 10), detail, weightsSource: config?.lenses?.forms?.[form] ?? null };
}

/** 同形态内排名（1 起，分数相同按名字排序保证稳定）与百分位（样本足够才算）。 */
export function rankWithinForm(rows, { minPeers = 5 } = {}) {
  const groups = new Map();
  for (const row of rows) {
    const form = row?.form ?? 'execution';
    if (groups.has(form) === false) groups.set(form, []);
    groups.get(form).push(row);
  }
  for (const [, group] of groups) {
    const sorted = [...group].sort((a, b) => {
      const diff = (b.lensScore ?? 0) - (a.lensScore ?? 0);
      return diff !== 0 ? diff : String(a.name).localeCompare(String(b.name));
    });
    sorted.forEach((row, index) => {
      row.peerRank = index + 1;
      row.peerCount = sorted.length;
      row.peerPercentile =
        sorted.length >= minPeers ? Math.round(((sorted.length - index) / sorted.length) * 100) : null;
    });
  }
  return rows;
}
