import React from 'react';
import { fetchState } from './api.js';
import { dictionaries, VERDICT_CODES } from './locale.js';
import { PREFIX, css } from './styles.js';
import { say } from './util.js';
import { Overview } from './components/Overview.js';
import { TriageCard } from './components/TriageCard.js';
import { PluginTable } from './components/PluginTable.js';
import { TrendBlock } from './components/TrendBlock.js';
import { FooterBar } from './components/FooterBar.js';

export const NS = 'plugin-vitals';
export const inject = ['slots', 'locale'];

const h = React.createElement;
const c = (name) => `${PREFIX}-${name}`;

export function Icon(props) {
  const size = (props && props.size) || 18;
  return h('svg', {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': 'true',
  }, [h('path', { key: 'a', d: 'M4 7h16M4 12h10M4 17h7' }), h('circle', { key: 'b', cx: 18, cy: 16, r: 3 })]);
}

function usePanelState() {
  const [state, setState] = React.useState({ data: null, error: null, loading: true });
  const alive = React.useRef(true);
  const inflight = React.useRef(null);
  React.useEffect(() => () => {
    alive.current = false;
    inflight.current?.abort();
  }, []);
  // silent：扫描期间的后台轮询不动 loading —— 按钮不禁用、不每 3s 播报一次「刷新中」，只静默换数据。
  // 同一时刻只留一个在途请求：轮询撞上在途就跳过，手动刷新则中止旧的。
  const load = React.useCallback(async (force, silent) => {
    if (!alive.current) return;
    if (inflight.current) {
      if (silent) return;
      inflight.current.abort();
    }
    const controller = new AbortController();
    inflight.current = controller;
    if (!silent) setState((prev) => ({ data: prev.data, error: null, loading: true }));
    try {
      const payload = await fetchState(force, controller.signal);
      if (alive.current && inflight.current === controller) setState({ data: payload, error: null, loading: false });
    } catch (cause) {
      if (!alive.current || inflight.current !== controller || (cause && cause.code) === 'aborted') return;
      setState((prev) => ({
        data: prev.data,
        error: { code: (cause && cause.code) || 'error.http', status: cause && cause.status, detail: cause && cause.message ? String(cause.message) : '' },
        loading: false,
      }));
    } finally {
      if (inflight.current === controller) inflight.current = null;
    }
  }, []);
  React.useEffect(() => {
    load(false, false);
  }, [load]);
  const scanning = state.data?.scan?.running === true;
  React.useEffect(() => {
    if (!scanning) return undefined;
    const timer = setInterval(() => load(false, true), 3000);
    return () => clearInterval(timer);
  }, [scanning, load]);
  return { ...state, reload: () => load(true, false) };
}

function ScanNotice({ scan, t }) {
  if (!scan) return null;
  if (scan.aborted === true) return h('div', { className: c('notice'), role: 'status', 'aria-live': 'polite' }, t('scan.aborted'));
  if (scan.running !== true) return null;
  return h('div', {
    className: c('notice'),
    role: 'progressbar',
    'aria-valuemin': 0,
    'aria-valuemax': scan.total || 0,
    'aria-valuenow': scan.done || 0,
  }, say(t, 'scan.progress', {
    done: scan.done ?? 0,
    total: scan.total || '?',
    current: scan.current ? `（${scan.current}）` : '',
  }));
}

function Alerts({ data, t }) {
  const items = [];
  if (data.refused) {
    items.push(h('div', { key: 'refused', className: c('alert'), role: 'alert' }, [
      h('div', { key: 'm' }, t('refused.title')),
      data.refused.detail ? h('div', { key: 'd', className: c('dim') }, data.refused.detail) : null,
    ]));
  }
  if (data.persisted === false) items.push(h('div', { key: 'readonly', className: c('alert'), role: 'alert' }, t('readonly.title')));
  if (data.degradation && data.degradation.sessions) items.push(h('div', { key: 'd', className: c('notice'), role: 'alert' }, t('warn.degradation')));
  return items.length === 0 ? null : h('div', { className: c('col') }, items);
}

function errorText(t, error) {
  const code = typeof error.code === 'string' && error.code ? error.code : 'error.http';
  return code === 'error.http' ? say(t, 'error.http', { status: error.status ?? '?' }) : t(code);
}

export function Panel(props) {
  const t = typeof props.t === 'function' ? props.t : (key) => key;
  const { data, error, loading, reload } = usePanelState();
  const children = [
    h('style', { key: 'css' }, css),
    h('div', { key: 'top', className: `${c('row')} ${c('between')}` }, [
      h('h2', { key: 't', className: c('h') }, t('panel.title')),
      h('button', {
        key: 'r',
        type: 'button',
        className: c('button'),
        onClick: reload,
        disabled: loading,
        'aria-busy': loading,
      }, loading ? t('action.refreshing') : t('action.refresh')),
    ]),
  ];
  if (data !== null) {
    children.push(h(ScanNotice, { key: 'scan', scan: data.scan, t }));
    children.push(h(Alerts, { key: 'alerts', data, t }));
    children.push(h(Overview, { key: 'overview', data, t }));
    children.push(h(TriageCard, { key: 'triage', data, t }));
    children.push(h(PluginTable, { key: 'table', plugins: data.plugins, t }));
    children.push(h(TrendBlock, { key: 'trend', data, t }));
    children.push(h(FooterBar, { key: 'footer', data, t }));
    if (loading) children.push(h('div', { key: 'rf', className: c('dim'), role: 'status', 'aria-live': 'polite' }, t('state.refreshing')));
    if (error !== null) children.push(h('div', { key: 'e2', className: c('notice'), role: 'alert' }, errorText(t, error)));
  } else if (error !== null) {
    children.push(h('div', { key: 'e', className: c('alert'), role: 'alert' }, [
      h('div', { key: 'm' }, errorText(t, error)),
      error.detail ? h('div', { key: 'd', className: c('dim') }, error.detail) : null,
    ]));
  } else {
    children.push(h('div', { key: 'l', className: c('dim'), role: 'status', 'aria-live': 'polite' }, t('state.loading')));
  }
  return h('div', {
    className: c('panel'),
    role: 'region',
    'aria-label': t('panel.title'),
    'aria-busy': loading,
  }, children);
}

export function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, dictionaries()), 'plugin-vitals: client dictionaries');
  const t = ctx.locale.bind(NS);
  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register({ name: 'sidebar.panellist', id: NS, order: 25, locale: NS, label: () => t('panel.title') }, Icon));
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: NS, locale: NS }, Panel));
}

export { VERDICT_CODES };
