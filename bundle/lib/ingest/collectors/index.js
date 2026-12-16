/**
 * collector 注册表。
 *
 * 约定：lib/collectors/<id>.js 默认导出一个对象 { id, label, order, collect }。
 * 新增数据源 = 加一个文件（order 决定先后），不改本文件以外的任何代码。
 * 每个 collector 独立隔离：失败只写 warning，并让依赖它的维度记「未测」。
 */
import fsp from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('.', import.meta.url));

export async function listCollectors(disabled = []) {
  const files = await fsp.readdir(DIR);
  const defs = [];
  for (const file of files) {
    if (!file.endsWith('.js') || file === 'index.js') continue;
    let mod;
    try {
      mod = await import(new URL(file, import.meta.url));
    } catch (error) {
      defs.push({
        id: file.replace(/\.js$/, ''),
        order: 999,
        broken: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    const def = mod.default;
    if (!def || typeof def.collect !== 'function' || typeof def.id !== 'string') continue;
    if (disabled.includes(def.id)) continue;
    defs.push(def);
  }
  return defs.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

export async function collectAll(runtime, { force = false, windowDays, onProgress } = {}) {
  const config = runtime.config ?? {};
  const defs = await listCollectors(config.disabledCollectors ?? []);
  const bag = { warnings: [], collectors: [], generatedAt: new Date().toISOString() };

  for (const [index, def] of defs.entries()) {
    // 进度回调：异步扫描时面板/命令要靠它显示「3/7（market）」，否则 90 秒里像卡死。
    onProgress?.({ index, total: defs.length, id: def.id, label: def.label?.zh ?? def.id });
    if (def.broken !== undefined) {
      bag.warnings.push(`${def.id}: collector 加载失败（${def.broken}）`);
      bag.collectors.push({ id: def.id, ok: false, error: def.broken });
      continue;
    }
    if (runtime.disposed === true) throw new Error('runtime disposed');
    const startedAt = Date.now();
    try {
      const result = await def.collect(
        { runtime, config, force, bag, windowDays, onProgress: (message) => onProgress?.({ index, total: defs.length, id: def.id, detail: message }) },
        bag,
      );
      bag[def.id] = result?.facts ?? {};
      for (const warning of result?.warnings ?? []) bag.warnings.push(`${def.id}: ${warning}`);
      bag.collectors.push({ id: def.id, ok: true, ms: Date.now() - startedAt });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      bag[def.id] = bag[def.id] ?? {};
      bag.warnings.push(`${def.id}: ${message}`);
      bag.collectors.push({ id: def.id, ok: false, ms: Date.now() - startedAt, error: message });
    }
  }
  onProgress?.({ index: defs.length, total: defs.length, id: null, done: true });

  return bag;
}
