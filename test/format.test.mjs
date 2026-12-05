/**
 * 展示层纪律：主表只给整数分、准入门禁置顶、拍板项给可复制命令、月报自报预算。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { scanText, statusText, verdictText } from '../bundle/lib/domain/format.js';
import { reportMarkdown } from '../bundle/lib/domain/report.js';

const dims = (overrides = {}) => ({
  security: { value: 43, band: 'red', score: 43, redLines: ['reads credentials'], override: null, capabilityOnly: false },
  benefit: { value: 40, calls: 23, toolCount: 26, absScore: 60, perToolScore: 20, activeScore: 60, activeDays: 3, activeRatio: 0.1 },
  cost: { value: 64 },
  reliability: { value: 78, errorRate: 0.217, calls: 23, failures: 0 },
  maintenance: { value: 100, behind: 0 },
  ...overrides,
});

function row(overrides = {}) {
  return {
    name: 'dsh-example',
    version: '1.2.3',
    lensScore: 56.47,
    health: 'watch',
    enabled: true,
    disabledRows: [],
    verdicts: ['WATCH'],
    tokens: 4300,
    calls: 23,
    toolCount: 26,
    staticTokens: 0,
    installedAt: '2026-10-01T00:00:00.000Z',
    installedAtSource: 'operations.jsonl',
    publishedAt: '2026-11-20T00:00:00.000Z',
    capability: { level: 'high', label: '高（可联网 + 可读写/执行）', reasons: ['network', 'fs'] },
    dims: dims(),
    ...overrides,
  };
}

function state(overrides = {}) {
  const plugins = overrides.plugins ?? [row()];
  return {
    profile: { name: 'desktop' },
    generatedAt: '2026-11-22T00:00:00.000Z',
    windowDays: 30,
    plugins,
    self: null,
    warnings: [],
    sources: { inventory: { ok: true, ms: 11 } },
    todo: [],
    staleWatchlist: [],
    degradation: null,
    refused: null,
    admission: { overBudget: false, budget: 24000, latestTokens: 19559, blockReasons: [], swaps: [] },
    selfBudget: { toolTokens: 378, clientBytes: 15346 },
    totals: {
      plugins: plugins.length,
      enabled: plugins.length,
      tools: 84,
      latestTokens: 19559,
      headerTokens: 30676,
      toolTokens: 18700,
      calls: 3050,
      staticTokens: 591,
      userSkillTokens: 894,
      byHealth: { blocked: 0, action: 1, watch: 1, healthy: 0 },
      unattributed: { tools: 2, tokens: 120, prefix: 'claudian_' },
    },
    ...overrides,
  };
}

test('主表只给整数透镜分：一位小数只出现在 explain', () => {
  const text = scanText(state(), 20);
  assert.ok(text.includes(' 56 '), text);
  assert.equal(/ 56\.5 /.test(text), false, '主表不能出现 56.5');
});

test('status 自报预算与拒绝出分告警', () => {
  const text = statusText(state());
  assert.ok(text.includes('自身预算'), text);
  const refused = statusText(state({ refused: { reason: 'log-format', detail: 'unrecognized-format' } }));
  assert.ok(refused.includes('本期不出总分'), refused);
});

test('准入门禁置顶：P0 未核实 + 超预算两分支', () => {
  const blocked = state({
    admission: { overBudget: true, budget: 24000, latestTokens: 30676, blockReasons: ['p0-unverified', 'over-budget'], swaps: [] },
  });
  const text = verdictText(blocked);
  assert.ok(text.startsWith('准入门禁：'), text);
  assert.ok(text.includes('未核实的 P0'), text);
  assert.ok(text.includes('一进一出'), text);

  const withSwap = state({
    admission: { overBudget: true, budget: 24000, latestTokens: 30676, blockReasons: ['over-budget'], swaps: ['dsh-univer-office'] },
  });
  assert.ok(verdictText(withSwap).includes('替换 dsh-univer-office'), verdictText(withSwap));
});

test('拍板项给可复制命令，且声明插件不执行', () => {
  const decided = state({
    plugins: [row({ verdicts: ['DECIDED'], name: 'dsh-univer-office', rows: [{ id: 'univer', disabled: false }] })],
  });
  const text = verdictText(decided);
  assert.ok(text.includes('plugin_manager set_plugin enabled=false target=include:univer'), text);
  assert.ok(!text.includes('target=include:dsh-univer-office'), '停用目标必须是 patch 行 id，不是包名');
  assert.ok(text.includes('plugin_manager remove_bundle target=dsh-univer-office'), text);
  assert.ok(text.includes('插件不会自己执行'), text);
});

test('月报：自身预算行 + 分数不含小数', () => {
  const md = reportMarkdown(state());
  assert.ok(md.includes('自身预算'), md);
  // 0.5.5 起总表列：健康 / 形态 / 透镜 / 插件，断言只认关键片段
  assert.match(md, /\| 观察 \| [a-z]+ \| 56 \| dsh-example \|/, md);
  assert.equal(/\| 56\.5 \|/.test(md), false);
});
