import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import market from '../bundle/lib/ingest/collectors/market.js';
import trust from '../bundle/lib/ingest/collectors/trust.js';
import { writeJson } from '../bundle/lib/persist/store.js';
import * as store from '../bundle/lib/persist/store.js';

function tempRuntime() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-cache-'));
  const home = path.join(root, '.dsh');
  const profileDir = path.join(home, 'profiles', 'test');
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(path.join(profileDir, 'package.json'), JSON.stringify({ dependencies: {} }));
  return {
    profileName: 'test',
    io: store,
    profileDir,
    paths: {
      storage: path.join(home, 'storages', 'plugin-vitals'),
      marketCache: path.join(home, 'storages', 'plugin-vitals', 'market-cache.json'),
      trustCache: path.join(home, 'storages', 'plugin-vitals', 'trust-cache.json'),
    },
  };
}

const config = {
  caches: { marketMaxAgeMs: 86400000, trustMaxAgeMs: 2592000000 },
  market: { registry: 'https://registry.npmjs.org/', downloads: 'https://api.npmjs.org/downloads/point/last-week/' },
  trust: { cliRelativePath: 'node_modules/dsh-trust-check/bin/trust-check.mjs', timeoutMs: 1000 },
  selfPlugin: 'dsh-plugin-vitals',
};

test('market: 新鲜缓存即使 force 也复用（force 不等于重抓网络）', async () => {
  const runtime = tempRuntime();
  fs.mkdirSync(runtime.paths.storage, { recursive: true });
  await writeJson(runtime.paths.marketCache, {
    savedAt: new Date().toISOString(),
    byPackage: { 'dsh-ops': { latest: '9.9.9', publishedAt: null, versions: 1, downloadsWeekly: 1 } },
  });
  const res = await market.collect({ runtime, config, force: true, bag: { inventory: { plugins: [] } } });
  assert.equal(res.facts.fromCache, true);
  assert.equal(res.facts.byPackage['dsh-ops'].latest, '9.9.9');
});

test('market: refresh 绕过缓存（即使缓存新鲜）', async () => {
  const runtime = tempRuntime();
  fs.mkdirSync(runtime.paths.storage, { recursive: true });
  await writeJson(runtime.paths.marketCache, { savedAt: new Date().toISOString(), byPackage: {} });
  runtime.refreshMarket = true;
  const res = await market.collect({ runtime, config, force: false, bag: { inventory: { plugins: [] } } });
  // 没有可查询的包名：说明确实走了抓取路径，而不是直接返回缓存
  assert.notEqual(res.facts.fromCache, true);
  assert.ok(res.warnings.some((w) => w.includes('没有可查询的包名')));
});

test('trust: 单包指纹全部命中时即使 force 也复用（0 次 CLI）', async () => {
  const runtime = tempRuntime();
  fs.mkdirSync(runtime.paths.storage, { recursive: true });
  const { contentFingerprint } = await import('../bundle/lib/ingest/collectors/trust.js');
  const fingerprint = contentFingerprint(runtime.profileDir, config);
  // 缓存结构版本必须与实现一致（0.4.1 起为 4：按包指纹）
  await writeJson(runtime.paths.trustCache, {
    version: 4,
    savedAt: new Date().toISOString(),
    fingerprint,
    byPackage: { 'dsh-ops': { score: 88, band: 'yellow', redLines: [] } },
    packages: {},
  });
  let calls = 0;
  runtime.trustRunner = async () => {
    calls += 1;
    return { code: 0, stdout: '{}' };
  };
  const res = await trust.collect({ runtime, config, force: true, onProgress: () => {} });
  assert.equal(res.cachedHit, 'fingerprint');
  assert.equal(res.facts.byPackage['dsh-ops'].score, 88);
  assert.equal(calls, 0, '指纹没变就不该起 CLI');
});

test('trust: 只有变动包走单包增量扫描（--dir + 精确 --spec）', async () => {
  const runtime = tempRuntime();
  fs.mkdirSync(runtime.paths.storage, { recursive: true });
  // profile 里放两个包，缓存只认识其中一个的旧指纹
  fs.mkdirSync(path.join(runtime.profileDir, 'node_modules', 'dsh-trust-check', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(runtime.profileDir, 'node_modules', 'dsh-trust-check', 'bin', 'trust-check.mjs'), '// stub\n');
  const names = ['alpha-plugin', 'beta-plugin'];
  fs.writeFileSync(
    path.join(runtime.profileDir, 'package.json'),
    JSON.stringify({ dependencies: Object.fromEntries(names.map((name) => [name, '1.0.0'])) }),
  );
  const { packageFingerprint } = await import('../bundle/lib/ingest/collectors/trust.js');
  for (const name of names) {
    const dir = path.join(runtime.profileDir, 'node_modules', name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
  }
  const betaFingerprint = packageFingerprint(runtime.profileDir, 'beta-plugin');
  await writeJson(runtime.paths.trustCache, {
    version: 4,
    savedAt: new Date().toISOString(),
    fingerprint: 'stale',
    byPackage: { 'beta-plugin': { score: 50, band: 'red', redLines: [], capabilities: [] } },
    packages: { 'beta-plugin': { fingerprint: betaFingerprint } },
  });
  const seen = [];
  runtime.trustRunner = async (options) => {
    seen.push(options);
    return JSON.stringify({
      plugins: [{ name: options.dir.includes('alpha') ? 'alpha-plugin' : 'beta-plugin', version: '1.0.0', score: 70, band: 'yellow', redLines: [], capabilities: [] }],
    });
  };
  const res = await trust.collect({ runtime, config, force: true, onProgress: () => {} });
  assert.equal(seen.length, 1, '只该扫变动的那一个包');
  assert.equal(seen[0].mode, 'package');
  assert.ok(seen[0].dir.endsWith('alpha-plugin'), '只扫变动包');
  assert.equal(seen[0].spec, '1.0.0', '增量扫描必须带精确版本，否则会多扣「moving target」');
  assert.equal(res.cachedHit, 'incremental');
  assert.deepEqual(res.facts.incremental.changed, ['alpha-plugin']);
  assert.equal(res.facts.byPackage['beta-plugin'].score, 50, '未变动的包沿用旧结果');
});
