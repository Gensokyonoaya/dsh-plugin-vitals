// 结账节奏（专家 Q19）：从 history 的 period 推导「距上次结账多少天、是否已过冷却期」。
// 0.4.7 从 history.js 拆出，history.js 只负责写账本。

/** 最近一次结账（period）的时间；没有结过账返回 null。 */
export function lastPeriodAt(history) {
  const entries = Array.isArray(history?.entries) ? history.entries : [];
  const periods = entries.filter((entry) => entry.kind === 'period');
  const last = periods[periods.length - 1];
  return last?.at ?? null;
}

/** 结账节奏：距上次 period 多少天、是否已过冷却期（工具内提示用）。 */
export function cadenceOf(history, config) {
  const lastAt = lastPeriodAt(history);
  const cooldownDays = Math.max(1, config?.history?.cooldownDays ?? 7);
  const daysSince = lastAt === null ? null : Math.floor((Date.now() - Date.parse(lastAt)) / 86400000);
  return { lastPeriodAt: lastAt, daysSince, cooldownDays, due: daysSince === null ? true : daysSince >= cooldownDays };
}
