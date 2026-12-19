import React from 'react';
import { PREFIX } from '../styles.js';
import { say, fmtTokens, stamp } from '../util.js';

const h = React.createElement;
const c = (name) => `${PREFIX}-${name}`;

// 纵轴不用 0..max，而是按 [min*0.85, max*1.05] 铺满高度，否则 18.8K 与 19.6K 的差别会被压成一条水平线。
// 数据点少于 2 个（或所有值相同）时不画折线，改画柱状，避免「一条死横线」。
function series(data) {
  const points = [];
  let skipped = 0;
  for (const entry of data.history ?? []) {
    const value = entry && (entry.latestTokens ?? entry.toolTokens);
    // 旧账本条目没有这个口径：少画一个点，也不能补 0 画出假悬崖。
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      skipped += 1;
      continue;
    }
    points.push({ at: entry.at, value });
  }
  return { points, skipped };
}

function Bars({ points }) {
  const max = Math.max(...points.map((point) => point.value), 1);
  return h('div', { className: c('bars'), role: 'img', 'aria-label': points.map((p) => fmtTokens(p.value)).join(' · ') },
    points.map((point, index) => h('div', {
      key: String(index),
      title: `${stamp(point.at)} ${fmtTokens(point.value)}`,
      style: {
        flex: 1,
        height: `${Math.max(6, (point.value / max) * 100)}%`,
        background: 'var(--dsw-alias-brand-primary)',
        borderRadius: 'var(--dsw-radius-xs, 4px)',
        opacity: 0.85,
      },
    })));
}

export function TrendBlock({ data, t }) {
  const { points, skipped } = series(data);
  const skippedNote = skipped > 0
    ? h('div', { key: 'k', className: c('dim') }, say(t, 'trend.skipped', { n: skipped }))
    : null;
  const title = h('div', { key: 't', className: c('title') }, t('trend.title'));
  if (points.length === 0) {
    return h('div', { className: c('card') }, [
      title,
      h('div', { key: 'e', className: c('dim') }, t('trend.empty')),
      skippedNote,
    ]);
  }
  const values = points.map((point) => point.value);
  const latest = data.totals?.latestTokens ?? values[values.length - 1];
  const peak = Math.max(...values);
  const floor = Math.min(...values);
  const flat = points.length < 2 || peak - floor <= 0;
  if (flat) {
    return h('div', { className: c('card') }, [
      title,
      h(Bars, { key: 'bars', points }),
      h('div', { key: 'f', className: c('dim') }, t('trend.few')),
      skippedNote,
    ]);
  }
  const span = Math.max(1, peak - floor);
  const lo = floor - span * 0.18;
  const hi = peak + span * 0.18;
  const width = 100;
  const height = 56;
  const y = (value) => {
    const ratio = (value - lo) / Math.max(1, hi - lo);
    return (height - 8) - ratio * (height - 16);
  };
  const x = (index) => (index / (points.length - 1)) * width;
  const labels = points.map((point) => `${stamp(point.at)} ${fmtTokens(point.value)}`);
  const line = points.map((point, index) => `${x(index).toFixed(1)},${y(point.value).toFixed(1)}`).join(' ');
  const area = `0,${height} ${line} ${width},${height}`;
  return h('div', { className: c('card') }, [
    title,
    h('div', { key: 'plot', className: c('plot') }, [
      h('svg', {
        key: 'svg',
        viewBox: `0 0 ${width} ${height}`,
        preserveAspectRatio: 'none',
        width: '100%',
        height: String(height),
        role: 'img',
        'aria-label': say(t, 'trend.alt', { n: points.length, max: fmtTokens(peak), last: fmtTokens(latest) }),
        style: { display: 'block', width: '100%' },
      }, [
        h('polygon', { key: 'a', points: area, fill: 'var(--dsw-alias-brand-primary)', 'fill-opacity': 0.1 }),
        h('polyline', {
          key: 'l',
          points: line,
          fill: 'none',
          stroke: 'var(--dsw-alias-brand-primary)',
          'stroke-width': 2,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          'vector-effect': 'non-scaling-stroke',
        }),
      ]),
      // 标记点用 HTML 覆盖层按百分比定位：折线横向拉伸时圆点不再被压成椭圆，每点自带 title。
      ...labels.map((label, index) => h('span', {
        key: `d${index}`,
        className: c('dot'),
        title: label,
        style: { left: `${x(index)}%`, top: `${y(points[index].value)}px` },
      })),
    ]),
    h('ul', { key: 'sr', className: c('sr') },
      labels.map((label, index) => h('li', { key: `l${index}` }, label))),
    h('div', { key: 's', className: c('dim') },
      `${say(t, 'trend.summary', { max: fmtTokens(peak), last: fmtTokens(latest) })}`
      + ` · ${say(t, 'trend.caliber', { latest: fmtTokens(latest), peak: fmtTokens(peak), max: fmtTokens(data.headerTokensRaw ?? peak) })}`),
    h('div', { key: 'n', className: c('dim') }, t('trend.caliberNote')),
    skippedNote,
  ]);
}
