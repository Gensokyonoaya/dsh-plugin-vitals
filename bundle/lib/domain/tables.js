/**
 * 面板/命令用的表格式渲染（成本、用量、市场）。原在 format.js，0.4.0 拆分控体积。
 */
import { ageDays, fmtCalls, fmtTokens } from './util.js';

export function costText(state, limit = 20) {
  const rows = state.plugins.slice().sort((a, b) => b.tokens - a.tokens).slice(0, limit);
  const header = state.totals.headerTokens;
  const unowned = Math.max(0, header - state.totals.toolTokens);
  const unattributed = state.totals.unattributed ?? { tools: 0, tokens: 0, prefix: '' };
  const lines = [
    `工具面成本 · 最近一次请求 ${fmtTokens(state.totals.latestTokens)} token；窗口内最宽 ${fmtTokens(header)}（其中宿主内置与未评分 bundle ${fmtTokens(unowned)}；排名按窗口内最大值，避免子会话窄 preset 采样抖动）`,
    `技能描述另计 ${fmtTokens(state.totals.staticTokens ?? 0)} token${unattributed.tools > 0 ? `｜未归属工具 ${unattributed.tools} 个 · ${fmtTokens(unattributed.tokens)} token${unattributed.prefix ? `（前缀 ${unattributed.prefix}*）` : ''}` : ''}`,
    '  token/请求  其中静态  工具数  占比   插件',
  ];
  for (const plugin of rows) {
    const toolTokens = Math.max(0, plugin.tokens - (plugin.staticTokens ?? 0));
    const share = header > 0 ? (toolTokens / header) * 100 : 0;
    lines.push(
      `  ${fmtTokens(plugin.tokens).padStart(9)} ${fmtTokens(plugin.staticTokens ?? 0).padStart(9)} ${String(plugin.toolCount).padStart(7)} ${share.toFixed(1).padStart(5)}%  ${plugin.name}`,
    );
  }
  return lines.join('\n');
}

export function usageText(state, limit = 20) {
  const rows = state.plugins.slice().sort((a, b) => b.calls - a.calls).slice(0, limit);
  const lines = [`近 ${state.windowDays} 天调用 · 合计 ${state.totals.calls} 次`, '  调用  错误率  最近使用  插件'];
  for (const plugin of rows) {
    const days = ageDays(plugin.lastUsedAt);
    lines.push(
      `  ${String(plugin.calls).padStart(4)}  ${(plugin.errorRate * 100).toFixed(0).padStart(5)}%  ${(days === null ? '—' : `${days.toFixed(0)}d 前`).padStart(9)}  ${plugin.name}`,
    );
  }
  return lines.join('\n');
}

export function marketText(state, limit = 20) {
  // 「有可用更新」与「查不到市场信息」是两件事：fetch 失败 / 非 npm 来源的插件不列进取舍清单，
  // 否则一次网络抖动就会让面板看起来「有一堆要更新」。
  const updates = state.plugins.filter((plugin) => plugin.updateAvailable);
  const unknown = state.plugins.filter(
    (plugin) => !plugin.updateAvailable && (plugin.latest === null || plugin.latest === undefined),
  );
  const lines = [];
  if (updates.length === 0) {
    lines.push(`所有可查询的插件都在最新版本（${state.plugins.length - unknown.length} 个）。`);
  } else {
    lines.push(`有可用更新（${updates.length}）：`);
    for (const plugin of updates.slice(0, limit)) {
      const published = plugin.publishedAt === null ? "—" : plugin.publishedAt.slice(0, 10);
      const state_ = plugin.enabled === false ? "（已停用）" : "";
      lines.push(`  ${plugin.name}${state_}  ${plugin.version ?? "?"} → ${plugin.latest}  发布 ${published}  落后 ${plugin.dims.maintenance.behind} minor`);
    }
  }
  if (unknown.length > 0) {
    lines.push(`市场信息未取到（${unknown.length}）：${unknown.slice(0, limit).map((plugin) => plugin.name).join("、")} —— 非 npm 来源或本次查询失败，不计入更新清单`);
  }
  return lines.join("\n");
}
/** 半自动执行：只打印可复制命令，插件自己不执行（第三轮「只读→干预」）。 */
