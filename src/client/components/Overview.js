import React from 'react';
import { PREFIX, barFillClass, barWidth } from '../styles.js';
import { say, fmtTokens } from '../util.js';

const h = React.createElement;
const c = (name) => `${PREFIX}-${name}`;

// 单一主口径：latestTokens（最近一次请求，含宿主）用于 KPI、预算条与趋势的「最近」；
// 归属插件（toolTokens）只作为副口径出现，避免同一屏出现互相矛盾的「最近」。
function kpi(label, value) {
  return h('div', { className: c('col') }, [
    h('div', { key: 'v', className: c('kpi-v') }, value),
    h('div', { key: 'l', className: c('kpi-l') }, label),
  ]);
}

function gateLines(admission, t) {
  const reasons = admission.blockReasons ?? [];
  const swaps = admission.swaps ?? [];
  const lines = [];
  if (reasons.includes('p0-unverified')) lines.push(h('div', { key: 'g0', className: c('dim') }, t('gate.p0')));
  if (reasons.includes('over-budget') && swaps.length > 0) {
    lines.push(h('div', { key: 'g1', className: c('dim') }, say(t, 'gate.over', { names: swaps.join('、') })));
  }
  return lines;
}

export function Overview({ data, t }) {
  const totals = data.totals ?? {};
  const byHealth = totals.byHealth ?? {};
  const admission = data.admission ?? {};
  const budget = admission.budget ?? 0;
  const latest = admission.latestTokens ?? totals.latestTokens ?? 0;
  const ratio = budget > 0 ? latest / budget : 0;
  const healthText = ['blocked', 'action', 'watch', 'healthy', 'unknown']
    .map((key) => `${t(`health.${key}`)} ${byHealth[key] ?? 0}`)
    .join(' · ');
  return h('div', { className: `${c('card')} ${c('col')}` }, [
    h('div', { key: 'k', className: c('kpi') }, [
      kpi(t('kpi.surface'), fmtTokens(latest)),
      kpi(t('kpi.plugins'), `${totals.enabled ?? 0}/${totals.plugins ?? 0}`),
      kpi(t('kpi.calls'), String(totals.calls ?? 0)),
      kpi(t('kpi.health'), healthText),
    ]),
    h('div', { key: 'b', className: c('row') }, [
      h('span', { key: 't', className: c('muted') }, t('budget.title')),
      h('div', {
        key: 'bar',
        className: c('bar'),
        role: 'progressbar',
        'aria-valuemin': 0,
        'aria-valuemax': budget || 0,
        'aria-valuenow': latest,
        'aria-label': t('budget.title'),
      }, h('div', { className: barFillClass(ratio), style: { width: barWidth(ratio) } })),
      h('span', { key: 'v', className: c('num') }, `${fmtTokens(latest)} / ${fmtTokens(budget)}`),
      admission.overBudget === true
        ? h('span', { key: 'o', className: c('pill-danger') }, say(t, 'budget.over', { over: fmtTokens(latest - budget) }))
        : null,
    ]),
    ...gateLines(admission, t),
    h('div', { key: 'd', className: c('dim') },
      `${say(t, 'overview.thirdParty', { tokens: fmtTokens(totals.toolTokens) })}`
      + ` · ${t('overview.static')} ${fmtTokens(totals.staticTokens ?? 0)} token`
      + ` · ${t('overview.calls')} ${totals.calls ?? 0}（${say(t, 'overview.callsHint', { days: data.windowDays ?? 30 })}）`
      + ` · ${say(t, 'overview.enabled', { count: totals.enabled ?? 0 })}`),
    Object.keys(totals.bySrm ?? {}).length > 0
      ? h('div', { key: 's', className: c('dim') },
          `${t('overview.srm')} ` + ['strategic', 'leverage', 'bottleneck', 'routine']
            .map((key) => `${t(`srm.${key}`)} ${(totals.bySrm ?? {})[key] ?? 0}`)
            .join(' · '))
      : null,
    data.unattributed && data.unattributed.tools > 0
      ? h('div', { key: 'u', className: c('dim') }, say(t, 'card.unattributed', {
          tools: data.unattributed.tools,
          tokens: fmtTokens(data.unattributed.tokens),
          prefix: data.unattributed.prefix || '',
        }))
      : null,
  ]);
}
