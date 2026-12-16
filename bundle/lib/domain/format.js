/**
 * 文本渲染：工具与命令共用的纯函数层（不碰 fs、不调宿主）。
 *
 * 输出纪律：默认只给 top N 与汇总；要全量走 report（写文件）或 limit 参数。
 */
import { groupVerdicts, verdictLabel } from './verdict.js';
import { ageDays, fmtCalls, fmtTokens } from './util.js';
import { executeHint, admissionBlock } from './hints.js';

const BAR = (value, width = 10) => {
  const filled = Math.round((Math.max(0, Math.min(100, value)) / 100) * width);
  return '█'.repeat(filled) + '░'.repeat(width - filled);
};

/** 0.5.5 起不再有跨物种总分：只展示形态内透镜分。 */
function lensStr(plugin) {
  if (plugin.lensScore === null || plugin.lensScore === undefined) return '—';
  return String(Math.round(plugin.lensScore));
}

const HEALTH_ZH = { blocked: '阻断', action: '待行动', watch: '观察', healthy: '健康' };

function healthLine(state) {
  const counts = state.totals?.byHealth ?? {};
  return `健康分布：阻断 ${counts.blocked ?? 0} / 待行动 ${counts.action ?? 0} / 观察 ${counts.watch ?? 0} / 健康 ${counts.healthy ?? 0}`;
}

function selfBudgetLine(state) {
  const budget = state.selfBudget ?? {};
  const client = typeof budget.clientBytes === 'number' ? `${(budget.clientBytes / 1024).toFixed(1)}KB` : '—';
  return `自身预算：工具面 ${fmtTokens(budget.toolTokens ?? 0)} token/请求，面板 client.js ${client}`;
}

/** 格式未识别时拒绝出总分：宁可缺席，不可误导（第三轮 C1）。 */
function refusedNotice(state) {
  if (state?.refused === null || state?.refused === undefined) return null;
  const detail = state.refused.detail ?? state.refused.reason ?? 'unknown';
  return `⚠ 本期不出总分：日志格式未识别（${detail}），仅出未受日志影响的维度（安全、维护）`;
}

