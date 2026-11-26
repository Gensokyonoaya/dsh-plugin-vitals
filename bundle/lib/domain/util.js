/** 维度函数共用的小工具。 */
import fs from 'node:fs';

export function clamp(value, min = 0, max = 100) {
  return Math.min(max, Math.max(min, value));
}

/**
 * 单插件「被追踪的 token」：工具面 + 常驻技能描述。
 * 历史落盘（signalsOf）与环比当前值必须调同一个函数，
 * 否则一边记 tokens、一边拿 tokens+staticTokens 比，每天都会误报暴涨。
 */
export function trackedTokens(plugin) {
  return (plugin?.tokens ?? 0) + (plugin?.staticTokens ?? 0);
}

/** 本机安装时间：operations.jsonl 的成功安装 > 包目录 mtime（都不是 npm 发布时间）。 */
export function installedAtOf(plugin, ops) {
  const fromOps = ops?.installedAt ?? null;
  if (typeof fromOps === 'string' && fromOps !== '') return fromOps;
  if (typeof plugin.dirMtime === 'number' && plugin.dirMtime > 0) return new Date(plugin.dirMtime).toISOString();
  return null;
}

export function installedAtSource(plugin, ops) {
  const fromOps = ops?.installedAt ?? null;
  if (typeof fromOps === 'string' && fromOps !== '') return 'operations.jsonl';
  if (typeof plugin.dirMtime === 'number' && plugin.dirMtime > 0) return 'package-mtime';
  return 'unknown';
}

/** 未归属工具只剩 1 个时不建议前缀规则：一个字面量不值得写进配置。 */
export function unattributedPrefix(tools, config) {
  const owner = config.toolOwnership?.unknownOwner ?? 'unattributed';
  const names = (tools ?? []).filter((tool) => tool.owner === owner).map((tool) => tool.name);
  if (names.length < 2) return '';
  return longestCommonPrefix(names);
}

/** 自身 client.js 体积：面板减负后要能证明自己在安全线内。 */
export function clientBytes() {
  try {
    return fs.statSync(new URL('../../client.js', import.meta.url)).size;
  } catch {
    return null;
  }
}

export function longestCommonPrefix(names) {
  const list = (names ?? []).filter((name) => typeof name === 'string' && name !== '');
  if (list.length === 0) return '';
  let prefix = list[0];
  for (const name of list.slice(1)) {
    let i = 0;
    while (i < prefix.length && i < name.length && prefix[i] === name[i]) i += 1;
    prefix = prefix.slice(0, i);
    if (prefix === '') break;
  }
  return prefix.length >= 3 ? prefix : '';
}

/** 等级计数（月报/面板用）。 */
export function countGrades(rows) {
  const counts = {};
  for (const row of rows) counts[row.grade] = (counts[row.grade] ?? 0) + 1;
  return counts;
}

export function fmtTokens(tokens) {
  if (!Number.isFinite(tokens)) return '—';
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}K`;
  return String(Math.round(tokens));
}

export function fmtCalls(calls) {
  return calls === 0 ? '0' : String(calls);
}

export function ageDays(iso) {
  if (iso === null || iso === undefined) return null;
  const days = (Date.now() - Date.parse(iso)) / 86400000;
  return Number.isFinite(days) ? days : null;
}
