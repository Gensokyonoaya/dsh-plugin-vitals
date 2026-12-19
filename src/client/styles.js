// 样式真源：一份机器可压缩的 CSS 文本 + 类名表。
// 规则：只用 --dsw-alias-* / --dsw-font-* / --dsw-radius-* 主题变量，禁止 #hex。
// 客户端把 css 渲染成 <style> 标签一次，组件只用 className（比内联 style 对象省数倍体积）。

const tokens = {
  labelPrimary: 'var(--dsw-alias-label-primary)',
  labelSecondary: 'var(--dsw-alias-label-secondary)',
  labelTertiary: 'var(--dsw-alias-label-tertiary)',
  bgBase: 'var(--dsw-alias-bg-base)',
  bgLayer1: 'var(--dsw-alias-bg-layer-1)',
  bgLayer2: 'var(--dsw-alias-bg-layer-2)',
  brand: 'var(--dsw-alias-brand-primary)',
  success: 'var(--dsw-alias-state-success-primary)',
  warn: 'var(--dsw-alias-state-warn-primary)',
  error: 'var(--dsw-alias-state-error-primary)',
  fontXs: 'var(--dsw-font-xs-13-font-size, 13px)',
  fontSm: 'var(--dsw-font-sm-14-font-size, 14px)',
  fontMd: 'var(--dsw-font-md-16-font-size, 16px)',
  fontXxs: 'var(--dsw-font-xxxs-11-font-size, 11px)',
  radiusXs: 'var(--dsw-radius-xs, 4px)',
  radiusSm: 'var(--dsw-radius-sm, 6px)',
  radiusMd: 'var(--dsw-radius-md, 8px)',
  borderL1: 'var(--dsw-alias-border-l1)',
  borderL2: 'var(--dsw-alias-border-l2)',
  borderL3: 'var(--dsw-alias-border-l3)',
};

export const PREFIX = 'pb';