export function statusText(state, scan = null) {
  const total = state.totals;
  const lines = [
    `插件管家 · profile ${state.profile.name} · ${state.generatedAt}`,
    `插件 ${total.plugins} 个（启用 ${total.enabled}）｜工具 ${total.tools} 个｜工具面：最近一次请求 ${fmtTokens(total.latestTokens)} token（窗口最宽 ${fmtTokens(total.headerTokens)}；排名按启用插件上限 ${fmtTokens(total.toolTokens)}）｜技能描述 ${fmtTokens(total.staticTokens ?? 0)}${(total.userSkillTokens ?? 0) > 0 ? `（用户级另计 ${fmtTokens(total.userSkillTokens)}）` : ''}`,
    `窗口 ${state.windowDays} 天调用 ${total.calls} 次｜${healthLine(state)}`,
  ];
  const unattributed = total.unattributed ?? { tools: 0, tokens: 0, prefix: '' };
  if (unattributed.tools > 0) {
    lines.push(
      `未归属工具 ${unattributed.tools} 个 · ${fmtTokens(unattributed.tokens)} token${unattributed.prefix ? `（名字前缀 ${unattributed.prefix}*，可在 toolOwnership.rules 补规则）` : ''}`,
    );
  }
  if (scan?.running === true) {
    const startedMs = scan.startedAt ? Date.parse(scan.startedAt) : NaN;
    const elapsed = Number.isFinite(startedMs) ? `，已跑 ${Math.max(0, Math.round((Date.now() - startedMs) / 1000))} 秒` : '';
    lines.push(`扫描中 ${scan.done}/${scan.total || '?'}${scan.current ? `（正在 ${scan.current}）` : ''}${elapsed}`);
  } else if (scan?.aborted === true) {
    // 宿主重启会留下「未完成」的进度文件：pid 不匹配说明它已经是僵尸，别让人一直等。
    lines.push(`上次扫描中断（进程已不在），status 读的是上次结果；要重扫请 scan force`);
  } else if (scan?.error) {
    lines.push(`上次扫描失败：${scan.error}`);
  }
  const refused = refusedNotice(state);
  if (refused !== null) {
    lines.push(refused);
  } else if (state.degradation?.sessions) {
    lines.push(`⚠ 会话日志格式异常（${state.degradation.sessions}），调用量与效益按未测处理，请先修采集器`);
  }
  const caps = state.plugins.reduce((acc, p) => {
    const level = p.capability?.level ?? 'unknown';
    if (['high', 'medium', 'low'].includes(level)) acc[level] = (acc[level] ?? 0) + 1;
    return acc;
  }, {});
  if (Object.keys(caps).length > 0) {
    lines.push(`能力面：高 ${caps.high ?? 0} / 中 ${caps.medium ?? 0} / 低 ${caps.low ?? 0}（只作提示，不直接扣分）`);
  }
  const srm = state.totals?.bySrm ?? {};
  if (Object.keys(srm).length > 0) {
    lines.push(`供应组合：战略 ${srm.strategic ?? 0} / 杠杆 ${srm.leverage ?? 0} / 瓶颈 ${srm.bottleneck ?? 0} / 常规 ${srm.routine ?? 0}（瓶颈只能人工标注）`);
  }
  const advice = groupVerdicts(state.plugins);
  if (advice.length === 0) {
    lines.push('当前没有需要处置的建议。');
  } else {
    lines.push('待处理建议：');
    for (const group of advice) {
      lines.push(`  [${group.code}] ${group.zh} · ${group.plugins.length} 个：${group.plugins.slice(0, 5).map((p) => p.name).join('、')}`);
    }
  }
  const warnCount = state.warnings.length;
  if (Array.isArray(state.todo) && state.todo.length > 0) {
    const detail = state.todo.slice(0, 5).map((item) => `${item.name}（${item.periods ?? 2} 期）`).join('、');
    const more = state.todo.length > 5 ? ` 等 ${state.todo.length} 个` : '';
    lines.push(`连续挂起「观察/停用」且零调用：${detail}${more} —— 建议本期给出结论（写 decisions 或标 essential）`);
  }
  const cadence = state.cadence;
  if (cadence !== undefined && cadence !== null) {
    lines.push(
      cadence.lastPeriodAt === null
        ? `尚未结账：跑一次 report 即结一期（冷却期 ${cadence.cooldownDays} 天，期内重复结账只覆盖同一期）`
        : `${cadence.due === true ? '⏰ 该结账了：' : ''}距上次结账 ${cadence.daysSince} 天（冷却期 ${cadence.cooldownDays} 天）${cadence.due === true ? '，跑一次 report 结本期' : '，期内结账会覆盖同一期'}`,
    );
  }
  lines.push(selfBudgetLine(state));
  if (warnCount > 0) lines.push(`采集告警 ${warnCount} 条（详见 scan）`);
  return lines.join('\n');
}

/** 工具面列：界面类插件没有工具 token，显示 client.js 体积，避免整列空白。 */
function costCell(plugin) {
  const bytes = plugin.clientBytes ?? 0;
  if ((plugin.tokens ?? 0) === 0 && bytes > 0) return `${(bytes / 1024).toFixed(1)}KB`;
  return fmtTokens(plugin.tokens ?? 0);
}

