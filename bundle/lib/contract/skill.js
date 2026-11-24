/**
 * 技能表面：把「每月运营剧本」以 skill 形式注册，随包发布、不依赖会话记忆。
 *
 * 只有用户显式加载（或被描述命中）时才进上下文，常驻成本 ≈ 一条描述。
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL_FILE = fileURLToPath(new URL('../../skill/SKILL.md', import.meta.url));
const FALLBACK = `# 插件运营\n\n运行 \`plugin_ops action=scan\` 看评分、\`plugin_ops action=verdict\` 看建议；任何启停/替换都先向用户确认。\n`;

export async function registerSkill(sctx, runtime) {
  const register = sctx?.skills?.register;
  if (typeof register !== 'function') return;
  let content = FALLBACK;
  try {
    content = await fsp.readFile(SKILL_FILE, 'utf8');
  } catch (error) {
    runtime.logger.warn(`[plugin-vitals] 读不到 SKILL.md：${error instanceof Error ? error.message : String(error)}`);
  }
  const disposable = register.call(sctx.skills, {
    name: 'plugin-vitals',
    description: '插件运营：每月体检、评分与维护建议（本地 DSH 插件），需要看插件绩效/成本/版本时加载。',
    content,
    source: 'runtime',
    path: path.dirname(SKILL_FILE),
  });
  if (typeof disposable === 'function') runtime.disposers.push(disposable);
}
