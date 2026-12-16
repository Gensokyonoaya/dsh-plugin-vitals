/**
 * 安全：跑 dsh-trust-check 的 CLI，拿静态扫描结果。
 *
 * 为什么调 CLI 而不是 import 它的内部模块：扫描器的评分口径由它自己决定，
 * 这里只负责「拿到结构化结果 + 缓存」，不复制它的启发式规则。
 *
 * 缓存策略（v4，单包粒度 + 增量扫描）：
 * - 过去用一个全局指纹（所有依赖目录 mtime 一起哈希）：只要升级 1 个插件，25 个没变的
 *   插件也要陪跑近 5 分钟；而且 Windows/NTFS 下改子目录里的源码不一定更新顶层目录 mtime，
 *   会「源码变了却命中旧缓存」。
 * - 现在每个包单独算指纹（版本 + package.json / cordis.patch.yml / 入口文件 mtime），
 *   只有指纹变化的包才重扫；未变化的包沿用缓存。0 变化时 0 次 CLI。
 * - 单包扫描必须带 `--spec <精确版本>`：否则扫描器会多扣「install spec is not pinned」10 分，
 *   导致增量分数与全量 profile 扫描不一致（实测 config-manager 0 分 vs 5 分，加上精确版本后一致）。
 */
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { statMtime } from './fsPort.js';
import { io } from './io.js';

const CACHE_VERSION = 4;

function readJsonSafe(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function scannerVersion(profileDir) {
  const cliPkg = path.join(profileDir, 'node_modules', 'dsh-trust-check', 'package.json');
  return readJsonSafe(cliPkg)?.version ?? 'missing';
}

function entryFile(packageDir, manifest) {
  const main = typeof manifest?.main === 'string' && manifest.main.length > 0 ? manifest.main : 'index.js';
  return path.join(packageDir, main);
}

function profileDeps(profileDir) {
  const manifest = readJsonSafe(path.join(profileDir, 'package.json'));
  return Object.keys(manifest?.dependencies ?? {}).sort();
}

/** 单包内容指纹：版本 + 三个会影响扫描结果的 mtime + 扫描器版本。 */
export function packageFingerprint(profileDir, name) {
  const packageDir = path.join(profileDir, 'node_modules', name);
  const manifest = readJsonSafe(path.join(packageDir, 'package.json'));
  const parts = [
    name,
    String(manifest?.version ?? 'unknown'),
    statMtime(path.join(packageDir, 'package.json')),
    statMtime(path.join(packageDir, 'cordis.patch.yml')),
    statMtime(entryFile(packageDir, manifest)),
    `scanner@${scannerVersion(profileDir)}`,
  ];
  return crypto.createHash('sha256').update(parts.join(':')).digest('hex').slice(0, 16);
}

/** 全量指纹：保留给「整体缓存是否还值得信任」的诊断/日志，不再作为命中条件。 */
export function contentFingerprint(profileDir, config) {
  const parts = profileDeps(profileDir).map((name) => `${name}:${packageFingerprint(profileDir, name)}`);
  parts.push(`scanner@${scannerVersion(profileDir)}`);
  return crypto.createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 16);
}

function runCli(cliPath, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    // 宿主进程是 Electron（process.execPath = "DSH NEXT.exe"），直接 spawn 它跑脚本会
    // 当成启动第二个应用而失败；ELECTRON_RUN_AS_NODE=1 让它以 Node 运行时执行脚本。
    execFile(
      process.execPath,
      [cliPath, ...args],
      {
        timeout: timeoutMs,
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      },
      (error, stdout) => {
        if (error) reject(error);
        else resolve(stdout);
      },
    );
  });
}

async function defaultRunner({ cliPath, mode, profileName, dir, spec, timeoutMs }) {
  const args = mode === 'package' ? ['--dir', dir, '--spec', spec, '--json'] : ['--profile', profileName, '--json'];
  return runCli(cliPath, args, timeoutMs);
}

function normalizePlugins(report) {
  const byPackage = {};
  for (const plugin of report?.plugins ?? []) {
    if (typeof plugin?.name !== 'string') continue;
    byPackage[plugin.name] = {
      name: plugin.name,
      version: plugin.version ?? null,
      score: typeof plugin.score === 'number' ? plugin.score : null,
      band: plugin.band ?? null,
      redLines: Array.isArray(plugin.redLines) ? plugin.redLines : [],
      capabilities: Array.isArray(plugin.capabilities) ? plugin.capabilities : [],
      summary: plugin.summary ?? null,
    };
  }
  return byPackage;
}

async function pool(items, size, worker) {
  const queue = [...items];
  const results = [];
  const run = async () => {
    for (;;) {
      const item = queue.shift();
      if (item === undefined) return;
      results.push(await worker(item));
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, queue.length) }, run));
  return results;
}

function scanDoc({ byPackage, fingerprints, report, savedAt }) {
  return {
    version: CACHE_VERSION,
    savedAt,
    generatedAt: report?.generatedAt ?? null,
    schemaVersion: report?.schemaVersion ?? null,
    audited: Object.keys(byPackage).length,
    byPackage,
    packages: Object.fromEntries(
      Object.entries(byPackage).map(([name, entry]) => [name, { fingerprint: fingerprints[name] ?? null, ...entry }]),
    ),
  };
}

