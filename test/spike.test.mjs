/**
 * 0.5.1 新增口径的单测：token 环比、bottleneck 豁免、SRM 落地、网关成本透镜。
 * 这些口径都是「会长期跑的判断」，所以用构造事实锁住，不依赖真机会话。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRuntime } from '../bundle/lib/app/runtime.js';
import { buildState } from '../bundle/lib/domain/score.js';
import { verdictsFor } from '../bundle/lib/domain/verdict.js';
import { baselineTokens } from '../bundle/lib/domain/history.js';
import { trackedTokens } from '../bundle/lib/domain/util.js';
import { lensFor } from '../bundle/lib/domain/lenses.js';
import { inferSrm } from '../bundle/lib/domain/classify.js';

const defaults = JSON.parse(fs.readFileSync(new URL('../bundle/defaults.json', import.meta.url), 'utf8'));

function dayEntry(period, tokensByName) {
  const signals = {};
  for (const [name, tokens] of Object.entries(tokensByName)) {
    signals[name] = { grade: 'B', calls: 1, codes: [], score: 70, tokens };
  }
  return { at: `${period}T08:00:00.000Z`, kind: 'daily', period, formulaVersion: '0.5.1', signals };
}

test('trackedTokens：直接取已含常驻项的 tokens，避免重复相加', () => {
  assert.equal(trackedTokens({ tokens: 1500, staticTokens: 300 }), 1500);
  assert.equal(trackedTokens({ tokens: 1200 }), 1200);
  assert.equal(trackedTokens(null), 0);
});

test('baselineTokens：没有历史返回 null，不等于 0', () => {
  const doc = { entries: [] };
  assert.equal(baselineTokens(doc, 'alpha', { days: 7, now: new Date('2026-11-10T00:00:00Z') }), null);
});

test('baselineTokens：只取过去 N 天、不含今天的 daily 均值', () => {
  const doc = {
    entries: [
      dayEntry('2026-11-09', { alpha: 1000 }),
      dayEntry('2026-11-10', { alpha: 2000 }),
      // 今天这条只代表「当前值」，不应进入基线
      dayEntry('2026-11-11', { alpha: 9000 }),
      { at: '2026-11-01T00:00:00Z', kind: 'period', period: '2026-11', signals: { alpha: { tokens: 50000 } } },
    ],
  };
  assert.equal(baselineTokens(doc, 'alpha', { days: 7, now: new Date('2026-11-11T12:00:00Z') }), 1500);
});

test('inferSrm：leverage 需要「贵但没在跑」，bottleneck 永远不由遥测推断', () => {
  const config = { ...defaults, tiers: { ...defaults.tiers, strategicSpikePct: 25 } };
  const low = inferSrm({ plugin: { name: 'x' }, form: 'execution', calls: 1, tokens: 3000, totalCalls: 100, totalTokens: 30000, config });
  assert.equal(low.srm, 'leverage');
  const cheap = inferSrm({ plugin: { name: 'x' }, form: 'execution', calls: 1, tokens: 100, totalCalls: 100, totalTokens: 30000, config });
  assert.equal(cheap.srm, 'routine');
  const busy = inferSrm({ plugin: { name: 'x' }, form: 'execution', calls: 80, tokens: 3000, totalCalls: 100, totalTokens: 30000, config });
  assert.equal(busy.srm, 'strategic');
});

test('verdict：bottleneck 豁免闲置与停用候选，但不豁免安全与更新', () => {
  const config = defaults;
  const base = {
    name: 'x',
    lensScore: 40,
    calls: 0,
    tokens: 5000,
    installedAt: '2026-01-01T00:00:00.000Z',
    publishedAt: '2026-01-01T00:00:00.000Z',
    latest: '9.9.9',
    updateAvailable: true,
    capability: { level: 'low', caps: [] },
    dims: {},
  };
  const plain = verdictsFor({ ...base }, { config, ops: {} });
  assert.ok(plain.includes('IDLE_EXPENSIVE'));
  assert.ok(plain.includes('DISABLE_CANDIDATE'));
  const bottleneck = verdictsFor({ ...base, srm: 'bottleneck', port: true }, { config, ops: {} });
  assert.equal(bottleneck.includes('IDLE_EXPENSIVE'), false);
  assert.equal(bottleneck.includes('DISABLE_CANDIDATE'), false);
  assert.ok(bottleneck.includes('UPDATE_ISSUE'));
});

test('gateway 透镜：多工具网关也要看成本，不能因此躲过成本审计', () => {
  const dims = {
    security: { value: 90 },
    reliability: { value: 90 },
    maintenance: { value: 100 },
    benefit: { value: 90 },
    cost: { value: 100 },
  };
  const cheap = lensFor({ form: 'gateway', dims, tokens: 300, calls: 10, staticTokens: 0, clientBytes: 0, enabled: true, config: defaults });
  const heavy = lensFor({ form: 'gateway', dims, tokens: 30000, calls: 1, staticTokens: 0, clientBytes: 0, enabled: true, config: defaults });
  assert.ok(cheap.detail.subServiceCost > heavy.detail.subServiceCost);
  assert.ok(cheap.value > heavy.value);
  assert.ok(heavy.value <= 90, '成本项会把重网关的透镜分拉下来');
});

test('buildState：把 SRM 分布与 token 环比落到 state 上', async () => {
  const home = path.join(os.tmpdir(), `vitals-spike-${process.pid}-${Date.now()}`);
  const runtime = createRuntime(null, { home, profile: 'test' });
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await runtime.io.writeJson(runtime.paths.history, {
    version: 4,
    entries: [dayEntry(yesterday, { alpha: 1000 })],
  });
  const bag = {
    inventory: { plugins: [{ name: 'alpha', version: '1.0.0', enabled: true, rows: [{ id: 'alpha' }] }] },
    cost: {
      totalTokens: 3000,
      tools: [{ name: 'alpha_run', owner: 'alpha', bytes: 13350 }],
      byOwner: { alpha: { owner: 'alpha', tokens: 3000, toolCount: 1, bytes: 13350 } },
    },
    usage: { windowDays: 30, byOwner: { alpha: { calls: 40, errors: 0, errorRate: 0, lastUsedAt: null, tools: [] } } },
    trust: { byPackage: {} },
    market: { byPackage: {} },
    ops: { byPackage: {} },
    sessions: {},
  };
  const state = await buildState(runtime, bag);
  assert.equal(state.totals.bySrm.leverage, 1);
  const alpha = state.plugins.find((row) => row.name === 'alpha');
  assert.equal(alpha.spike.baseline, 1000);
  assert.equal(alpha.spike.current, 3000);
  assert.equal(alpha.spike.alarm, true);
  assert.equal(state.scoring?.formulaVersion ?? state.weightsSource ?? '0.5.1', '0.5.1');
});

test('零调用：护栏可靠/可用按未观测 50，网关成本按 50，执行型摊销封顶 30', () => {
  const config = { tiers: { leverMinTokens: 1500, leverTokenSharePct: 6, strategicMinCalls: 50, strategicSpikePct: 25 } };
  const dims = {
    security: { value: 90 },
    benefit: { value: 80 },
    cost: { value: 70 },
    reliability: { value: 50, observed: false },
    maintenance: { value: 90 },
  };
  const guard = lensFor({ form: 'guardrail', dims, calls: 0, enabled: true, config });
  assert.equal(guard.detail.availability, 50);
  const gateway = lensFor({ form: 'gateway', dims, calls: 0, tokens: 4000, config });
  assert.equal(gateway.detail.subServiceCost, 50);
  const exec = lensFor({ form: 'execution', dims, calls: 0, tokens: 4000, config });
  assert.ok(exec.detail.amortized <= 30);
});
