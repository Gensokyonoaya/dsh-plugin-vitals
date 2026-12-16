/**
 * 空 profile 端到端：没有任何插件、没有会话日志、没有 trust CLI 时也要能出报告。
 * 这是「新装机器第一次打开面板」的真实场景，不能靠本机缓存蒙混过关。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRuntime, ensureState } from '../bundle/lib/app/runtime.js';
import { reportMarkdown } from '../bundle/lib/domain/report.js';
import { statusText } from '../bundle/lib/domain/format.js';

function emptyHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vitals-empty-'));
  // 只建一个空 profile 目录：package.json 里没有依赖，也没有 patch 行
  const profileDir = path.join(home, 'profiles', 'blank');
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(path.join(profileDir, 'package.json'), JSON.stringify({ name: 'blank', dependencies: {} }));
  fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'), '- insert: []\n');
  return { home, profileDir };
}

function quiet(runtime) {
  runtime.logger = { info() {}, warn() {}, error() {}, debug() {} };
  return runtime;
}

test('空 profile：不抛错、不编造插件、报告可渲染', async () => {
  const { home, profileDir } = emptyHome();
  const rt = quiet(createRuntime(null, { home, profile: 'blank' }));
  const state = await ensureState(rt, {});
  assert.equal(rt.profileDir, profileDir);
  assert.ok(Array.isArray(state.plugins));
  assert.equal(state.plugins.length, 0);
  assert.equal(state.totals.plugins, 0);
  // 空账本也要能出文案（不能因为 0 个插件就抛 undefined）
  assert.match(statusText(state), /插件 0 个/);
  const md = reportMarkdown(state, { generatedAt: new Date().toISOString() });
  assert.match(md, /插件运营月报/);
  assert.match(md, /工具面开销/);
});

test('空 profile：state.json 落在自己的 storages 目录，且可重复读取', async () => {
  const { home } = emptyHome();
  const rt = quiet(createRuntime(null, { home, profile: 'blank' }));
  await ensureState(rt, {});
  assert.ok(fs.existsSync(rt.paths.state));
  const again = await ensureState(rt, {});
  assert.equal(again.totals.plugins, 0);
});
