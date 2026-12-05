// 单一语言真源：面板文案与插件详情页元信息。
// 主键只写一次：KEYS 顺序即 ZH/EN 顺序（build/client.mjs 与测试都会校验三者等长）。
// build/client.mjs 把 ui 词典注入客户端产物，并把 META 写成 bundle/locale/*.json。

export const VERDICT_CODES = ['P0_SECURITY', 'IDLE_EXPENSIVE', 'UPDATE_ISSUE', 'DISABLE_CANDIDATE', 'DECIDED', 'WATCH'];

export const KEYS = [
  'panel.title', 'action.refresh', 'action.refreshing',
  'state.loading', 'state.refreshing',
  'error.auth', 'error.unavailable', 'error.collect', 'error.http',
  'overview.plugins', 'overview.enabled', 'overview.tools', 'overview.toolsHint',
  'overview.calls', 'overview.callsHint', 'overview.grades', 'overview.generated',
  'overview.static',
  'table.title', 'table.empty', 'table.caption',
  'col.health', 'col.plugin', 'col.cost', 'col.calls', 'col.status', 'col.gate',
  'status.disabled',
  'trend.title', 'trend.empty', 'trend.alt', 'trend.summary', 'trend.caliber',
  'advice.title', 'advice.none', 'advice.other', 'advice.group', 'advice.more',
  'advice.P0_SECURITY', 'advice.IDLE_EXPENSIVE', 'advice.UPDATE_ISSUE',
  'advice.DISABLE_CANDIDATE', 'advice.DECIDED', 'advice.WATCH',
  'warn.title', 'warn.more',
  'scan.progress', 'scan.aborted', 'warn.degradation',
  'card.unattributed',
  'budget.title', 'budget.over',
  'triage.title', 'triage.clear', 'triage.todoMore',
  'drawer.dims', 'drawer.capability', 'drawer.errorRate', 'drawer.installedAt', 'drawer.static', 'drawer.update',
  'dim.security', 'dim.benefit', 'dim.cost', 'dim.reliability', 'dim.maintenance',
  'sort.cost', 'sort.lens', 'sort.calls', 'filter.attention',
  'copy.disable', 'copy.uninstall', 'copy.prompt', 'copy.done', 'copy.failed',
  'footer.self', 'footer.weights',
  'refused.title', 'readonly.title', 'gate.security',
  'kpi.surface', 'kpi.plugins', 'kpi.calls', 'kpi.health', 'overview.thirdParty', 'triage.clearHistory', 'triage.hint', 'filter.all', 'filter.surface', 'cap.high', 'cap.medium', 'cap.low', 'cap.unknown', 'trend.few',
  'triage.evidence', 'triage.clearScan',
  'trend.caliberNote', 'footer.cadence', 'footer.cadenceNote', 'triage.periods',
  'col.form', 'col.lens', 'col.srm', 'drawer.lensDetail', 'override.user', 'override.auto',
  'view.form', 'view.action',
  'form.guardrail', 'form.gateway', 'form.knowledge', 'form.ui', 'form.execution',
  'srm.strategic', 'srm.leverage', 'srm.bottleneck', 'srm.routine',
  'peer.rank', 'peer.percentile', 'health.blocked', 'health.action', 'health.watch', 'health.healthy',
  'health.unknown', 'table.filteredEmpty', 'table.total',
];

const ZH = [
  '插件管家', '重新采集', '采集中…',
  '正在读取面板数据…', '刷新中，下面是上次结果。',
  '未认证，请刷新页面。', '连接服务不可用。', '采集失败，稍后重试。', '请求失败（{status}）',
  '插件', '启用 {count}', '工具面', '全量 {total}',
  '调用', '近 {days} 天', '健康分布', '生成于 {at} · {profile}',
  '技能描述',
  '体检 {count}', '没采到插件：看已装清单或点重新采集。', '体检表：健康、形态、透镜、工具面、调用；展开行看五维。',
  '健康', '插件', '工具面 / 调用', '调用', '状态', '闸门',
  '已停用',
  '工具面趋势', '采集一次后这里会有曲线。', '趋势 {n} 次，峰值 {max}，最近 {last}。', '峰值 {max} · 最近 {last}', '最近 {latest} · 启用峰值 {peak} · 历史最宽 {max}',
  '建议', '本期没有建议。', '其他', '{label}（{count}）', '还有 {count} 个未显示',
  '安全待核实', '高耗低频', '更新/安装需处理',
  '停用候选', '已拍板', '观察',
  '告警', '展开其余 {count} 条',
  '扫描中 {done}/{total}{current}', '上次扫描中断（进程已不在），点「重新采集」可重扫。', '日志格式未识别，调用按未测。',
  '未归属 {tools} · {tokens} token（{prefix}*）',
  '工具面预算', '超预算 {over}',
  '待办与行动', '本期已清零', '还有 {count} 项未显示',
  '五维', '能力面', '错误率', '安装于', '技能描述', '更新',
  '安全', '效益', '成本', '可靠', '维护',
  '按成本', '按透镜', '按调用', '仅看需关注',
  '复制停用命令', '复制卸载命令', '复制追问提示词', '已复制', '无法自动复制，请手动选择文本。',
  '自身预算 {tokens} token · client {bytes}', '权重 安全{security} 效益{benefit} 成本{cost} 可靠{reliability} 维护{maintenance}',
  '本期不出总分：日志格式未识别，只出安全、维护。', '存储不可写，结果只在内存里。', '红线未核实，上限 C',
  '每轮工具面（最近）', '启用插件', '30 天调用', '健康分布', '其中第三方插件 {tokens}', '历史遗留待办已清零', '点击任意行查看五维详情', '全部', '占工具面', '高权限', '中权限', '低权限', '未测', '数据点不足，先看柱状',
  '透镜 {score} · {tokens} token · {calls} 次', '本期待办已清零，历史遗留见下',
  '排名按启用插件理论上限', '距上次结账 {days} 天（冷却 {cooldown} 天）', '尚未结账，跑一次 report 即结一期', '{periods} 期',
  '形态', '透镜', '供应组合', '透镜明细', '用户指定', '自动推断',
  '按形态', '按行动',
  '护栏', '网关', '知识', '界面', '执行',
  '战略', '杠杆', '瓶颈', '常规',
  '第 {rank}/{count}', '前 {pct}%',
  '有阻断项', '待行动', '观察', '健康', '未测',
  '当前筛选下没有插件', '共',

];

