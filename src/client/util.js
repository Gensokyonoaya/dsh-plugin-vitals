// 纯函数工具：模板填空、数字格式、时间格式。

export const fill = (template, params) =>
  typeof template === 'string'
    ? template.replace(/\{(\w+)\}/g, (match, key) =>
        params && params[key] !== undefined ? String(params[key]) : match,
      )
    : template;

export const say = (t, key, params) => fill(t(key), params);

export const fmtTokens = (tokens) =>
  tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}K` : String(Math.round(tokens ?? 0));

export const fmtBytes = (bytes) =>
  bytes === null || bytes === undefined ? '—' : bytes >= 1024 ? `${(bytes / 1024).toFixed(1)}KB` : `${bytes}B`;

export const fmtPercent = (ratio) =>
  ratio === null || ratio === undefined ? '—' : `${(ratio * 100).toFixed(1)}%`;

export const stamp = (iso) => {
  if (!iso) return '—';
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? String(iso) : at.toLocaleString();
};

export const fixed = (value) =>
  value === null || value === undefined ? '—' : String(Math.round(value * 10) / 10);
