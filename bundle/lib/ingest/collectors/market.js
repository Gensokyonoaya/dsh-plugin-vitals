/**
 * 市场：版本是否落后、最近发布时间、周下载量。
 *
 * 数据源只用 npm 公共接口（实测本机可直连、单包 2.3s 内）：
 *   registry.npmjs.org/<pkg> 与 api.npmjs.org/downloads/point/last-week/<pkg>。
 * 目录站（8MB、国内 142s）默认关闭，config.market.catalogEnabled 才抓。
 * 24 小时缓存：评分不该因为一次网络抖动就变脸。
 */
import { io } from './io.js';
import { compareVersions } from '../../domain/versions.js';

async function fetchJson(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/** 固定并发跑异步任务；不用第三方库，避免多一个依赖。 */
async function pool(items, limit, worker) {
  const queue = [...items];
  const size = Math.max(1, Math.min(limit, queue.length));
  await Promise.all(Array.from({ length: size }, async () => {
    while (queue.length > 0) {
      const item = queue.shift();
      await worker(item);
    }
  }));
}

function registryPath(name) {
  // scoped 包必须写成 @scope%2fname（registry 只接受编码后的斜杠）
  return name.startsWith('@') ? name.replace('/', '%2f') : encodeURIComponent(name);
}

/** 非公网 npm 注册表来源的 spec：本地目录/链接、git、URL、.tgz 等。 */
const NON_REGISTRY_SPEC = /^(file:|link:|workspace:|portal:|git\+|git:|github:|gitlab:|bitbucket:|https?:|ssh:|\.{0,2}[\\/]|[A-Za-z]:[\\/]|~[\\/]|\\\\|.*\.(?:tgz|tar\.gz)(?:$|[?#]))/i;

function matchesPattern(name, pattern) {
  if (typeof pattern !== 'string' || pattern.trim() === '') return false;
  const raw = pattern.trim();
  if (!raw.includes('*')) return name === raw;
  const source = raw.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${source}$`).test(name);
}

/** 是否可以向公网 npm 查询；返回跳过原因或 null。 */
function skipReason(plugin, config, selfName) {
  if (plugin.name === selfName) return 'self';
  if (plugin.private === true) return 'private';
  const spec = typeof plugin.spec === 'string' ? plugin.spec.trim() : '';
  if (spec !== '' && NON_REGISTRY_SPEC.test(spec)) return 'local-spec';
  const exclude = Array.isArray(config.market?.exclude) ? config.market.exclude : [];
  if (exclude.some((pattern) => matchesPattern(plugin.name, pattern))) return 'excluded';
  return null;
}

export default {
  id: 'market',
  order: 50,
  label: { zh: '市场与维护', en: 'Market & maintenance' },

  async collect({ runtime, config, force, bag }) {
    const market = config.market ?? {};
    const warnings = [];
    // force 只表示「重新算状态」，不表示「重抓网络」：数据本身是时间型缓存（默认 24h），
    // 一次面板刷新不该把 27 个包再抓一遍（实测 7.8s）。要强制刷新市场数据用 refresh:true。
    const bypass = runtime.refreshMarket === true;
    const cachedDoc = bypass ? null : await io(runtime).readJson(runtime.paths.marketCache, null);
    const fresh =
      cachedDoc !== null && Date.now() - Date.parse(cachedDoc.savedAt ?? '') < (config.caches?.marketMaxAgeMs ?? 86400000);
    if (fresh) {
      return { facts: { ...cachedDoc, fromCache: true }, warnings: [] };
    }

    // 即使 force 也读一次旧缓存：某个包这次抓失败时沿用上次结果，不能让一次网络抖动
    // 把好数据冲掉（否则维护维度会从 100 直接掉成「未测 60」）。
    const previousDoc = await io(runtime).readJson(runtime.paths.marketCache, null);
    const previous = previousDoc?.byPackage ?? {};
    const installed = (bag.inventory?.plugins ?? []).filter((plugin) => plugin.installed !== false);
    const names = installed.map((plugin) => plugin.name).filter((name) => name !== '');
    if (names.length === 0) {
      return {
        facts: { byPackage: {}, savedAt: new Date().toISOString(), fromCache: false },
        warnings: ['没有可查询的包名（inventory 为空）'],
      };
    }

    const timeout = market.requestTimeoutMs ?? 12000;
    const concurrency = market.concurrency ?? 6;
    const selfName = config.selfPlugin ?? 'dsh-plugin-vitals';
    const byPackage = {};
    const skipped = {};
    const byName = new Map(installed.map((plugin) => [plugin.name, plugin]));
    await pool(names, concurrency, async (name) => {
      const reason = skipReason(byName.get(name) ?? { name }, config, selfName);
      if (reason !== null) {
        skipped[name] = reason;
        byPackage[name] = { latest: null, publishedAt: null, versions: 0, downloadsWeekly: null, unpublished: true, skipped: reason };
        return;
      }
      try {
        const meta = await fetchJson(`${market.registry}${registryPath(name)}`, timeout);
        const latest = meta['dist-tags']?.latest ?? null;
        const publishedAt = latest !== null ? (meta.time?.[latest] ?? null) : null;
        let downloadsWeekly = null;
        try {
          const dls = await fetchJson(`${market.downloads}${encodeURIComponent(name)}`, timeout);
          downloadsWeekly = typeof dls?.downloads === 'number' ? dls.downloads : null;
        } catch {
          /* 下载量拿不到不影响版本判断 */
        }
        byPackage[name] = { latest, publishedAt, versions: Object.keys(meta.versions ?? {}).length, downloadsWeekly };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes('404')) {
          // 仓库里有、npm 上没有（本地包/私有包）属于正常情况，不报错。
          byPackage[name] = { latest: null, publishedAt: null, versions: 0, downloadsWeekly: null, unpublished: true };
          return;
        }
        const prev = previous[name];
        if (prev !== undefined && prev.error === undefined) {
          byPackage[name] = { ...prev, stale: true };
          warnings.push(`${name}: 市场查询失败（${message}），沿用上次结果`);
        } else {
          byPackage[name] = { error: message };
          warnings.push(`${name}: 市场查询失败（${message}）`);
        }
      }
    });

    const doc = { version: 1, savedAt: new Date().toISOString(), byPackage, skipped };
    await io(runtime).writeJson(runtime.paths.marketCache, doc);
    return { facts: { ...doc, fromCache: false }, warnings };
  },
};