const EN = [
  'Plugin Vitals', 'Refresh', 'Collecting…',
  'Reading panel data…', 'Refreshing; showing previous numbers.',
  'Not authenticated; reload the page.', 'Host connection unavailable.', 'Collection failed; retry later.', 'Request failed ({status})',
  'Plugins', '{count} enabled', 'Tool surface', '{total} in total',
  'Calls', 'last {days} days', 'Health', 'Generated {at} · {profile}',
  'Skill descriptions',
  'Checks {count}', 'Nothing collected yet; check the profile or press Refresh.', 'Health, form, lens, tool surface, calls; expand a row for the five dimensions.',
  'Health', 'Plugin', 'Tools / calls', 'Calls', 'Status', 'Gate',
  'disabled',
  'Tool-surface trend', 'Collect once to see a curve.', 'Trend: {n} runs, peak {max}, latest {last}.', 'Peak {max} · latest {last}', 'Latest {latest} · enabled peak {peak} · widest {max}',
  'Advice', 'No advice this round.', 'Other', '{label} ({count})', '{count} more not shown',
  'Security to verify', 'Expensive & idle', 'Update/install issue',
  'Disable candidate', 'Decided', 'Watch',
  'Warnings', 'Show {count} more',
  'Scanning {done}/{total}{current}', 'Previous scan interrupted; press Refresh.', 'Log format unrecognised; calls unmeasured.',
  'Unattributed {tools} · {tokens} tokens ({prefix}*)',
  'Tool-surface budget', 'over by {over}',
  'Todo & actions', 'All clear this round', '{count} more not shown',
  'Dimensions', 'Capability', 'Error rate', 'Installed', 'Skill descriptions', 'Update',
  'Security', 'Benefit', 'Cost', 'Reliability', 'Maintenance',
  'By cost', 'By lens', 'By calls', 'Attention only',
  'Copy disable command', 'Copy uninstall command', 'Copy review prompt', 'Copied', 'Copy failed; select the text manually.',
  'Self budget {tokens} tokens · client {bytes}', 'Weights: security {security} · benefit {benefit} · cost {cost} · reliability {reliability} · maintenance {maintenance}',
  'No total score: log format unrecognised; security and maintenance only.', 'Storage not writable; result lives in memory.', 'Red lines unchecked; cap C',
  'Tool surface (latest) / turn', 'Plugins on', 'Calls (30d)', 'Health', 'of which third-party {tokens}', 'Historical todos cleared', 'Click any row for details', 'All', 'With surface', 'High caps', 'Medium caps', 'Low caps', 'Unmeasured', 'Few points; bars shown',
  'lens {score} · {tokens} tokens · {calls} calls', 'No todos this round; historical items below',
  'Ranking uses the enabled-plugins ceiling', 'Last close {days} days ago (cooldown {cooldown} days)', 'No close yet; run report once', '{periods} periods',
  'Form', 'Lens', 'SRM', 'Lens detail', 'user-set', 'inferred',
  'By form', 'By action',
  'Guardrail', 'Gateway', 'Knowledge', 'UI', 'Execution',
  'Strategic', 'Leverage', 'Bottleneck', 'Routine',
  '#{rank}/{count}', 'top {pct}%',
  'Blocked', 'Action', 'Watch', 'Healthy', 'Unknown',
  'No plugins match this filter', 'total',

];

function toDict(values) {
  const dict = {};
  for (let index = 0; index < KEYS.length; index += 1) dict[KEYS[index]] = values[index] ?? KEYS[index];
  return dict;
}

export const UI = { zh: toDict(ZH), en: toDict(EN) };

export const META = {
  zh: {
    title: '插件管家 (dsh-plugin-vitals)',
    description:
      '本地 DSH 插件的运营助手：盘点已装插件、量出每请求工具面开销、统计近 30 天调用与失败、对比 npm 最新版本；按形态（护栏/网关/知识/界面/执行）与供应组合（SRM）做差异化体检，只给透镜分与健康态（阻断/待行动/观察/健康），不再算跨物种总分。只读采集、只给建议；决策用 record 写进插件自己的账本，配置改动由你确认后手动执行。',
    detail: 'docs/DETAIL.zh.md',
  },
  en: {
    title: 'Plugin Vitals',
    description:
      'Operations assistant for local DSH plugins: inventory, per-request tool-surface cost, 30-day calls, npm latest versions; form-aware (guardrail/gateway/knowledge/ui/execution) and SRM-aware lenses reporting health (blocked/action/watch/healthy) instead of a cross-species total score. Read-only collection, advice only; decisions go through record into the plugin ledger.',
    detail: 'docs/DETAIL.md',
  },
};

export function dictionaries() {
  return { zh: { ...UI.zh }, en: { ...UI.en } };
}
