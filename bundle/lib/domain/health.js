/**
 * 健康态与形态分组。
 *
 * 健康态回答「要不要动作」，分数回答「好不好」——两者不混用：
 * 一个分数很高但安全红线未核实的插件是 BLOCKED，不是 HEALTHY。
 * 分工：健康态只看建议码与开关状态，因此换权重、换阈值都不影响它。
 */

const ACTIONABLE = new Set(['DECIDED', 'IDLE_EXPENSIVE', 'DISABLE_CANDIDATE', 'UPDATE_ISSUE']);
const FORM_ORDER = ['guardrail', 'gateway', 'knowledge', 'ui', 'execution'];

export function healthOf(row) {
  if (row.verdicts.includes('P0_SECURITY')) return 'blocked';
  if (row.verdicts.some((code) => ACTIONABLE.has(code))) {
    return row.verdicts.includes('DECIDED') && row.enabled === false ? 'watch' : 'action';
  }
  if (row.verdicts.length > 0) return 'watch';
  return 'healthy';
}

/** 按形态分组，顺序固定，避免每次跑出来顺序不同；best 供面板显示该组最高透镜分。 */
export function groupForms(rows) {
  const groups = Object.fromEntries(FORM_ORDER.map((form) => [form, []]));
  for (const row of rows) {
    const form = groups[row.form] === undefined ? 'execution' : row.form;
    groups[form].push(row.name);
  }
  return Object.fromEntries(
    FORM_ORDER.map((form) => [
      form,
      {
        count: groups[form].length,
        plugins: groups[form],
        best: Math.max(0, ...rows.filter((row) => row.form === form).map((row) => row.lensScore ?? 0)),
      },
    ]),
  );
}
