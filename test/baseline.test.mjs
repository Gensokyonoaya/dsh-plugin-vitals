/**
 * Holdout 基准：锁住 4 个锚点插件的**相对排序**，任何评分改动只要打乱顺序，CI 直接失败。
 *
 * 这不是「测试某个具体分数」，而是「测试算法契约」：
 * - 高分锚点 = 高频、贵、但一直在用（dsh-ops）；
 * - 中分锚点 = 便宜但几乎不用（dsh-config-manager）、贵且错误率高（dsh-mcp-connector）；
 * - 低分锚点 = 有工具面但零调用且已拍板停用（dsh-univer-office）。
 *
 * 改动评分公式时，如果这里的顺序变了，必须显式升 defaults.scoring.formulaVersion，
 * 并在 CHANGELOG 里说明「为什么应该变」，不允许悄悄漂移。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRuntime } from '../bundle/lib/app/runtime.js';
import { configStamp } from '../bundle/lib/persist/overrides.js';
import { buildState } from '../bundle/lib/domain/score.js';

const defaults = JSON.parse(fs.readFileSync(new URL('../bundle/defaults.json', import.meta.url), 'utf8'));

function runtimeWithConfig(patch) {
  const runtime = createRuntime(null, { home: 'C:/tmp/butler-baseline-home', profile: 'baseline' });
  runtime.config = {
    ...defaults,
    ...patch,
    security: { ...defaults.security, ...(patch.security ?? {}) },
    decisions: { ...defaults.decisions, ...(patch.decisions ?? {}) },
  };
  runtime.configStamp = configStamp(runtime.paths);
  return runtime;
}

function anchorBag() {
  const now = new Date().toISOString();
  const plugin = (name, version) => ({ name, version, installed: true, enabled: true, rows: [], disabledRows: [], dir: null });
  return {
    inventory: {
      plugins: [
        plugin('dsh-plugin-vitals', '0.4.1'),
        plugin('dsh-ops', '0.5.5'),
        plugin('dsh-config-manager', '0.12.0'),
        plugin('dsh-univer-office', '0.5.1'),
        plugin('dsh-mcp-connector', '0.2.119'),
      ],
    },
    cost: {
      byOwner: {
        'dsh-ops': { tokens: 5200, toolCount: 18, staticTokens: 0 },
        'dsh-config-manager': { tokens: 1600, toolCount: 9, staticTokens: 0 },
        'dsh-univer-office': { tokens: 2600, toolCount: 14, staticTokens: 0 },
        'dsh-mcp-connector': { tokens: 4300, toolCount: 26, staticTokens: 0 },
      },
      totalTokens: 13700,
      headerTokens: 13700,
      headerTokensRaw: 13700,
      latestTokens: 13700,
      latestTools: 67,
      declared: {},
    },
    usage: {
      windowDays: 30,
      byOwner: {
        'dsh-ops': { calls: 2787, errorRate: 0, activeDays: 20 },
        'dsh-config-manager': { calls: 2, errorRate: 0, activeDays: 2 },
        'dsh-univer-office': { calls: 0, errorRate: 0, activeDays: 0 },
        'dsh-mcp-connector': { calls: 23, errorRate: 0.217, activeDays: 4 },
      },
    },
    trust: {
      byPackage: {
        'dsh-ops': { name: 'dsh-ops', band: 'red', score: 3, redLines: ['uses literal IP 2.56.0.2 for network access'] },
        'dsh-config-manager': {
          name: 'dsh-config-manager',
          band: 'red',
          score: 5,
          redLines: ['reads credentials/secrets AND has network access'],
        },
        'dsh-univer-office': { name: 'dsh-univer-office', band: 'red', score: 18, redLines: [] },
        'dsh-mcp-connector': {
          name: 'dsh-mcp-connector',
          band: 'red',
          score: 43,
          redLines: ['reads credentials/secrets AND has network access'],
        },
      },
    },
    market: {
      byPackage: {
        'dsh-ops': { latest: '0.5.5', publishedAt: now },
        'dsh-config-manager': { latest: '0.12.0', publishedAt: now },
        'dsh-univer-office': { latest: '0.5.1', publishedAt: now },
        'dsh-mcp-connector': { latest: '0.2.119', publishedAt: now },
      },
    },
    ops: { byPackage: {} },
    warnings: [],
    collectors: [],
  };
}

test('Holdout 基准：四个锚点的相对排序与健康态冻结', async () => {
  const runtime = runtimeWithConfig({
    security: {
      overrides: {
        'dsh-ops': { score: 88, note: 'capability red line, verified' },
        'dsh-config-manager': { score: 65, note: 'verified' },
      },
    },
    decisions: { disableCandidates: ['dsh-univer-office'] },
  });
  const state = await buildState(runtime, anchorBag());
  const ordered = [...state.plugins].sort((a, b) => (b.lensScore ?? 0) - (a.lensScore ?? 0));
  const order = ordered.map((row) => row.name);

  assert.deepEqual(
    order,
    ['dsh-ops', 'dsh-mcp-connector', 'dsh-config-manager', 'dsh-univer-office'],
    '锚点相对排序变了：透镜公式的改动需要显式升 formulaVersion',
  );
  assert.ok(ordered[0].lensScore >= 70, 'dsh-ops 高频在用，透镜分应偏高');
  assert.equal(ordered[0].health, 'healthy');
  assert.equal(ordered[1].health, 'blocked', 'dsh-mcp-connector 有未核实红线，健康态应为阻断');
  assert.ok(['watch', 'action', 'blocked', 'unknown'].includes(ordered[2].health));
  assert.ok(['watch', 'action', 'blocked', 'unknown'].includes(ordered[3].health));
  assert.ok(['watch', 'action'].includes(ordered[3].health), '拍板项至少不是 healthy');

  // 拍板项只出 DECIDED，不再被 IDLE_EXPENSIVE 重复催办。
  assert.deepEqual(ordered[3].verdicts, ['DECIDED']);
});