export default {
  id: 'trust',
  order: 70,
  label: { zh: '安全扫描', en: 'Security scan' },

  async collect({ runtime, config, onProgress }) {
    const warnings = [];
    const cached = await io(runtime).readJson(runtime.paths.trustCache, null);
    const cliPath = path.join(
      runtime.profileDir,
      config.trust?.cliRelativePath ?? 'node_modules/dsh-trust-check/bin/trust-check.mjs',
    );
    const runner = runtime.trustRunner ?? defaultRunner;
    const bypass = runtime.refreshTrust === true;
    const names = profileDeps(runtime.profileDir);
    const fingerprints = {};
    for (const name of names) fingerprints[name] = packageFingerprint(runtime.profileDir, name);

    const cacheValid = cached !== null && cached.version === CACHE_VERSION;
    const cachedPackages = cacheValid ? cached.packages ?? {} : {};
    const changed = names.filter((name) => cachedPackages[name]?.fingerprint !== fingerprints[name]);
    const removed = Object.keys(cachedPackages).filter((name) => !names.includes(name));

    // 指纹全命中、且没有任何包被移除 → 0 次 CLI。
    if (!bypass && cacheValid && changed.length === 0 && removed.length === 0) {
      return {
        facts: { ...cached, fromCache: true, cachedHit: 'fingerprint' },
        warnings: [],
        cachedHit: 'fingerprint',
      };
    }

    if (!io(runtime).exists(cliPath)) {
      const warning = '未安装 dsh-trust-check，安全维度记为未测';
      if (cached !== null) return { facts: { ...cached, fromCache: true, stale: true }, warnings: [warning] };
      return { facts: { byPackage: {}, missing: true }, warnings: [warning] };
    }

    const failMessage = (error) => (error instanceof Error ? error.message : String(error));
    const timeoutHint = (ms) =>
      /ETIMEDOUT|timed? ?out|killed|SIGTERM/i.test(ms)
        ? `（超过 ${Math.round((config.trust?.timeoutMs ?? 600000) / 1000)}s；本机实测单次 80–280s，可调大 trust.timeoutMs 或错峰）`
        : '';

    // 增量路径：只重扫指纹变化的包（并发 2，单包超时默认 180s）。
    if (!bypass && cacheValid && changed.length > 0) {
      onProgress?.(`trust-check 增量扫描 ${changed.length} 个包`);
      try {
        const perPackageTimeout = config.trust?.perPackageTimeoutMs ?? 180000;
        const concurrency = Math.max(1, config.trust?.concurrency ?? 2);
        const byPackage = { ...(cached.byPackage ?? {}) };
        await pool(changed, concurrency, async (name) => {
          const dir = path.join(runtime.profileDir, 'node_modules', name);
          const version = readJsonSafe(path.join(dir, 'package.json'))?.version ?? '0.0.0';
          const stdout = await runner({
            cliPath,
            mode: 'package',
            profileName: runtime.profileName,
            dir,
            spec: String(version),
            timeoutMs: perPackageTimeout,
          });
          const scanned = normalizePlugins(JSON.parse(stdout));
          if (Object.keys(scanned).length === 0) throw new Error(`${name}: 单包扫描没有返回结果`);
          Object.assign(byPackage, scanned);
        });
        for (const name of removed) delete byPackage[name];
        const doc = scanDoc({ byPackage, fingerprints, report: null, savedAt: new Date().toISOString() });
        doc.generatedAt = cached.generatedAt ?? null;
        doc.schemaVersion = cached.schemaVersion ?? null;
        await io(runtime).writeJson(runtime.paths.trustCache, doc);
        return {
          facts: { ...doc, fromCache: false, cachedHit: 'incremental', incremental: { changed, reused: names.length - changed.length } },
          warnings,
          cachedHit: 'incremental',
        };
      } catch (error) {
        warnings.push(`单包增量扫描失败（${failMessage(error)}），回退全量扫描`);
      }
    }

    // 全量路径：首次、refresh、或增量失败后的回退。
    onProgress?.(`trust-check 扫描中（${bypass ? 'refresh' : '首次或版本升级'}，约 90–280 秒）`);
    try {
      const stdout = await runner({
        cliPath,
        mode: 'profile',
        profileName: runtime.profileName,
        timeoutMs: config.trust?.timeoutMs ?? 600000,
      });
      const report = JSON.parse(stdout);
      const byPackage = normalizePlugins(report);
      const doc = scanDoc({ byPackage, fingerprints, report, savedAt: new Date().toISOString() });
      await io(runtime).writeJson(runtime.paths.trustCache, doc);
      return { facts: { ...doc, fromCache: false, cachedHit: 'full' }, warnings };
    } catch (error) {
      const message = failMessage(error);
      warnings.push(`trust-check 执行失败：${message}${timeoutHint(message)}`);
      if (cached !== null) return { facts: { ...cached, fromCache: true, stale: true }, warnings };
      return { facts: { byPackage: {}, failed: true }, warnings };
    }
  },
};
