/**
 * 汇总口径：总量、软预算与准入门禁、自身预算。
 *
 * 都是「把已算好的行汇总成几个数」，不含评分逻辑，也不改任何一行 —— 所以可以单独测。
 */

export function totalsOf({ rows, bag, config, unattributedPrefix }) {
  const unattributedEntry = bag.cost?.byOwner?.[config.toolOwnership?.unknownOwner ?? 'unattributed'];
  const enabledRows = rows.filter((row) => row.enabled !== false);
  const enabledToolTokens = Math.round(
    enabledRows.reduce((sum, row) => sum + Math.max(0, Math.round((row.tokens ?? 0) - (row.staticTokens ?? 0))), 0),
  );
  const enabledStaticTokens = Math.round(enabledRows.reduce((sum, row) => sum + Math.round(row.staticTokens ?? 0), 0));
  return {
    plugins: rows.length,
    enabled: rows.filter((row) => row.enabled).length,
    tools: rows.reduce((sum, row) => sum + row.toolCount, 0),
    toolTokens: Math.round(rows.reduce((sum, row) => sum + row.tokens, 0)),
    staticTokens: Math.round(rows.reduce((sum, row) => sum + (row.staticTokens ?? 0), 0)),
    userSkillTokens: Math.round(bag.cost?.userSkills?.tokens ?? 0),
    unattributed: {
      tools: unattributedEntry?.toolCount ?? 0,
      tokens: unattributedEntry?.tokens ?? 0,
      prefix: unattributedPrefix(bag.cost?.tools, config),
    },
    calls: rows.reduce((sum, row) => sum + row.calls, 0),
    headerTokens: Math.round(bag.cost?.headerTokens ?? bag.cost?.totalTokens ?? 0),
    headerTokensRaw: Math.round(bag.cost?.headerTokensRaw ?? bag.cost?.totalTokens ?? 0),
    latestTokens: Math.round(bag.cost?.latestTokens ?? 0),
    latestTools: bag.cost?.latestTools ?? 0,
    enabledToolTokens,
    enabledStaticTokens,
    anchorTokens: Math.round(enabledToolTokens + enabledStaticTokens),
    windowPeakTokens: Math.round(bag.cost?.windowPeakTokens ?? 0),
  };
}

/**
 * 软预算与准入门禁：插件没有执行权，所以这里只说「该不该装」，不执行。
 * - p0-unverified：还有没核实的安全红线 → 新装先别加；
 * - over-budget：超过软预算 → 一进一出。
 */
export function admissionOf(state, config, decidedNames) {
  const budget = Math.round(config.budget?.latestTokens ?? 24000);
  const latest = Math.round(state.totals?.latestTokens ?? 0);
  const windowPeak = Math.round(state.totals?.windowPeakTokens ?? 0);
  const anchor = Math.round(state.totals?.anchorTokens ?? latest);
  const blockReasons = [];
  if (state.plugins.some((row) => row.verdicts.includes('P0_SECURITY'))) blockReasons.push('p0-unverified');
  if (anchor > budget) blockReasons.push('over-budget');
  return {
    overBudget: anchor > budget,
    budget,
    latestTokens: latest,
    windowPeakTokens: windowPeak,
    anchorTokens: anchor,
    blockReasons,
    swaps: decidedNames,
  };
}
