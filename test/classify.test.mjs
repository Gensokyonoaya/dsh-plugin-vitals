import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyPlugin, inferForm, subServicesOf } from '../bundle/lib/domain/classify.js';
import { lensFor, rankWithinForm, amortizedCostScore, clientCostScore, staticCostScore } from '../bundle/lib/domain/lenses.js';
import { healthOf, groupForms } from '../bundle/lib/domain/health.js';

const config = { tiers: { byPlugin: {}, strategicSpikePct: 25 }, lenses: { minPeers: 5 }, essential: [] };
const base = { form: 'execution', lensScore: 50, calls: 0, enabled: true, verdicts: [], name: 'x' };

test('能力声明含 policy 的护栏优先于 ui；只有名字像护栏的带面板插件按 ui', () => {
  const plugin = { name: 'cc-safety-net', description: 'sandbox policy', dsh: { client: true }, capabilities: ['policy'] };
  const result = classifyPlugin({ plugin, tools: [], clientBytes: 4000, config });
  assert.equal(result.form, 'guardrail');
  assert.equal(result.formSource, 'inferred');
  const soft = classifyPlugin({ plugin: { name: 'cc-safety-net', description: 'sandbox policy', dsh: { client: true } }, tools: [], clientBytes: 4000, config });
  assert.equal(soft.form, 'ui');
});

test('ui 只认不注册工具、靠客户端交付的插件', () => {
  const ui = classifyPlugin({ plugin: { name: 'dsh-better-sidebar' }, tools: [], clientBytes: 20000, config });
  assert.equal(ui.form, 'ui');
  const withTools = classifyPlugin({ plugin: { name: 'dshmarket' }, tools: [{ name: 'plugin_search' }], clientBytes: 20000, config });
  assert.notEqual(withTools.form, 'ui');
});

test('knowledge：记忆类插件即使注册了工具也按知识型评', () => {
  const mnemon = classifyPlugin({ plugin: { name: 'dsh-mnemon', description: 'memory recall' }, tools: [{ name: 'mnemon_recall' }], config });
  assert.equal(mnemon.form, 'knowledge');
  const skillOnly = classifyPlugin({ plugin: { name: '@tt-a1i/archify-dsh' }, tools: [], staticTokens: 400, config });
  assert.equal(skillOnly.form, 'knowledge');
});

test('gateway：只认硬证据，单下划线前缀不算网关', () => {
  const subs = subServicesOf([{ name: 'univer_sheet_read' }, { name: 'office_docx_read' }, { name: 'plain' }]);
  assert.deepEqual(subs, ['office', 'univer']);
  // 单下划线只是业务前缀：有工具、名字里也没有 mcp/gateway，应当落到 execution。
  const notGateway = classifyPlugin({ plugin: { name: 'dsh-univer-office' }, tools: [{ name: 'univer_a' }, { name: 'office_b' }], config });
  assert.equal(notGateway.form, 'execution');
  assert.equal(notGateway.subServices.length, 2);
  // 硬证据一：mcp__ 工具命名空间。
  const mcp = classifyPlugin({ plugin: { name: 'dsh-mcp-connector' }, tools: [{ name: 'mcp__github__issue' }], config });
  assert.equal(mcp.form, 'gateway');
  // 硬证据二：≥2 个显式命名空间（__ 或 :）。
  const ns = classifyPlugin({ plugin: { name: 'dsh-gatewayish' }, tools: [{ name: 'alpha__run' }, { name: 'beta:call' }], config });
  assert.equal(ns.form, 'gateway');
  // 展示用的子服务清单按单下划线前缀分组（`beta:call` 没有下划线，不进清单）。
  assert.deepEqual(ns.subServices, ['alpha']);
});

test('用户覆写只换结论，并且来源标 override', () => {
  const result = classifyPlugin({
    plugin: { name: 'dshmarket' },
    tools: [{ name: 'plugin_search' }],
    config: { ...config, tiers: { byPlugin: { dshmarket: { form: 'ui', srm: 'strategic' } } } },
  });
  assert.equal(result.form, 'ui');
  assert.equal(result.formSource, 'override');
  assert.equal(result.srm, 'strategic');
  assert.equal(result.srmSource, 'override');
});

