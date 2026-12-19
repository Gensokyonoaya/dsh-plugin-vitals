import React from 'react';
import { PREFIX, badge, barWidth } from '../styles.js';
import { say, fmtTokens, fmtPercent, fixed, stamp } from '../util.js';
import { VERDICT_CODES } from '../locale.js';

const h = React.createElement;
const c = (name) => `${PREFIX}-${name}`;
const SORTS = [
  { id: 'lens', key: 'sort.lens' },
  { id: 'cost', key: 'sort.cost' },
  { id: 'calls', key: 'sort.calls' },
];
const FILTERS = [
  { id: 'all', key: 'filter.all' },
  { id: 'surface', key: 'filter.surface' },
  { id: 'attention', key: 'filter.attention' },
];
const DIMS = ['security', 'benefit', 'cost', 'reliability', 'maintenance'];
const FORMS = ['guardrail', 'gateway', 'knowledge', 'ui', 'execution'];
const VIEWS = [
  { id: 'form', key: 'view.form' },
  { id: 'action', key: 'view.action' },
];
const CAP_KEYS = { high: 'cap.high', medium: 'cap.medium', low: 'cap.low', unknown: 'cap.unknown' };

function attention(plugin) {
  return (plugin.health ?? 'healthy') !== 'healthy';
}

function sorted(plugins, sort) {
  const list = [...plugins];
  if (sort === 'cost') list.sort((a, b) => (b.tokens ?? 0) - (a.tokens ?? 0));
  else if (sort === 'calls') list.sort((a, b) => (b.calls ?? 0) - (a.calls ?? 0));
  else list.sort((a, b) => (a.lensScore ?? 101) - (b.lensScore ?? 101));
  return list;
}

function DimRow({ label, value, children }) {
  const ratio = Math.max(0, Math.min(1, (value ?? 0) / 100));
  return h('div', { className: c('dim-row') }, [
    h('span', { key: 'l', className: c('dim') }, label),
    h('div', { key: 'b', className: c('bar') }, h('div', { className: c('bar-fill'), style: { width: barWidth(ratio) } })),
    h('span', { key: 'v', className: c('right') }, children ?? fixed(value)),
  ]);
}

function Drawer({ plugin, t, span }) {
  const dims = plugin.dims ?? {};
  const benefit = plugin.benefitDetail;
  const facts = [
    plugin.form
      ? `${t('col.form')}：${t(`form.${plugin.form}`)}（${plugin.formSource === 'override' ? t('override.user') : t('override.auto')}）· ${t('col.lens')} ${Math.round(plugin.lensScore ?? 0)}`
      : null,
    plugin.srm ? `${t('col.srm')}：${t(`srm.${plugin.srm}`)}` : null,
    plugin.spike
      ? say(t, 'spike.detail', {
          current: fmtTokens(plugin.spike.current ?? 0),
          baseline: fmtTokens(plugin.spike.baseline ?? 0),
          change: plugin.spike.change ?? 0,
        })
      : null,
    plugin.lensDetail
      ? `${t('drawer.lensDetail')}：${Object.entries(plugin.lensDetail)
          .filter(([, value]) => typeof value === 'number')
          .map(([key, value]) => `${key} ${Math.round(value)}`)
          .join(' · ')}`
      : null,
    plugin.capability ? `${t('drawer.capability')}：${plugin.capability.label ?? plugin.capability.level ?? '—'}` : null,
    `${t('drawer.errorRate')}：${fmtPercent(plugin.errorRate)}`,
    `${t('drawer.installedAt')}：${stamp(plugin.installedAt)}${plugin.installedAtSource ? `（${plugin.installedAtSource}）` : ''}`,
    `${t('drawer.static')}：${fmtTokens(plugin.staticTokens ?? 0)} token`,
    plugin.updateAvailable ? `${t('drawer.update')}：${plugin.version} → ${plugin.latest}` : null,
    (plugin.verdicts ?? []).length > 0
      ? `${t('advice.title')}：${(plugin.verdicts ?? []).map((code) => (VERDICT_CODES.includes(code) ? t(`advice.${code}`) : code)).join('、')}`
      : null,
  ].filter(Boolean);
  return h('tr', { id: `${PREFIX}-drawer-${plugin.name}` }, h('td', { colSpan: span ?? 5, className: c('drawer') }, [
    h('div', { key: 'd', className: c('title') }, t('drawer.dims')),
    ...DIMS.map((dim) => h(DimRow, { key: dim, label: t(`dim.${dim}`), value: dims[dim] })),
    benefit
      ? h('div', { key: 'bd', className: c('dim') },
          `benefit ${fixed(benefit.perTool)} + ${benefit.activeDays}天 ${fixed(benefit.active)} / ${benefit.toolCount} 工具`)
      : null,
    ...facts.map((fact) => h('div', { key: fact, className: c('dim') }, fact)),
  ]));
}

