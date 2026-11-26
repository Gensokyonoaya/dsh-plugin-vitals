import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { verdictsFor } from '../bundle/lib/domain/verdict.js';

const defaults = JSON.parse(fs.readFileSync(new URL('../bundle/defaults.json', import.meta.url), 'utf8'));

// 30 天前装机：跨过所有宽限期
const installedAt = new Date(Date.now() - 40 * 86400000).toISOString();
const base = {
  name: 'dsh-univer-office',
  grade: 'B',
  calls: 100,
  tokens: 100,
  installedAt,
  dims: { security: { band: 'green', score: 90, redLines: [], override: null } },
};

test('WATCH 覆盖 D 级：撤销停用决策后不能落 healthy（0.5.2）', () => {
  const row = { ...base, grade: 'D', calls: 12, tokens: 300 };
  assert.deepEqual(verdictsFor(row, { config: defaults, ops: {} }), ['WATCH']);
});

test('DISABLE_CANDIDATE 优先于 WATCH：D 级 0 调用不再重复挂观察', () => {
  const row = { ...base, grade: 'D', calls: 0, tokens: 80 };
  assert.deepEqual(verdictsFor(row, { config: defaults, ops: {} }), ['DISABLE_CANDIDATE']);
});

test('IDLE_EXPENSIVE 压住 WATCH：同一行只出一个码', () => {
  const row = { ...base, grade: 'D', calls: 0, tokens: 3457 };
  assert.deepEqual(verdictsFor(row, { config: defaults, ops: {} }), ['IDLE_EXPENSIVE', 'DISABLE_CANDIDATE']);
});

test('bottleneck 人工标注：豁免闲置与停用候选，但不豁免安全红线', () => {
  const row = {
    ...base,
    grade: 'D',
    calls: 0,
    tokens: 4000,
    srm: 'bottleneck',
    dims: { security: { band: 'red', score: null, redLines: ['reads credentials AND has network access'], override: null, capabilityOnly: false } },
  };
  assert.deepEqual(verdictsFor(row, { config: defaults, ops: {} }), ['P0_SECURITY']);
});