export function scanText(state, limit = 20) {
  const lines = [statusText(state)];
  lines.push('', `体检（按透镜分升序，前 ${Math.min(limit, state.plugins.length)}/${state.plugins.length}）：`);
  lines.push('  健康   形态      透镜  安全 效益 成本 可靠 维护  工具面   调用 插件');
  for (const plugin of state.plugins.slice(0, limit)) {
    const d = plugin.dims;
    lines.push(
      `  ${(HEALTH_ZH[plugin.health] ?? plugin.health ?? '—').padEnd(4)}  ${String(plugin.form ?? 'execution').padEnd(9)} ${lensStr(plugin).padStart(4)}  ${String(Math.round(d.security.value)).padStart(4)} ${(d.benefit.notApplicable === true ? '   —' : String(Math.round(d.benefit.value)).padStart(4))} ${String(Math.round(d.cost.value)).padStart(4)} ${String(Math.round(d.reliability.value)).padStart(4)} ${String(Math.round(d.maintenance.value)).padStart(4)}  ${costCell(plugin).padStart(6)} ${fmtCalls(plugin.calls).padStart(6)} ${plugin.name}${plugin.enabled ? '' : '（已停用）'}`,
    );
  }
  if (state.self !== null) {
    lines.push('', `自身：${state.self.name}@${state.self.version} 工具面 ${fmtTokens(state.self.tokens)} token（单列、不参与评分）`);
  }
  if (state.warnings.length > 0) {
    lines.push('', '告警：');
    for (const warning of state.warnings.slice(0, 10)) lines.push(`  - ${warning}`);
  }
  return lines.join('\n');
}

export function verdictText(state, limit = 20) {
  const groups = groupVerdicts(state.plugins);
  const head = admissionBlock(state);
  if (groups.length === 0) return [...head, '没有建议。'].join('\n');
  const lines = [...head];
  for (const group of groups) {
    lines.push(`[${group.code}] ${group.zh}（${group.plugins.length}）`);
    lines.push(`  处置：${group.advice}`);
    for (const plugin of group.plugins.slice(0, limit)) {
      lines.push(`  - ${plugin.name}@${plugin.version ?? '?'} 透镜 ${lensStr(plugin)} 工具面 ${fmtTokens(plugin.tokens)} 调用 ${plugin.calls}`);
      if (group.code === 'DECIDED') {
        lines.push('    复制到会话执行（插件不会自己执行）：');
        lines.push(...executeHint(plugin));
      }
    }
  }
  return lines.join('\n');
}