function statusPills(plugin, t) {
  const pills = [];
  if (!plugin.enabled) pills.push(h('span', { key: 'd', className: c('pill') }, t('status.disabled')));
  const level = plugin.capability && plugin.capability.level;
  if (level) {
    const key = CAP_KEYS[level] ?? 'cap.unknown';
    pills.push(h('span', {
      key: 'c',
      className: `${c('pill')}${level === 'high' ? ` ${c('pill-warn')}` : ''}`,
    }, t(key)));
  }
  if (pills.length === 0) pills.push(h('span', { key: 'none', className: c('dim') }, '—'));
  return pills;
}

export function PluginTable({ plugins, t }) {
  const list = plugins ?? [];
  const [sort, setSort] = React.useState('lens');
  const [filter, setFilter] = React.useState('all');
  const [open, setOpen] = React.useState(null);
  const [view, setView] = React.useState('form');
  const [query, setQuery] = React.useState('');
  const needle = query.trim().toLowerCase();
  const searched = needle
    ? list.filter((plugin) => String(plugin.name ?? '').toLowerCase().includes(needle))
    : list;
  const filtered = filter === 'attention'
    ? searched.filter(attention)
    : filter === 'surface'
      ? searched.filter((plugin) => (plugin.tokens ?? 0) > 0 || (plugin.calls ?? 0) > 0)
      : searched;
  // 按形态浏览时，组内按透镜分排；按行动浏览时尊重用户选的排序。
  const visible = sorted(filtered, view === 'form' ? 'lens' : sort);
  if (list.length === 0) {
    return h('div', { className: c('card') }, [
      h('div', { key: 't', className: c('title') }, say(t, 'table.title', { count: 0 })),
      h('div', { key: 'e', className: c('dim') }, t('table.empty')),
    ]);
  }
  // 列随视图变化：按形态浏览时组头已经写了形态，行内不再重复一列（否则表头与单元格错位）。
  const head = view === 'form'
    ? ['col.health', 'col.lens', 'col.plugin', 'col.cost']
    : ['col.health', 'col.form', 'col.lens', 'col.plugin', 'col.cost'];
  const body = [];
  const groups = view === 'form'
    ? FORMS.map((form) => ({ form, items: visible.filter((plugin) => (plugin.form ?? 'execution') === form) }))
      .concat([{ form: '__other', items: visible.filter((plugin) => !FORMS.includes(plugin.form ?? 'execution')) }])
      .filter((group) => group.items.length > 0)
    : [{ form: null, items: visible }];
  for (const group of groups) {
    if (group.form !== null) {
      body.push(h('tr', { key: `g:${group.form}` }, h('th', { colSpan: head.length, scope: 'colgroup', className: c('group-row') },
        `${t(group.form === '__other' ? 'advice.other' : `form.${group.form}`)} · ${group.items.length}`)));
    }
    for (const plugin of group.items) {
    body.push(h('tr', {
      key: plugin.name,
      className: c('tr'),
      onClick: () => setOpen(open === plugin.name ? null : plugin.name),
    }, [
      h('td', { key: 'g', className: c('td') }, h('span', { className: c('row') }, [
        h('span', { key: 'hb', className: badge(plugin.health) }, t(`health.${plugin.health ?? 'healthy'}`)),
        ...statusPills(plugin, t),
        plugin.spike && plugin.spike.alarm === true
          ? h('span', { key: 'sp', className: `${c('pill')} ${c('pill-warn')}` }, say(t, 'spike.alarm', { change: plugin.spike.change }))
          : null,
      ])),
      view === 'action' ? h('td', { key: 'f', className: c('td') }, t(`form.${plugin.form ?? 'execution'}`)) : null,
      h('td', { key: 'l', className: `${c('td')} ${c('num')}` }, [
        h('span', { key: 'v' }, plugin.lensScore === null ? '—' : String(Math.round(plugin.lensScore ?? 0))),
        (plugin.peerCount ?? 0) >= 3
          ? h('span', { key: 'r', className: c('dim') }, ` ${say(t, 'peer.rank', { rank: plugin.peerRank ?? 0, count: plugin.peerCount ?? 0 })}`)
          : null,
      ]),
      h('td', { key: 'n', className: c('name') }, h('button', {
        type: 'button',
        className: c('name-button'),
        'aria-expanded': open === plugin.name,
        'aria-controls': `${PREFIX}-drawer-${plugin.name}`,
        onClick: (event) => {
          event?.stopPropagation?.();
          setOpen(open === plugin.name ? null : plugin.name);
        },
      }, [
        h('span', { key: 'c', className: c('caret'), 'aria-hidden': 'true' }, open === plugin.name ? '▾' : '▸'),
        plugin.name,
      ])),
      // 工具面与调用合成一格「4.3K / 26」：面板横向空间有限，两列数字挨着更易读。
      h('td', {
        key: 't',
        className: `${c('td')} ${c('num')}${(plugin.tokens ?? 0) === 0 ? ` ${c('zero')}` : ''}`,
      }, (plugin.tokens ?? 0) === 0 && (plugin.clientBytes ?? 0) > 0
        ? `${(plugin.clientBytes / 1024).toFixed(1)}KB / ${plugin.calls ?? 0}`
        : `${fmtTokens(plugin.tokens)} / ${plugin.calls ?? 0}`),
    ]));
    if (open === plugin.name) body.push(h(Drawer, { key: plugin.name + ':drawer', plugin, t, span: head.length }));
    }
  }
  return h('div', { className: c('card') }, [
    h('div', { key: 't', className: `${c('row')} ${c('between')}` }, [
      h('div', { key: 'title' }, [
        h('span', { key: 'x', className: c('title') }, say(t, 'table.title', { count: visible.length })),
        h('span', { key: 'h', className: c('hint') }, t('triage.hint')),
      ]),
      h('div', { key: 'tools', className: c('row') }, [
        h('input', {
          key: 'q',
          type: 'search',
          className: c('input'),
          value: query,
          'aria-label': t('table.search'),
          onChange: (event) => setQuery(event.target.value ?? ''),
        }),
        ...VIEWS.map((option) => h('button', {
          key: option.id,
          type: 'button',
          className: `${c('button')}${view === option.id ? ` ${c('button-active')}` : ''}`,
          'aria-pressed': view === option.id,
          onClick: () => setView(option.id),
        }, t(option.key))),
        ...(view === 'action' ? SORTS.map((option) => h('button', {
          key: option.id,
          type: 'button',
          className: `${c('button')}${sort === option.id ? ` ${c('button-active')}` : ''}`,
          'aria-pressed': sort === option.id,
          onClick: () => setSort(option.id),
        }, t(option.key))) : []),
        ...FILTERS.map((option) => h('button', {
          key: option.id,
          type: 'button',
          className: `${c('button')}${filter === option.id ? ` ${c('button-active')}` : ''}`,
          'aria-pressed': filter === option.id,
          onClick: () => setFilter(option.id),
        }, t(option.key))),
      ]),
    ]),
    visible.length === 0
      ? h('div', { key: 'empty', className: c('dim') }, t('table.filteredEmpty'))
      : null,
    h('div', { key: 'w', className: c('scroll') },
      h('table', { className: c('table'), 'aria-label': t('table.caption') }, [
        h('thead', { key: 'h' }, h('tr', null, head.map((key) => h('th', {
          key,
          scope: 'col',
          title: key === 'col.cost' ? t('table.caliberTitle') : undefined,
          className: `${c('th')}${['col.lens', 'col.cost', 'col.tokens', 'col.calls'].includes(key) ? ` ${c('num')}` : ''}`,
        }, t(key))))),
        h('tbody', { key: 'b' }, body),
      ])),
    h('div', { key: 'cal', className: c('dim') }, t('table.caliber')),
  ]);
}
