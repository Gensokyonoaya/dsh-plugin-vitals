/**
 * 改名迁移：旧目录 storages/plugin-butler/ 的账本要跟到新目录，
 * 用户 config.json 里写过的旧包名也要继续生效——否则升级一次，人工判定就白填了。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { migrateLegacyStorage } from '../bundle/lib/persist/paths.js';
import { loadConfig } from '../bundle/lib/persist/overrides.js';

function tempHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vitals-migrate-'));
  const legacy = path.join(home, 'storages', 'plugin-butler');
  fs.mkdirSync(legacy, { recursive: true });
  fs.writeFileSync(path.join(legacy, 'config.json'), JSON.stringify({ security: { overrides: { 'dsh-plugin-butler': 88 } } }));
  fs.writeFileSync(path.join(legacy, 'history.json'), JSON.stringify({ version: 4, entries: [] }));
  fs.writeFileSync(path.join(legacy, 'trust-cache.json'), JSON.stringify({ version: 4 }));
  return { home, storage: path.join(home, 'storages', 'plugin-vitals') };
}

test('旧目录的三个账本复制到新目录，且不删旧目录', () => {
  const { home, storage } = tempHome();
  const copied = migrateLegacyStorage(home, storage);
  assert.deepEqual(copied.sort(), ['config.json', 'history.json', 'trust-cache.json']);
  assert.ok(fs.existsSync(path.join(storage, 'history.json')));
  assert.ok(fs.existsSync(path.join(home, 'storages', 'plugin-butler', 'history.json')));
});

test('新目录已有同名文件时不覆盖', () => {
  const { home, storage } = tempHome();
  fs.mkdirSync(storage, { recursive: true });
  fs.writeFileSync(path.join(storage, 'history.json'), '{"version":4,"entries":[{"kind":"daily"}]}');
  const copied = migrateLegacyStorage(home, storage);
  assert.ok(!copied.includes('history.json'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(storage, 'history.json'), 'utf8')).entries.length, 1);
});

test('用户配置里的旧包名映射到新包名', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vitals-cfg-'));
  const configPath = path.join(home, 'config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      security: { overrides: { 'dsh-plugin-butler': { score: 88, note: '旧名' } } },
      decisions: { disableCandidates: ['dsh-plugin-butler'] },
      essential: ['dsh-plugin-butler'],
    }),
  );
  const { config } = await loadConfig({ config: configPath });
  assert.equal(config.security.overrides['dsh-plugin-vitals'].score, 88);
  assert.deepEqual(config.decisions.disableCandidates, ['dsh-plugin-vitals']);
  assert.deepEqual(config.essential, ['dsh-plugin-vitals']);
});
