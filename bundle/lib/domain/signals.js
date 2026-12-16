/**
 * 跨期信号：从 history 的 period 里读「连续几期都没被处置/一直零调用」的插件。
 *
 * 与 history.js 的分工：history 只管「写账本」（daily/period、冷却期、裁剪），
 * signals 只管「读账本做判断」—— 这样 history 不会因为判定逻辑涨到 20KB，
 * 判定规则也能单独测（连续两期、DECIDED 豁免、不足 N 期返回空）。
 */
// DECIDED 不算「未处置」：用户已经拍板了，月报只是继续列出来直到插件被卸载。
export const PERSISTENT = new Set(['WATCH', 'DISABLE_CANDIDATE', 'IDLE_EXPENSIVE']);

function periodsOf(history) {
  const entries = Array.isArray(history?.entries) ? history.entries : [];
  return entries.filter((entry) => entry.kind === 'period');
}

function isUnresolved(signal) {
  return (signal?.codes ?? []).some((code) => PERSISTENT.has(code)) && (signal?.calls ?? 0) === 0;
}

/**
 * 从最新一期往回数「连续几期未处置」。
 * 专家 Q18：不强制结论，但要把「已连续挂起 N 期」一直高亮出来。
 */
function runLength(periods, name) {
  let count = 0;
  for (let index = periods.length - 1; index >= 0; index -= 1) {
    if (!isUnresolved(periods[index].signals?.[name])) break;
    count += 1;
  }
  return count;
}

/**
 * 连续 N 个**期**都在「观察/停用/高耗低频」且零调用 → 待办清零区。
 * 不足 N 期返回空：不允许用几天内的流水冒充「连续两期」。
 */
export function staleWatchlist(history, options = 2) {
  const stalePeriods = typeof options === 'number' ? options : Number(options?.stalePeriods ?? 2);
  const periods = periodsOf(history);
  const span = Math.max(2, stalePeriods);
  if (periods.length < span) return [];
  const newest = periods[periods.length - 1].signals ?? {};
  return Object.keys(newest).filter((name) => runLength(periods, name) >= span);
}

/** 月报「第一章节」数据：连续未处置的插件 + 连续期数 + 最近一期建议码。 */
export function todoSection(history, options = 2) {
  const names = staleWatchlist(history, options);
  const periods = periodsOf(history);
  const last = periods[periods.length - 1]?.signals ?? {};
  return names.map((name) => ({
    name,
    periods: runLength(periods, name),
    grade: last[name]?.grade ?? null,
    calls: last[name]?.calls ?? 0,
    codes: last[name]?.codes ?? [],
  }));
}
