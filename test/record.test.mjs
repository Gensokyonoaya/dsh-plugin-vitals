// 0.5.5 record：唯一写入口。只测「写对了」和「该拒绝的拒绝」，不做备份/diff 之类的保障。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRuntime } from '../bundle/lib/app/runtime.js';
import { recordText } from '../bundle/lib/contract/record.js';

function makeRuntime() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vitals-record-'));
  fs.mkdirSync(path.join(home, 'storages', 'plugin-vitals'), { recursive: true });
  fs.writeFileSync(path.join(home, 'storages', 'plugin-vitals', 'config.json'), '{}\n');
  return createRuntime(null, { home, profile: 'test' });
}

const state = {
  plugins: [{ name: 'dsh-ops', enabled: true }],
  self: { name: 'dsh-plugin-vitals' },
};

test('decision disable 写进 decisions.disableCandidates，再 keep 能撤回', async () => {
  const runtime = makeRuntime();
  const first = await recordText(runtime, state, { kind: 'decision', plugin: 'dsh-ops', value: 'disable' });
  assert.match(first, /已记录/);
  let cfg = JSON.parse(fs.readFileSync(runtime.paths.config, 'utf8'));
  assert.deepEqual(cfg.decisions.disableCandidates, ['dsh-ops']);

  await recordText(runtime, state, { kind: 'decision', plugin: 'dsh-ops', value: 'keep' });
  cfg = JSON.parse(fs.readFileSync(runtime.paths.config, 'utf8'));
  assert.deepEqual(cfg.decisions.disableCandidates, []);
});

test('security_override 必须带 note，且分数要 0–100', async () => {
  const runtime = makeRuntime();
  assert.match(await recordText(runtime, state, { kind: 'security_override', plugin: 'dsh-ops', value: '80' }), /note/);
  assert.match(await recordText(runtime, state, { kind: 'security_override', plugin: 'dsh-ops', value: '180', note: 'x' }), /0–100/);
  await recordText(runtime, state, { kind: 'security_override', plugin: 'dsh-ops', value: '80', note: '误报' });
  const cfg = JSON.parse(fs.readFileSync(runtime.paths.config, 'utf8'));
  assert.deepEqual(cfg.security.overrides['dsh-ops'], { score: 80, note: '误报' });
});

test('classify 只接受 form:/srm: 两种值，其它值与陌生插件都拒绝', async () => {
  const runtime = makeRuntime();
  assert.match(await recordText(runtime, state, { kind: 'classify', plugin: 'dsh-ops', value: 'bogus' }), /form:|srm:/);
  assert.match(await recordText(runtime, state, { kind: 'classify', plugin: 'nope', value: 'srm:routine' }), /没找到插件/);
  await recordText(runtime, state, { kind: 'classify', plugin: 'dsh-ops', value: 'srm:bottleneck' });
  const cfg = JSON.parse(fs.readFileSync(runtime.paths.config, 'utf8'));
  assert.equal(cfg.tiers.byPlugin['dsh-ops'].srm, 'bottleneck');
});

test('扫描进行中拒绝写入', async () => {
  const runtime = makeRuntime();
  runtime.inflight = Promise.resolve();
  assert.match(await recordText(runtime, state, { kind: 'decision', plugin: 'dsh-ops', value: 'disable' }), /扫描进行中/);
});