export const css = `
.${PREFIX}-panel{container-type:inline-size;display:flex;flex-direction:column;gap:8px;padding:12px 14px;min-height:0;box-sizing:border-box;overflow-y:auto;color:${tokens.labelPrimary};background:${tokens.bgBase};font-size:${tokens.fontXs};width:100%;max-width:1040px;margin:0 auto}
.${PREFIX}-kpi{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:6px}
.${PREFIX}-kpi-v{font-size:15px;line-height:1.25;font-weight:600;font-variant-numeric:tabular-nums}
.${PREFIX}-kpi-l{font-size:${tokens.fontXxs};color:${tokens.labelTertiary}}
.${PREFIX}-num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.${PREFIX}-zero{color:${tokens.labelTertiary}}
.${PREFIX}-caret{display:inline-block;width:10px;color:${tokens.labelTertiary}}
.${PREFIX}-tr:hover{background:${tokens.bgLayer2}}
.${PREFIX}-triage-row{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;padding:4px 0;border-bottom:1px solid ${tokens.borderL1}}
.${PREFIX}-pill{display:inline-block;padding:0 6px;border-radius:999px;border:1px solid ${tokens.borderL3};font-size:${tokens.fontXxs};color:${tokens.labelSecondary};white-space:nowrap}
.${PREFIX}-pill-warn{border-color:${tokens.warn};color:${tokens.labelPrimary}}
.${PREFIX}-pill-danger{border-color:${tokens.error};color:${tokens.labelPrimary}}
.${PREFIX}-hint{font-size:${tokens.fontXxs};color:${tokens.labelTertiary};margin-left:8px;font-weight:400}
.${PREFIX}-bars{display:flex;align-items:flex-end;gap:4px;height:56px;padding:4px 0}
.${PREFIX}-bar-warn{background:${tokens.warn}}
.${PREFIX}-card{border:1px solid ${tokens.borderL2};background:${tokens.bgLayer1};border-radius:${tokens.radiusMd};padding:10px}
.${PREFIX}-title{font-size:${tokens.fontXs};font-weight:600;margin-bottom:6px}
.${PREFIX}-h{font-size:${tokens.fontMd};margin:0}
.${PREFIX}-muted{color:${tokens.labelSecondary}}
.${PREFIX}-dim{color:${tokens.labelTertiary}}
.${PREFIX}-xs{font-size:${tokens.fontXxs}}
.${PREFIX}-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.${PREFIX}-between{justify-content:space-between}
.${PREFIX}-col{display:flex;flex-direction:column;gap:3px}
.${PREFIX}-scroll{overflow-x:auto}
.${PREFIX}-table{width:100%;border-collapse:collapse}
.${PREFIX}-th{text-align:left;padding:4px 6px;border-bottom:1px solid ${tokens.borderL2};color:${tokens.labelSecondary};font-weight:500;white-space:nowrap}
.${PREFIX}-td{padding:4px 6px;border-bottom:1px solid ${tokens.borderL1}}
.${PREFIX}-name{padding:4px 6px;border-bottom:1px solid ${tokens.borderL1};min-width:120px;word-break:break-all}
.${PREFIX}-group-row{padding:4px 6px;background:${tokens.bgLayer2};color:${tokens.labelSecondary};font-weight:600;text-align:left;border-bottom:1px solid ${tokens.borderL2}}
.${PREFIX}-tr{cursor:pointer}
.${PREFIX}-name-button:focus-visible,.${PREFIX}-button:focus-visible{outline:2px solid ${tokens.brand};outline-offset:1px}
.${PREFIX}-grade{display:inline-block;min-width:34px;text-align:center;padding:0 4px;border-radius:${tokens.radiusXs};color:${tokens.labelPrimary};border:2px solid ${tokens.borderL3};font-weight:600}
.${PREFIX}-grade-healthy{border-color:${tokens.success}}
.${PREFIX}-grade-watch{border-color:${tokens.warn}}
.${PREFIX}-grade-action{border-color:${tokens.error}}
.${PREFIX}-grade-blocked{border-color:${tokens.error}}
.${PREFIX}-grade-unknown{border-style:dashed}
.${PREFIX}-button{padding:3px 8px;white-space:nowrap;border-radius:${tokens.radiusSm};border:1px solid ${tokens.borderL3};background:${tokens.bgLayer2};color:${tokens.labelPrimary};cursor:pointer;font:inherit}
.${PREFIX}-button-active{border-color:${tokens.brand}}
.${PREFIX}-button-mini{padding:0 6px;font-size:${tokens.fontXxs}}
.${PREFIX}-notice{border:1px solid ${tokens.warn};border-radius:${tokens.radiusSm};padding:8px;color:${tokens.labelPrimary}}
.${PREFIX}-alert{border:1px solid ${tokens.error};border-radius:${tokens.radiusSm};padding:8px;color:${tokens.labelPrimary}}
.${PREFIX}-bar{height:6px;border-radius:${tokens.radiusSm};background:${tokens.bgLayer2};overflow:hidden;flex:1;min-width:120px}
.${PREFIX}-bar-fill{height:100%;background:${tokens.brand}}
.${PREFIX}-bar-over{background:${tokens.error}}
.${PREFIX}-drawer{background:${tokens.bgLayer2};padding:6px 10px}
.${PREFIX}-dim-row{display:grid;grid-template-columns:72px 1fr 48px;gap:8px;align-items:center}
@container (max-width:640px){.${PREFIX}-kpi{grid-template-columns:repeat(2,minmax(0,1fr))}}
.${PREFIX}-right{text-align:right}
.${PREFIX}-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.${PREFIX}-plot{position:relative}
.${PREFIX}-dot{position:absolute;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:999px;background:${tokens.brand}}
.${PREFIX}-input{padding:3px 8px;border-radius:${tokens.radiusSm};border:1px solid ${tokens.borderL3};background:${tokens.bgBase};color:${tokens.labelPrimary};font:inherit;min-width:120px}
.${PREFIX}-name-button{all:unset;display:block;width:100%;text-align:left;cursor:pointer}
.${PREFIX}-code{display:block;margin-top:2px;font-size:${tokens.fontXxs};color:${tokens.labelSecondary};white-space:pre-wrap;word-break:break-all;user-select:all}
`;

export function badge(health) {
  return `${PREFIX}-grade ${PREFIX}-grade-${health ?? 'N'}`;
}

export function barFillClass(ratio) {
  if (ratio > 1) return `${PREFIX}-bar-fill ${PREFIX}-bar-over`;
  if (ratio >= 0.75) return `${PREFIX}-bar-fill ${PREFIX}-bar-warn`;
  return `${PREFIX}-bar-fill`;
}

export function barWidth(ratio) {
  return Math.max(0, Math.min(1, ratio)) * 100 + '%';
}
