/**
 * 建议码的契约测试：6 个码、旧码迁移、IDLE/WATCH 的优先级、健康态分组。
 * 0.5.5 起判据改用透镜分与健康态，不再看 grade/score。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { verdictsFor, verdictDetailsFor, groupVerdicts, canonicalCode, canonicalCodes, VERDICT_META } from '../bundle/lib/domain/verdict.js';

const defaults = JSON.parse(fs.readFileSync(new URL('../bundle/defaults.json', import.meta.url), 'utf8'));
const OLD = new Date(Date.now() - 400 * 86400000).toISOString();

const base = {
  lensScore: 72,
  installedAt: OLD,
  calls: 100,
  tokens: 100,
  dims: { security: { band: 'green', score: 90, redLines: [], override: null } },
};

test('建议码只有 6 个，严重度有序', () => {
  assert.deepEqual(Object.keys(VERDICT_META).sort(), [
    'DECIDED',
    'DISABLE_CANDIDATE',
    'IDLE_EXPENSIVE',
    'P0_SECURITY',
    'UPDATE_ISSUE',
    'WATCH',
  ]);
  assert.ok(VERDICT_META.P0_SECURITY.severity < VERDICT_META.WATCH.severity);
});

test('旧码一次性映射到新码', () => {
  assert.equal(canonicalCode('REPLACE_CANDIDATE'), 'DISABLE_CANDIDATE');
  assert.equal(canonicalCode('UPDATE_AVAILABLE'), 'UPDATE_ISSUE');
  assert.equal(canonicalCode('DISABLE_DECIDED'), 'DECIDED');
  assert.equal(canonicalCode('NEW_GRACE'), null);
  assert.deepEqual(canonicalCodes(['UPDATE_FAILED', 'WATCH', 'NEW_GRACE']), ['UPDATE_ISSUE', 'WATCH']);
});

test('IDLE_EXPENSIVE：工具面贵但几乎不用，不受透镜分限制', () => {
  const idle = { ...base, calls: 3, tokens: 4000 };
  assert.deepEqual(verdictsFor(idle, { config: defaults, ops: {} }), ['IDLE_EXPENSIVE']);
  // 超过 idleMaxCalls 就不是「不用」，不再报
  assert.equal(verdictsFor({ ...idle, calls: 4 }, { config: defaults, ops: {} }).includes('IDLE_EXPENSIVE'), false);
  // 便宜的小插件不报（哪怕只调了 1 次）
  assert.equal(verdictsFor({ ...idle, tokens: 800, calls: 1 }, { config: defaults, ops: {} }).includes('IDLE_EXPENSIVE'), false);
});

test('IDLE_EXPENSIVE 优先于 WATCH（低透镜高耗低频不再挂观察）', () => {
  const idleC = { ...base, lensScore: 55, calls: 3, tokens: 4000 };
  assert.deepEqual(verdictsFor(idleC, { config: defaults, ops: {} }), ['IDLE_EXPENSIVE']);
  // 人工拍板后只剩 DECIDED，不再重复挂 IDLE / WATCH
  const decided = {
    ...defaults,
    decisions: { disableCandidates: [{ name: 'idle-c', reason: '装上没用过', at: '2026-11-20' }] },
  };
  assert.deepEqual(verdictsFor({ ...idleC, name: 'idle-c' }, { config: decided, ops: {} }), ['DECIDED']);
});

test('透镜低于 65 且没有更严重的码才是 WATCH', () => {
  const plain = { ...base, lensScore: 55, calls: 200, tokens: 900 };
  assert.deepEqual(verdictsFor(plain, { config: defaults, ops: {} }), ['WATCH']);
  assert.deepEqual(verdictsFor({ ...plain, lensScore: 80 }, { config: defaults, ops: {} }), []);
});

test('能力型红线不压 P0', () => {
  const plugin = {
    ...base,
    lensScore: 90,
    calls: 900,
    dims: { security: { band: 'red', score: null, redLines: ['reads credentials AND has network access'], override: null, capabilityOnly: true } },
  };
  assert.deepEqual(verdictsFor(plugin, { config: defaults, ops: {} }), []);
});

test('已拍板的插件不再出现在更新/观察组，但安全红线仍可见', () => {
  const groups = groupVerdicts([
    { name: 'retired', lensScore: 40, verdicts: ['UPDATE_ISSUE', 'DECIDED', 'WATCH'] },
    { name: 'risky', lensScore: 30, verdicts: ['P0_SECURITY', 'DECIDED'] },
    { name: 'watched', lensScore: 60, verdicts: ['WATCH'] },
  ]);
  const byCode = new Map(groups.map((group) => [group.code, group.plugins.map((plugin) => plugin.name)]));
  assert.deepEqual(byCode.get('UPDATE_ISSUE'), undefined);
  assert.deepEqual(byCode.get('P0_SECURITY'), ['risky']);
  assert.deepEqual(byCode.get('DECIDED'), ['risky', 'retired']);
  assert.deepEqual(byCode.get('WATCH'), ['watched']);
});

test('blockedReasons：瓶颈型豁免、拍板与宽限期都给出原因', () => {
  const idleHigh = { ...base, name: 'idle', lensScore: 40, calls: 0, tokens: 4000 };
  const bottleneck = verdictDetailsFor({ ...idleHigh, srm: 'bottleneck' }, { config: defaults, ops: {} });
  assert.ok(bottleneck.blockedReasons.some((entry) => entry.code === 'IDLE_EXPENSIVE' && /瓶颈型/.test(entry.reason)));
  const young = verdictDetailsFor({ ...idleHigh, installedAt: new Date().toISOString() }, { config: defaults, ops: {} });
  assert.ok(young.blockedReasons.some((entry) => entry.code === 'DISABLE_CANDIDATE' && /宽限期/.test(entry.reason)));
  const decided = { ...defaults, decisions: { disableCandidates: [{ name: 'idle', reason: 'x', at: '2026-11-20' }] } };
  const done = verdictDetailsFor(idleHigh, { config: decided, ops: {} });
  assert.deepEqual(done.codes, ['DECIDED']);
  assert.ok(done.blockedReasons.some((entry) => entry.code === 'WATCH' && /已拍板/.test(entry.reason)));
});
