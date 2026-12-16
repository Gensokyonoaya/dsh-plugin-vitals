// 只读→干预的过渡：给可复制的命令，插件自己从不执行（第三轮专家裁定）。
// 0.4.7 从 format.js 拆出：这是「行动」文本，不是「表格」文本，拆开后 format.js 回到体积闸门内。

import { fmtTokens } from './util.js';

// 停用按 patch 行 id（entryId 形如 include:<rowId>），不是包名——用包名会被 plugin_manager 判 unknown-plugin。
/**
 * 复制命令的唯一真源：CLI verdict 文本与面板按钮都从这里取，避免两处漂移。
 * disable/uninstall 是可直接粘进会话执行的 plugin_manager 命令；prompt 是给对话的追问提示词。
 */
export function hintFor(plugin) {
  const rows = Array.isArray(plugin.rows) ? plugin.rows : [];
  const enabledRows = plugin.enabled === false ? [] : rows.filter((row) => row?.disabled !== true && typeof row?.id === 'string');
  return {
    disable: enabledRows.map((row) => `plugin_manager set_plugin enabled=false target=include:${row.id}`).join('\n'),
    uninstall: `plugin_manager remove_bundle target=${plugin.name}`,
    prompt: `请用 plugin_ops explain ${plugin.name} 说明它的形态、透镜分与工具面开销，并给出停用/替换/保留的判断依据；不要自行修改配置。`,
    record: `plugin_ops action=record kind=decision plugin=${plugin.name} value=keep note=<为什么保留>`,
  };
}

export function executeHint(plugin) {
  const hint = hintFor(plugin);
  const lines = [];
  if (hint.disable) {
    for (const command of hint.disable.split('\n')) lines.push(`    停用：${command}`);
  } else if (plugin.enabled !== false && (plugin.rows ?? []).length > 0) {
    lines.push('    （该插件的 patch 行均已停用，无需再执行停用）');
  }
  // 已停用的插件再给一条「停用」命令只会让人以为还有动作没做（专家 Q18）。
  lines.push(`    卸载：${hint.uninstall}`);
  lines.push('    （执行后跑一次 plugin_ops action=scan，该插件会从建议里消失）');
  return lines;
}

export function admissionBlock(state) {
  const admission = state.admission ?? {};
  const reasons = admission.blockReasons ?? [];
  if (reasons.length === 0) return [];
  const lines = ['准入门禁：'];
  if (reasons.includes('p0-unverified')) {
    lines.push('  ⛔ 存在未核实的 P0 安全红线：先写 security.overrides 或用 trust-check 复核，方可新增/更新插件。');
  }
  if (reasons.includes('over-budget')) {
    const swaps = admission.swaps ?? [];
    lines.push(
      swaps.length > 0
        ? `  ⚠ 工具面超预算（${fmtTokens(admission.anchorTokens ?? admission.latestTokens)} > ${fmtTokens(admission.budget)}）：本次安装须替换 ${swaps.join('、')}。`
        : `  ⚠ 工具面超预算（${fmtTokens(admission.anchorTokens ?? admission.latestTokens)} > ${fmtTokens(admission.budget)}）且未指定替代对象：新装插件须一进一出，先在 decisions.disableCandidates 写替换项。`,
    );
  }
  lines.push('');
  return lines;
}
