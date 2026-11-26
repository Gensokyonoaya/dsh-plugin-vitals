import React from 'react';
import { PREFIX } from '../styles.js';
import { say, fmtTokens, fmtBytes, stamp } from '../util.js';

const h = React.createElement;
const c = (name) => `${PREFIX}-${name}`;

export function FooterBar({ data, t }) {
  const [expanded, setExpanded] = React.useState(false);
  const warnings = data.warnings ?? [];
  const weights = data.weights ?? {};
  const self = data.selfBudget ?? {};
  const visible = expanded ? warnings : warnings.slice(0, 3);
  return h('div', { className: `${c('card')} ${c('col')}` }, [
    h('div', { key: 's', className: c('dim') },
      say(t, 'footer.self', { tokens: fmtTokens(self.toolTokens ?? 0), bytes: fmtBytes(self.clientBytes) })),
    h('div', { key: 'w', className: c('dim') },
      say(t, 'footer.weights', {
        security: weights.security ?? '—',
        benefit: weights.benefit ?? '—',
        cost: weights.cost ?? '—',
        reliability: weights.reliability ?? '—',
        maintenance: weights.maintenance ?? '—',
      })),
    warnings.length > 0
      ? h('div', { key: 'ws', className: c('dim') }, [
          h('div', { key: 'h' }, `${t('warn.title')}（${warnings.length}）`),
          ...visible.map((line) => h('div', { key: line }, `· ${line}`)),
          warnings.length > visible.length
            ? h('button', {
                key: 'm',
                type: 'button',
                className: `${c('button')} ${c('button-mini')}`,
                onClick: () => setExpanded(true),
              }, say(t, 'warn.more', { count: warnings.length - visible.length }))
            : null,
        ])
      : null,
    data.cadence
      ? h('div', { key: 'c', className: c('dim') },
          data.cadence.lastPeriodAt === null
            ? t('footer.cadenceNote')
            : say(t, 'footer.cadence', { days: data.cadence.daysSince, cooldown: data.cadence.cooldownDays }))
      : null,
    h('div', { key: 'g', className: c('dim') },
      say(t, 'overview.generated', { at: stamp(data.generatedAt), profile: data.profile?.name ?? '—' })),
  ]);
}