test('strategic 由调用占比决定，占比不足回落形态默认', () => {
  const hot = classifyPlugin({ plugin: { name: 'dsh-ops' }, tools: [{ name: 'ops_a' }], calls: 800, totalCalls: 1000, config });
  assert.equal(hot.srm, 'strategic');
  const cold = classifyPlugin({ plugin: { name: 'dsh-ops' }, tools: [{ name: 'ops_a' }], calls: 10, totalCalls: 1000, config });
  assert.equal(cold.srm, 'routine');
});

test('execution 透镜用单次调用摊销，不用活跃天数', () => {
  const dims = {
    security: { value: 80 },
    benefit: { value: 90 },
    reliability: { value: 100 },
    maintenance: { value: 100 },
  };
  // 5.2K token / 2,787 次 ≈ 每次 1.9 token → 摊销满分
  const high = lensFor({ form: 'execution', dims, tokens: 5200, calls: 2787, config });
  // 同样 5.2K token，但只有 2 次调用 → 每次 2,600 token → 摊销低分
  const low = lensFor({ form: 'execution', dims, tokens: 5200, calls: 2, config });
  assert.ok(high.value > low.value, `高频应更高：${high.value} vs ${low.value}`);
  assert.equal(amortizedCostScore(0, 0), 100);
  assert.ok(amortizedCostScore(5200, 2) <= 40);
});

test('ui 的成本看客户端字节，knowledge 看常驻 token', () => {
  assert.equal(clientCostScore(10 * 1024), 100);
  assert.ok(clientCostScore(60 * 1024) < clientCostScore(20 * 1024));
  assert.equal(staticCostScore(0), 100);
  assert.ok(staticCostScore(12000) < staticCostScore(500));
});

test('同形态排名稳定，样本不足时百分位为 null', () => {
  const rows = [
    { name: 'a', form: 'execution', lensScore: 70 },
    { name: 'b', form: 'execution', lensScore: 90 },
    { name: 'c', form: 'execution', lensScore: 70 },
    { name: 'd', form: 'ui', lensScore: 50 },
  ];
  rankWithinForm(rows, { minPeers: 5 });
  assert.deepEqual(rows.map((row) => row.peerRank), [2, 1, 3, 1]);
  assert.ok(rows.every((row) => row.peerPercentile === null));
});

test('样本足够时给出百分位', () => {
  const rows = Array.from({ length: 5 }, (_, i) => ({ name: `p${i}`, form: 'ui', lensScore: 100 - i }));
  rankWithinForm(rows, { minPeers: 5 });
  assert.equal(rows[0].peerPercentile, 100);
  assert.equal(rows[4].peerPercentile, 20);
});

test('DECIDED 未停用的进 ACTION，已停用的进 WATCH', () => {
  assert.equal(healthOf({ ...base, enabled: true, verdicts: ['DECIDED'] }), 'action');
  assert.equal(healthOf({ ...base, enabled: false, verdicts: ['DECIDED'] }), 'watch');
  assert.equal(healthOf({ ...base, verdicts: ['P0_SECURITY'] }), 'blocked');
  assert.equal(healthOf({ ...base, verdicts: [] }), 'healthy');
});

test('形态分组顺序固定且带组内最高分', () => {
  const forms = groupForms([
    { name: 'a', form: 'execution', lensScore: 60 },
    { name: 'b', form: 'guardrail', lensScore: 88 },
  ]);
  assert.deepEqual(Object.keys(forms), ['guardrail', 'gateway', 'knowledge', 'ui', 'execution']);
  assert.equal(forms.guardrail.best, 88);
  assert.equal(forms.ui.count, 0);
});

test('inferForm 对未知插件落到 execution，不抛错', () => {
  assert.equal(inferForm({ plugin: null, tools: [], staticTokens: 0, clientBytes: 0 }).form, 'execution');
});
