/**
 * 月报渲染（Markdown）。从 format.js 拆出：文本渲染与长文档渲染分开维护。
 *
 * 纪律：月报是「结账文档」——只给整数分、必须有待办清零区、必须自报预算。
 */
import { groupVerdicts } from './verdict.js';

function fmtTokens(tokens) {
  if (!Number.isFinite(tokens)) return '—';
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}K`;
  return String(Math.round(tokens));
}

const HEALTH_ZH = { blocked: '阻断', action: '待行动', watch: '观察', healthy: '健康' };
const SRM_ZH = { strategic: '战略', leverage: '杠杆', bottleneck: '瓶颈', routine: '常规' };

function lensOf(plugin) {
  return plugin.lensScore === null || plugin.lensScore === undefined ? '—' : String(Math.round(plugin.lensScore));
}

function srmSection(plugins) {
  const lines = ['## 供应组合（SRM 四象限）', '', '| 组合 | 数量 | 透镜中位数 | 代表插件 |', '| --- | --- | --- | --- |'];
  for (const key of ['strategic', 'leverage', 'bottleneck', 'routine']) {
    const rows = plugins.filter((p) => (p.srm ?? 'routine') === key);
    const values = rows.map((p) => p.lensScore).filter((v) => typeof v === 'number').sort((a, b) => b - a);
    const median = values.length === 0 ? '—' : String(Math.round(values[Math.floor(values.length / 2)]));
    const top = rows
      .slice()
      .sort((a, b) => (b.lensScore ?? 0) - (a.lensScore ?? 0))
      .slice(0, 3)
      .map((p) => p.name)
      .join('、') || '—';
    lines.push(`| ${SRM_ZH[key]} | ${rows.length} | ${median} | ${top} |`);
  }
  lines.push('', '瓶颈型只能由用户人工标注（`record kind=classify value=srm:bottleneck`）。', '');
  return lines;
}

export function reportMarkdown(state) {
  const month = new Date().toISOString().slice(0, 7);
  const budget = state.selfBudget ?? {};
  const clientKb = typeof budget.clientBytes === 'number' ? `${(budget.clientBytes / 1024).toFixed(1)}KB` : '—';
  const lines = [
    `# 插件运营月报 ${month}`,
    '',
    `- profile：\`${state.profile.name}\``,
    `- 生成时间：${state.generatedAt}`,
    `- 工具面开销：最近一次请求 ${fmtTokens(state.totals.latestTokens)} token（现在每轮实付）；窗口最宽 ${fmtTokens(state.totals.headerTokens)}；排名按启用插件理论上限 ${fmtTokens(state.totals.toolTokens)}`,
    `- 技能描述：插件分发 ${fmtTokens(state.totals.staticTokens ?? 0)} token；用户级技能 ${fmtTokens(state.totals.userSkillTokens ?? 0)} token（只展示、不评分）`,
    `- 未归属工具：${state.totals.unattributed?.tools ?? 0} 个 · ${fmtTokens(state.totals.unattributed?.tokens ?? 0)} token${state.totals.unattributed?.prefix ? `（名字前缀 ${state.totals.unattributed.prefix}*）` : ''}`,
    `- 自身预算：工具面 ${fmtTokens(budget.toolTokens ?? 0)} token/请求；面板 client.js ${clientKb}`,
    `- 预算：最近一次请求上限 ${fmtTokens(state.admission?.budget ?? 0)} token${state.admission?.overBudget === true ? '（已超）' : ''}`,
    `- 插件数：${state.totals.plugins}（启用 ${state.totals.enabled}）`,
    ...(state.refused ? [`- ⛔ 本期不出总分：日志格式未识别（${state.refused.detail ?? state.refused.reason}），仅出安全与维护维度`] : []),
    ...(state.degradation?.sessions ? [`- ⚠ 会话日志格式异常（${state.degradation.sessions}）：调用量与效益按未测处理`] : []),
  ];
  if (state.admission?.blockReasons?.length > 0) {
    lines.push('', '## 准入门禁');
    lines.push('');
    if (state.admission.blockReasons.includes('p0-unverified')) {
      lines.push('- ⛔ 存在未核实的 P0 安全红线：先复核或用 security.overrides 回填。');
    }
    if (state.admission.blockReasons.includes('over-budget')) {
      const swaps = state.admission.swaps ?? [];
      lines.push(
        swaps.length > 0
          ? `- ⚠ 工具面超预算：本次安装须替换 ${swaps.join('、')}。`
          : '- ⚠ 工具面超预算且未指定替代对象：新装插件须一进一出，先在 decisions.disableCandidates 写替换项。',
      );
    }
  }
  lines.push(
    '',
    '## 待办清零区（连续挂起未处置）',
    '',
    ...(Array.isArray(state.todo) && state.todo.length > 0
      ? [
          '下列插件已连续挂起在「观察/停用候选/高耗低频」且零调用，本期必须给出结论（挂起期数见下表）：',
          '',
          '| 插件 | 挂起期数 | 调用 | 建议码 | 处置（二选一） |',
          '| --- | --- | --- | --- | --- |',
          ...state.todo.map(
            (row) => `| ${row.name} | ${row.periods ?? 2} | ${row.calls ?? 0} | ${(row.codes ?? []).join(', ') || '—'} | 停用（写 decisions.disableCandidates）或保留（写 benefit.essential） |`,
          ),
          '',
        ]
      : ['本期没有需要清零的遗留项。', '']),
    '## 体检总表',
    '',
    '| 健康 | 形态 | 透镜 | 插件 | 版本 | 安全 | 效益 | 成本 | 可靠 | 维护 | token | 调用 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const p of state.plugins) {
    lines.push(
      `| ${HEALTH_ZH[p.health] ?? p.health ?? '—'} | ${p.form ?? 'execution'} | ${lensOf(p)} | ${p.name} | ${p.version ?? '—'} | ${Math.round(p.dims.security.value)} | ${p.dims.benefit.notApplicable === true ? '—' : Math.round(p.dims.benefit.value)} | ${Math.round(p.dims.cost.value)} | ${Math.round(p.dims.reliability.value)} | ${Math.round(p.dims.maintenance.value)} | ${fmtTokens(p.tokens)} | ${p.calls} |`,
    );
  }
  lines.push('', ...srmSection(state.plugins));
  lines.push('## 建议', '');
  const groups = groupVerdicts(state.plugins);
  if (groups.length === 0) {
    lines.push('本期没有建议。');
  } else {
    for (const group of groups) {
      lines.push(`### [${group.code}] ${group.zh}（${group.plugins.length}）`, '', group.advice, '');
      for (const p of group.plugins) lines.push(`- ${p.name}（透镜 ${lensOf(p)}，${fmtTokens(p.tokens)} token）`);
      lines.push('');
    }
  }
  lines.push('## 采集状态', '');
  for (const [id, meta] of Object.entries(state.sources)) {
    lines.push(`- ${id}：${meta.ok ? 'ok' : '失败'}${meta.ms === null ? '' : `（${meta.ms}ms）`}`);
  }
  const warn = state.warnings;
  if (warn.length > 0) {
    lines.push('', '## 告警', '');
    for (const warning of warn) lines.push(`- ${warning}`);
  }
  return lines.join('\n');
}
