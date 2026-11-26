/**
 * 命令表面：/plugin-ops [status|scan|cost|usage|market|verdict|report|explain <name>]
 *
 * 命令直接对 agent 执行、不进模型 turn，所以它是「我想看的时候立刻看一眼」的入口；
 * 需要模型参与解释时才用工具。
 */
import { ensureState } from '../app/runtime.js';
import { scanText, statusText, costText, usageText, marketText, verdictText, explainText } from '../domain/format.js';

const USAGE = '用法：/plugin-vitals [status|scan|cost|usage|market|verdict|report|explain <插件名>]（旧名 /plugin-ops 仍可用到 0.6.0）';

export function registerCommand(sctx, runtime) {
  const register = sctx?.commands?.register;
  if (typeof register !== 'function') {
    runtime.logger.warn('[plugin-vitals] commands 服务不可用，跳过命令注册');
    return;
  }
  const definition = {
    name: 'plugin-vitals',
    description: '插件运营速查：评分、成本、用量、建议（只读）',
    input: { hint: 'status | scan | cost | usage | market | verdict | report | explain <name>' },
    async handler(invocation) {
      const raw = String(invocation?.rawInput ?? '').trim();
      const [sub = 'status', ...rest] = raw.split(/\s+/);
      try {
        const state = await ensureState(runtime, {});
        switch (sub) {
          case 'status':
            return { kind: 'success', text: statusText(state) };
          case 'scan':
          case 'evaluate':
            return { kind: 'success', text: scanText(state) };
          case 'cost':
            return { kind: 'success', text: costText(state) };
          case 'usage':
            return { kind: 'success', text: usageText(state) };
          case 'market':
            return { kind: 'success', text: marketText(state) };
          case 'verdict':
            return { kind: 'success', text: verdictText(state) };
          case 'explain':
            if (rest.length === 0) return { kind: 'error', text: USAGE };
            return { kind: 'success', text: explainText(state, rest[0]) };
          case 'report':
            return { kind: 'success', text: '月报需要落盘，请用工具：{"action":"report"}' };
          default:
            return { kind: 'error', text: USAGE };
        }
      } catch (error) {
        return { kind: 'error', text: `采集失败：${error instanceof Error ? error.message : String(error)}` };
      }
    },
  };
  // 主名 + 旧名并存：改名后老用户的肌肉记忆还在，旧名保留到 0.6.0 并在描述里标注弃用。
  for (const [name, note] of [['plugin-vitals', ''], ['plugin-ops', '（旧名，0.6.0 移除）']]) {
    const disposable = register.call(sctx.commands, { ...definition, name, description: `${definition.description}${note}` });
    if (typeof disposable === 'function') runtime.disposers.push(disposable);
  }
}
