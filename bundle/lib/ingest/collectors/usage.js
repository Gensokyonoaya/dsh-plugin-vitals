/**
 * 用量：近 N 天每个插件被调用了多少次、失败多少、最后一次是什么时候。
 *
 * 只做聚合，不碰文件系统：原始事实来自 sessions collector，
 * 这样换数据源（比如将来读 tokenMeter）不需要改评分。
 */
import { configOf, io } from './io.js';
import { ownerOf } from './cost.js';

export default {
  id: 'usage',
  order: 40,
  label: { zh: '调用绩效', en: 'Usage' },

  async collect({ runtime, bag }) {
    const cfg = await configOf(runtime);
    const sessions = bag.sessions ?? {};
    // 归属与 cost 采集器保持一致：声明优先 → 前缀 → 宿主内置 → 未归属。
    const declared = new Map(Object.entries(bag.cost?.declared ?? {}));
    const resolve = (tool) => ownerOf(tool, cfg.toolOwnership, declared);
    const activeByTool = sessions.activeDatesByTool ?? {};
    const recent = sessions.callsRecentByTool ?? {};
    const errors = sessions.errorsByTool ?? {};
    const lastCall = sessions.lastCallByTool ?? {};

    const byOwner = {};
    for (const [tool, count] of Object.entries(recent)) {
      const owner = resolve(tool);
      const entry = (byOwner[owner] ??= { owner, calls: 0, errors: 0, lastUsedAt: null, tools: [] });
      entry.calls += count;
      entry.tools.push({ name: tool, calls: count });
    }
    for (const [tool, count] of Object.entries(errors)) {
      const owner = resolve(tool);
      const entry = byOwner[owner];
      if (entry !== undefined) entry.errors += count;
    }
    for (const [tool, at] of Object.entries(lastCall)) {
      const owner = resolve(tool);
      const entry = byOwner[owner];
      if (entry === undefined) continue;
      if (entry.lastUsedAt === null || entry.lastUsedAt < at) entry.lastUsedAt = at;
    }
    // 活跃天数 = 该插件名下所有工具出现过的自然日并集（不是调用次数）。
    const datesByOwner = {};
    for (const [tool, days] of Object.entries(activeByTool)) {
      const owner = resolve(tool);
      const bucket = (datesByOwner[owner] ??= {});
      for (const day of Object.keys(days)) bucket[day] = 1;
    }
    for (const entry of Object.values(byOwner)) {
      entry.tools.sort((a, b) => b.calls - a.calls);
      entry.errorRate = entry.calls > 0 ? entry.errors / entry.calls : 0;
      entry.activeDays = Object.keys(datesByOwner[entry.owner] ?? {}).length;
    }

    return {
      facts: {
        windowDays: sessions.windowDays ?? cfg.benefit?.windowDays ?? 30,
        callsTotal: sessions.callsTotal ?? 0,
        errorsTotal: sessions.errorsTotal ?? 0,
        byOwner,
      },
      warnings: [],
    };
  },
};
