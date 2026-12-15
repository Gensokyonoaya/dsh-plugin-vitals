/**
 * 历史与跨期信号：state 是「这一次」的快照，history 才是「趋势」。
 *
 * 0.4.1 起采用「弹性时钟」（专家 Q9/Q10/§5）：
 * - daily：每个自然日最多一条，按 `period = YYYY-MM-DD` 去重（当天先 scan 后 report 再 scan 也只留一条）；
 * - period：由 report 显式结账。距上一条 period 不足 `history.cooldownDays`（默认 7 天）时**覆盖**它，
 *   超过冷却期才另起一条 —— 一天点十次月报不会产生十条「期」，也不会因为跨月就强行结账。
 *
 * 「连续两期」只锚定 period —— 几天的 daily 流水不再能冒充「连续两期」。
 * 淘汰按 period 与 daily / period 分别裁剪，period 不会被日常扫描挤掉（专家 Q10）。
 */

const DAILY_LIMIT = 120;
// DECIDED 不算「未处置」：用户已经拍板了，月报只是继续列出来直到插件被卸载。
import { PERSISTENT } from './signals.js';
import { trackedTokens } from './util.js';
const HISTORY_VERSION = 4;

function localDate(input = Date.now()) {
  const date = input instanceof Date ? input : new Date(input);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 旧 v2 条目补默认值；不改磁盘。 */
function migrateEntry(entry, formulaVersion) {
  const base =
    entry.kind === 'daily' || entry.kind === 'period'
      ? entry
      : { ...entry, kind: 'daily', period: localDate(entry.at), formulaVersion: '0.2', weights: null };
  return { ...base, formulaVersion: base.formulaVersion ?? formulaVersion, weights: base.weights ?? null };
}

/**
 * 裁剪：daily 与 period 分槽保留。
 * 0.4.0 的 `entries.slice(-120)` 会让整月扫描把 period 全部挤出窗口，趋势章节随之消失。
 */
function trim(entries, config) {
  const dailyLimit = DAILY_LIMIT;
  const periodLimit = Math.max(2, config?.history?.periodRetention ?? 200);
  const daily = entries.filter((entry) => entry.kind !== 'period').slice(-dailyLimit);
  const period = entries.filter((entry) => entry.kind === 'period').slice(-periodLimit);
  return [...daily, ...period].sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

function normalize(doc, today, formulaVersion, config) {
  const entries = Array.isArray(doc?.entries) ? doc.entries.map((entry) => migrateEntry(entry, formulaVersion)) : [];
  entries.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  // 同一天只留最后一条 daily：v2 迁移会把每条旧记录都补成 daily（period=当天），
  // 若只靠 appendDaily 覆盖，历史上同一天的旧条目会残留成十几条。
  const byPeriod = new Map();
  const collapsed = [];
  for (const entry of entries) {
    if (entry.kind !== 'daily') {
      collapsed.push(entry);
      continue;
    }
    const key = entry.period ?? localDate(entry.at);
    const index = byPeriod.get(key);
    if (index === undefined) {
      byPeriod.set(key, collapsed.length);
      collapsed.push({ ...entry, period: key });
    } else {
      collapsed[index] = { ...entry, period: key }; // 当天最后一条胜出
    }
  }
  collapsed.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return { version: HISTORY_VERSION, entries: trim(collapsed, config) };
}

export async function readHistory(runtime, options = {}) {
  const doc = await runtime.io.readJson(runtime.paths.history, null);
  const formulaVersion = options.formulaVersion ?? runtime.config?.scoring?.formulaVersion ?? '0.5.1';
  return normalize(doc, options.today ?? localDate(), formulaVersion, runtime.config);
}

function signalsOf(state) {
  const signals = {};
  for (const plugin of state.plugins ?? []) {
    signals[plugin.name] = {
      grade: plugin.grade,
      calls: plugin.calls,
      codes: plugin.verdicts ?? [],
      score: plugin.score,
      // 环比基线必须能落盘：只存 grade/calls 的话，「战略插件 token 暴涨」永远算不出来。
      tokens: trackedTokens(plugin),
    };
  }
  return signals;
}

function verdictCounts(state) {
  const counts = {};
  for (const plugin of state.plugins ?? []) {
    for (const code of plugin.verdicts ?? []) counts[code] = (counts[code] ?? 0) + 1;
  }
  return counts;
}

/** 拒出分（日志格式异常）的残缺状态不写入历史，避免污染趋势或误触发待办。 */
function persistable(state) {
  return state.refused === undefined || state.refused === null;
}

/**
 * 写当天的 daily：按 `(kind === 'daily' && period === today)` 在整段数组里查找并覆盖。
 * 不能只看 entries.at(-1) —— 当天可能已经插入过一条 period，末条就不再是 daily。
 */
export async function appendDaily(runtime, state, options = {}) {
  const formulaVersion = options.formulaVersion ?? runtime.config?.scoring?.formulaVersion ?? '0.5.1';
  const weights = runtime.config?.weights ?? null;
  const doc = await readHistory(runtime, { formulaVersion, today: options.today });
  const at = state.generatedAt ?? new Date().toISOString();
  const today = options.today ?? localDate(at);
  if (!persistable(state)) return doc;
  const entry = {
    at,
    kind: 'daily',
    period: today,
    formulaVersion,
    weights,
    profile: state.profile?.name ?? runtime.profile?.name ?? null,
    totals: state.totals,
    signals: signalsOf(state),
    verdicts: verdictCounts(state),
  };
  const index = doc.entries.findIndex((item) => item.kind === 'daily' && item.period === today);
  if (index >= 0) doc.entries[index] = entry;
  else doc.entries.push(entry);
  doc.entries = trim(doc.entries, runtime.config);
  await runtime.io.writeJson(runtime.paths.history, doc);
  return doc;
}

/**
 * 结账一期：冷却期内重复结账**覆盖同一条 period**，冷却期外才新建。
 * 这样「今天点了一次月报、明天又点一次」不会产生两条期，也不会把「连续两期」稀释掉。
 */
export async function closePeriod(runtime, state, options = {}) {
  const formulaVersion = options.formulaVersion ?? runtime.config?.scoring?.formulaVersion ?? '0.5.1';
  const weights = runtime.config?.weights ?? null;
  const cooldownDays = Math.max(1, runtime.config?.history?.cooldownDays ?? 7);
  const at = options.at ?? new Date().toISOString();
  const doc = await readHistory(runtime, { formulaVersion, today: localDate(at) });
  if (!persistable(state)) return doc;
  const entry = {
    at,
    kind: 'period',
    period: localDate(at),
    formulaVersion,
    weights,
    profile: state.profile?.name ?? runtime.profile?.name ?? null,
    totals: state.totals,
    signals: signalsOf(state),
    verdicts: verdictCounts(state),
  };
  const periods = doc.entries.filter((item) => item.kind === 'period');
  const last = periods[periods.length - 1];
  const elapsedMs = last ? Date.parse(at) - Date.parse(last.at) : Number.POSITIVE_INFINITY;
  const withinCooldown = last !== undefined && Number.isFinite(elapsedMs) && elapsedMs < cooldownDays * 86400000;
  if (withinCooldown) {
    entry.period = last.period; // 冷却期内继续沿用同一个期标签
    const index = doc.entries.indexOf(last);
    doc.entries[index] = entry;
  } else {
    doc.entries.push(entry);
  }
  doc.entries = trim(doc.entries, runtime.config);
  await runtime.io.writeJson(runtime.paths.history, doc);
  return doc;
}

/** 兼容旧调用名（0.3.0 的 appendHistory 语义 = 写一条 daily）。 */
export const appendHistory = appendDaily;

/**
 * 单插件 token 基线：过去 `days` 天 daily 里 `signals[name].tokens` 的均值。
 * 没有历史（刚启用/旧账本没这个字段）就返回 null —— 宁可不出环比，也不拿 0 做分母。
 */
export function baselineTokens(doc, name, options = {}) {
  const days = Math.max(1, options.days ?? 7);
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const today = localDate(now);
  const sinceMs = now.getTime() - days * 86400000;
  const samples = [];
  for (const entry of doc?.entries ?? []) {
    if (entry.kind !== 'daily') continue;
    const period = entry.period ?? localDate(entry.at);
    if (period >= today) continue; // 今天只算「当前值」，不进基线
    const at = Date.parse(`${period}T00:00:00`);
    if (!Number.isFinite(at) || at < sinceMs) continue;
    const value = entry.signals?.[name]?.tokens;
    if (typeof value === 'number' && Number.isFinite(value)) samples.push(value);
  }
  if (samples.length === 0) return null;
  return Math.round(samples.reduce((sum, value) => sum + value, 0) / samples.length);
}

/** 跨期判定在 signals.js（只读账本）；这里保留再导出，避免调用方改动。 */
export { PERSISTENT, staleWatchlist, todoSection } from './signals.js';

export { localDate, HISTORY_VERSION };

export { lastPeriodAt, cadenceOf } from './cadence.js';
