/**
 * record：唯一写入口，只写自己的 config.json。
 * 校验只有三条（kind 白名单、插件存在、value 类型/范围）；不备份、不回显 diff。
 */
import { configFor } from '../app/runtime.js';

export const RECORD_KINDS = ['decision', 'security_override', 'classify'];
const CLASSIFY_FORMS = ['guardrail', 'gateway', 'knowledge', 'ui', 'execution'];
const CLASSIFY_SRMs = ['strategic', 'leverage', 'bottleneck', 'routine'];

export async function recordText(runtime, state, args) {
  const kind = args?.kind;
  if (!RECORD_KINDS.includes(kind)) return `record 需要 kind=${RECORD_KINDS.join('|')}`;
  if (runtime.inflight !== null) return '扫描进行中，稍后再写。';
  const name = typeof args?.plugin === 'string' ? args.plugin.trim() : '';
  if (name === '') return 'record 需要 plugin（插件名）。';
  const known = [...state.plugins.map((row) => row.name), ...(state.self ? [state.self.name] : [])];
  if (!known.includes(name)) return `没找到插件 ${name}；候选：${known.slice(0, 3).join('、')}`;
  const value = args?.value;
  const note = typeof args?.note === 'string' && args.note.trim() !== '' ? args.note.trim().slice(0, 200) : '';
  const next = JSON.parse(JSON.stringify(await configFor(runtime)));
  next.decisions = next.decisions ?? { disableCandidates: [] };
  next.security = next.security ?? {};
  next.tiers = next.tiers ?? { byPlugin: {} };
  next.tiers.byPlugin = next.tiers.byPlugin ?? {};

  if (kind === 'decision') {
    if (value !== 'disable' && value !== 'keep') return 'decision 的 value 只能是 disable 或 keep。';
    const list = (next.decisions.disableCandidates ?? []).filter((item) => {
      const itemName = typeof item === 'string' ? item : item?.name;
      return itemName !== name;
    });
    if (value === 'disable') list.push(name);
    next.decisions.disableCandidates = list;
  } else if (kind === 'security_override') {
    const score = Number(value);
    if (!Number.isFinite(score) || score < 0 || score > 100) return 'security_override 的 value 必须是 0–100 的数字。';
    if (note === '') return 'security_override 需要 note 说明为什么这样判定。';
    next.security.overrides = { ...(next.security.overrides ?? {}), [name]: { score: Math.round(score), note } };
  } else {
    const text = typeof value === 'string' ? value : '';
    const [field, target] = text.split(':');
    if (field === 'form' && CLASSIFY_FORMS.includes(target)) next.tiers.byPlugin[name] = { ...(next.tiers.byPlugin[name] ?? {}), form: target };
    else if (field === 'srm' && CLASSIFY_SRMs.includes(target)) next.tiers.byPlugin[name] = { ...(next.tiers.byPlugin[name] ?? {}), srm: target };
    else return `classify 的 value 应为 form:${CLASSIFY_FORMS.join('|')} 或 srm:${CLASSIFY_SRMs.join('|')}。`;
  }

  await runtime.io.writeJson(runtime.paths.config, next);
  runtime.config = null;
  runtime.state = null;
  runtime.inflight = null;
  return `已记录：${name} ${kind}=${typeof value === 'string' ? value : String(value)}${note ? `（${note}）` : ''}`;
}
