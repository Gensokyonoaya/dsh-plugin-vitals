import React from 'react';
import { PREFIX } from '../styles.js';
import { say, fmtTokens } from '../util.js';
import { copyText } from '../api.js';
import { VERDICT_CODES } from '../locale.js';

const h = React.createElement;
const c = (name) => `${PREFIX}-${name}`;

// 只有「已拍板」与「停用候选」才给卸载命令：观察/更新问题不等于判死刑，
// 摆一个卸载按钮会诱发误操作（专家第二轮反馈 P0-2）。
const RETIRE_CODES = new Set(['DECIDED', 'DISABLE_CANDIDATE', 'P0_SECURITY']);
const HEALTH_TONE = { blocked: 'pill-danger', action: 'pill-warn', watch: '', healthy: '', unknown: '' };

function healthPill(plugin, t) {
  const health = plugin.health ?? 'healthy';
  if (health === 'healthy') return null;
  return h('span', {
    key: 'h',
    className: `${c('pill')}${HEALTH_TONE[health] ? ` ${c(HEALTH_TONE[health])}` : ''}`,
  }, t(`health.${health}`));
}

function CopyButton({ text, label, t }) {
  const [state, setState] = React.useState('idle');
  const timer = React.useRef(null);
  React.useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);
  if (!text) return null;
  const onClick = async () => {
    setState((await copyText(text)) ? 'done' : 'failed');
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 2000);
  };
  return h('span', { className: c('col'), 'aria-live': 'polite' }, [
    h('button', {
      key: 'b',
      className: `${c('button')} ${c('button-mini')}`,
      type: 'button',
      onClick,
      title: text,
    }, state === 'done' ? t('copy.done') : state === 'failed' ? t('copy.failed') : label),
    // 两条复制通道都断了：把命令摆出来让人手选，而不是只留一个 title。
    state === 'failed' ? h('code', { key: 'c', className: c('code') }, text) : null,
  ]);
}

function evidence(plugin, t) {
  return say(t, 'triage.evidence', {
    grade: t(`health.${plugin.health ?? 'healthy'}`),
    score: plugin.lensScore === null || plugin.lensScore === undefined ? '—' : String(Math.round(plugin.lensScore)),
    tokens: fmtTokens(plugin.tokens ?? 0),
    calls: plugin.calls ?? 0,
  }) + (plugin.form ? ` · ${t(`form.${plugin.form}`)}` : '');
}

function actionButtons(plugin, codes, t) {
  const hint = plugin.hint ?? {};
  const buttons = [];
  if (codes.some((code) => RETIRE_CODES.has(code))) {
    buttons.push(h(CopyButton, { key: 'd', text: hint.disable, label: t('copy.disable'), t }));
    buttons.push(h(CopyButton, { key: 'u', text: hint.uninstall, label: t('copy.uninstall'), t }));
  }
  if (!codes.includes('DECIDED')) {
    buttons.push(h(CopyButton, { key: 'p', text: hint.prompt, label: t('copy.prompt'), t }));
  } else {
    // 已拍板才给撤销命令：value=keep 会把插件移出停用候选，对未拍板的插件是空操作。
    buttons.push(h(CopyButton, { key: 'r', text: hint.record, label: t('copy.record'), t }));
  }
  return h('span', { className: c('row') }, buttons);
}

function Item({ plugin, codes, t, note }) {
  return h('div', { className: `${c('triage-row')}` }, [
    h('span', { key: 'l', className: c('row') }, [
      h('span', { key: 'n', style: { fontWeight: 500 } }, plugin.name),
      healthPill(plugin, t),
      h('span', { key: 'e', className: c('dim') }, evidence(plugin, t)),
      note ? h('span', { key: 'p', className: c('dim') }, note) : null,
    ]),
    actionButtons(plugin, codes, t),
  ]);
}

export function TriageCard({ data, t }) {
  const [expanded, setExpanded] = React.useState({});
  const plugins = data.plugins ?? [];
  const byName = new Map(plugins.map((plugin) => [plugin.name, plugin]));
  const todo = (data.todo ?? []).slice(0, 6);
  const stale = (data.staleWatchlist ?? []).filter((name) => !todo.some((row) => row.name === name));
  const decided = new Set(plugins.filter((plugin) => (plugin.verdicts ?? []).includes('DECIDED')).map((plugin) => plugin.name));
  const groups = new Map();
  for (const plugin of plugins) {
    for (const code of plugin.verdicts ?? []) {
      // 已拍板的插件只在 DECIDED 组出现，避免同一行在「更新问题」与「已拍板」里重复
      if (code !== 'DECIDED' && decided.has(plugin.name)) continue;
      groups.set(code, [...(groups.get(code) ?? []), plugin]);
    }
  }
  const order = [
    ...VERDICT_CODES.filter((code) => groups.has(code)),
    ...[...groups.keys()].filter((code) => !VERDICT_CODES.includes(code)),
  ];
  const blocks = [];
  if (todo.length > 0) {
    blocks.push(h('div', { key: 'todo' }, [
      h('div', { key: 'l', className: c('muted') }, `${t('triage.title')} · ${todo.length}`),
      ...todo.map((row) => h(Item, {
        key: row.name,
        plugin: { ...(byName.get(row.name) ?? { name: row.name, health: 'watch', lensScore: null, tokens: 0, calls: row.calls }), verdicts: row.codes },
        codes: row.codes,
        note: (row.periods ?? 0) >= 2 ? say(t, 'triage.periods', { periods: row.periods }) : null,
        t,
      })),
    ]));
  }
  const totalAdvice = order.reduce((sum, code) => sum + (groups.get(code)?.length ?? 0), 0);
  blocks.push(h('div', { key: 'clear', className: c('dim') },
    todo.length === 0 && totalAdvice === 0
      ? `✓ ${t('triage.clear')}`
      : t('triage.clearScan')));
  if (stale.length > 0) {
    blocks.push(h('div', { key: 'stale', className: c('dim') },
      `${t('advice.WATCH')} · ${t('triage.todoMore').replace('{count}', String(stale.length))}: ${stale.join('、')}`));
  }
  for (const code of order) {
    const bucket = groups.get(code) ?? [];
    if (bucket.length === 0) continue;
    const label = VERDICT_CODES.includes(code) ? t(`advice.${code}`) : t('advice.other');
    blocks.push(h('div', { key: code, className: c('col') }, [
      h('div', { key: 'c', style: { fontWeight: 600, marginTop: '8px' } }, say(t, 'advice.group', { label, count: bucket.length })),
      ...bucket.slice(0, expanded[code] === true ? bucket.length : 5)
        .map((plugin) => h(Item, { key: plugin.name, plugin, codes: [code], t })),
      bucket.length > 5
        ? h('button', {
            key: 'm',
            type: 'button',
            className: `${c('button')} ${`${c('button-mini')}`}`,
            onClick: () => setExpanded({ ...expanded, [code]: expanded[code] !== true }),
          }, expanded[code] === true ? t('advice.less') : say(t, 'advice.more', { count: bucket.length - 5 }))
        : null,
    ]));
  }
  if (plugins.length === 0) {
    return h('div', { className: c('card') }, [
      h('div', { key: 't', className: c('title') }, t('advice.title')),
      h('div', { key: 'e', className: c('dim') }, t('advice.none')),
    ]);
  }
  return h('div', { className: c('card') }, [h('div', { key: 't', className: c('title') }, t('advice.title')), ...blocks]);
}