export function explainText(state, name) {
  const plugin = state.plugins.find((p) => p.name === name) ?? (state.self?.name === name ? state.self : undefined);
  if (plugin === undefined) return `没找到插件 ${name}（可能是未安装或名字拼错）`;
  const d = plugin.dims;
  const b = d.benefit;
  const benefitDetail =
    b.notApplicable === true
      ? `不适用：无工具表面，近 ${state.windowDays} 天调用量无法衡量`
      : `近 ${state.windowDays} 天 ${plugin.calls} 次调用、活跃 ${b.activeDays ?? 0} 天（${Math.round((b.activeRatio ?? 0) * 100)}%）；均摊 ${b.perToolScore}（${b.toolCount} 个工具，${(plugin.calls / Math.max(b.toolCount, 1)).toFixed(1)} 次/工具）+ 活跃 ${b.activeScore} → ${Math.round(b.value)}`;
  const lines = [
    `${plugin.name}@${plugin.version ?? '?'} · ${plugin.form} · 透镜 ${lensStr(plugin)} · ${HEALTH_ZH[plugin.health] ?? plugin.health ?? '—'}${plugin.self ? '（自身）' : ''}`,
    `  形态 ${plugin.form}（${plugin.formSource === 'override' ? '用户指定' : '自动推断'}）+ 供应组合 ${plugin.srm}（${plugin.srmSource === 'override' ? '用户指定' : '自动推断'}）；透镜 ${plugin.lensScore} 分${plugin.self ? '' : `，同形态第 ${plugin.peerRank ?? '—'}/${plugin.peerCount ?? '—'}${plugin.peerPercentile === null || plugin.peerPercentile === undefined ? '' : `（前 ${plugin.peerPercentile}%）`}`}`,
    `  形态证据：${(plugin.formEvidence ?? []).join('；')}`,
    ...(plugin.srm === 'bottleneck' ? ['  已由用户标为瓶颈型，豁免低频闲置建议（P0 安全与版本更新仍照常提示）'] : []),
    ...(plugin.spike ? [`  工具面环比：${fmtTokens(plugin.spike.current)} / 基线 ${fmtTokens(plugin.spike.baseline)}（${plugin.spike.change >= 0 ? '+' : ''}${plugin.spike.change}%）${plugin.spike.alarm === true ? ' —— 明显上涨，确认是否为预期增长' : ''}`] : []),
    `  安全 ${Math.round(d.security.value)}（band=${d.security.band}${d.security.score !== null && d.security.score !== undefined ? `，扫描分 ${d.security.score}` : ''}${d.security.override !== null && d.security.override !== undefined ? '，人工回填' : ''}${d.security.redLines.length > 0 ? `，红线 ${d.security.redLines.length} 条` : ''}）`,
    ...(d.security.overrideNote ? [`    回填理由：${d.security.overrideNote}`] : []),
    `  效益 ${Math.round(d.benefit.value)}（${benefitDetail}）`,
    d.cost.disabled === true
      ? `  成本 ${Math.round(d.cost.value)}（已停用，不占工具面）`
      : d.cost.noTools === true
        ? `  成本 ${Math.round(d.cost.value)}（不注册工具，每请求占用 0）`
        : `  成本 ${Math.round(d.cost.value)}（工具面 ${fmtTokens(plugin.tokens - (plugin.staticTokens ?? 0))} token / ${plugin.toolCount} 个工具${(plugin.staticTokens ?? 0) > 0 ? ` + 技能描述 ${fmtTokens(plugin.staticTokens)} token` : ''}）`,
    d.reliability.observed === false
      ? `  可靠 ${Math.round(d.reliability.value)}（未观测：窗口内 0 次调用，按 50 分记；安装失败 ${d.reliability.failures} 次）`
      : `  可靠 ${Math.round(d.reliability.value)}（错误率 ${((d.reliability.errorRate ?? 0) * 100).toFixed(1)}%，调用 ${d.reliability.calls ?? 0} 次，安装失败 ${d.reliability.failures} 次${d.reliability.lowSample ? '，样本少' : ''}）`,
    `  维护 ${Math.round(d.maintenance.value)}（发布 ${plugin.publishedAt ?? '未知'}，落后 ${d.maintenance.behind} minor）`,
    plugin.capability === null || plugin.capability === undefined
      ? '  能力面：未测（trust-check 未返回 capabilities）'
      : `  能力面：${plugin.capability.label}（${plugin.capability.level}；看得到的能力：${(plugin.capability.reasons ?? []).slice(0, 3).join('、') || '无'}）`,
    `  安装：${plugin.installedAt ?? '未知'}${plugin.installedAtSource ? `（${plugin.installedAtSource}）` : ''}`,
    `  启用 ${plugin.enabled ? '是' : '否'}${plugin.disabledRows.length > 0 ? `，被 profile 停用的行：${plugin.disabledRows.join('、')}` : ''}`,
  ];
  if (plugin.verdicts.length > 0) {
    lines.push(`  建议：${plugin.verdicts.map((code) => verdictLabel(code)).join('、')}`);
  }
  if ((plugin.blockedReasons ?? []).length > 0) {
    lines.push(`  未触发：${plugin.blockedReasons.map((entry) => `${verdictLabel(entry.code)}（${entry.reason}）`).join('；')}`);
  }
  if (plugin.self) lines.push('  说明：自身数据单列，不参与排名，也不产建议。');
  return lines.join('\n');
}

export { BAR, fmtTokens };
export { costText, marketText, usageText } from './tables.js';
export { hintFor } from './hints.js';
export { reportMarkdown } from './report.js';
