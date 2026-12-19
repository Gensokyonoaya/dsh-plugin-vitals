import assert from 'node:assert/strict';
import test from 'node:test';
import { panelView } from '../bundle/lib/contract/routes.js';
import { clickAndRender, find, loadClient, panelOf, render } from './helpers/client-sandbox.mjs';

/**
 * 契约测试：不造手写 fixture，而是用真实的 `panelView()` 输出喂面板。
 * 这样后端改了字段名/结构，面板测试会立刻红，而不是「两边各写一份假数据」。
 */
function mockState() {
  const dims = (value) => ({
    value,
    untested: false,
    notApplicable: false,
    perToolScore: value,
    activeScore: value,
    activeDays: 10,
    toolCount: 4,
  });
  return {
    version: 2,
    generatedAt: '2026-11-23T00:00:00.000Z',
    profile: { name: 'desktop' },
    windowDays: 30,
    weights: { security: 25, benefit: 30, cost: 25, reliability: 10, maintenance: 10 },
    totals: {
      plugins: 2,
      enabled: 2,
      tools: 10,
      toolTokens: 6100,
      headerTokens: 12000,
      headerTokensRaw: 24000,
      staticTokens: 591,
      userSkillTokens: 894,
      calls: 1200,
      grades: { A: 1, D: 1 },
      unattributed: { tools: 0, tokens: 0, prefix: '' },
    },
    self: { name: 'dsh-plugin-vitals', version: '0.4.5', toolTokens: 378 },
    selfBudget: { toolTokens: 378, clientBytes: 25131 },
    admission: { overBudget: false, budget: 24000, latestTokens: 19559, blockReasons: [], swaps: [] },
    warnings: ['采集告警示例'],
    sources: { sessions: 3 },
    degradation: null,
    refused: null,
    persisted: true,
    plugins: [
      {
        name: 'dsh-ops',
        version: '0.5.5',
        grade: 'A',
        score: 82.7,
        enabled: true,
        essential: false,
        tokens: 5200,
        toolCount: 18,
        calls: 1200,
        errorRate: 0.004,
        dims: { security: dims(88), benefit: dims(94), cost: dims(50), reliability: dims(100), maintenance: dims(100) },
        capability: { level: 'high', label: '高（可联网 + 可读写/执行）' },
        gradeGate: null,
        staticTokens: 0,
        skills: { count: 0, catalogChars: 0, bodyBytes: 0 },
        verdicts: [],
        updateAvailable: false,
        latest: '0.5.5',
        installedAt: '2026-11-14T00:00:00.000Z',
        installedAtSource: 'package-mtime',
        rows: [{ id: 'dsh-ops', disabled: false }],
      },
      {
        name: 'dsh-univer-office',
        version: '0.5.1',
        grade: 'D',
        score: 47.5,
        enabled: true,
        essential: false,
        tokens: 900,
        toolCount: 4,
        calls: 0,
        errorRate: 0,
        dims: { security: dims(18), benefit: dims(20), cost: dims(90), reliability: dims(100), maintenance: dims(100) },
        capability: { level: 'low', label: '低（无外部能力）' },
        gradeGate: null,
        staticTokens: 151,
        skills: { count: 1, catalogChars: 240, bodyBytes: 2000 },
        verdicts: ['DECIDED'],
        updateAvailable: false,
        latest: '0.5.1',
        installedAt: '2026-11-01T00:00:00.000Z',
        installedAtSource: 'operations.jsonl',
        rows: [{ id: 'univer', disabled: false }],
      },
    ],
  };
}

const history = {
  version: 4,
  entries: [
    { kind: 'daily', at: '2026-11-22T10:00:00.000Z', totals: { toolTokens: 6100, headerTokens: 12000, calls: 1100, grades: { A: 1, D: 1 } } },
    { kind: 'period', at: '2026-11-22T10:00:00.000Z', period: '2026-11', totals: { toolTokens: 6000, headerTokens: 11900, calls: 1000, grades: { A: 1, D: 1 } } },
  ],
};

test('panelView 输出能直接喂面板：关键字段不缺失、渲染不抛错', async () => {
  const payload = panelView(mockState(), history, { running: false, total: 7, done: 7, current: null }, ['dsh-univer-office'], [
    { name: 'dsh-univer-office', grade: 'D', calls: 0, codes: ['DECIDED'] },
  ]);

  assert.equal(payload.admission.budget, 24000);
  assert.equal(payload.budget, 24000);
  assert.deepEqual(payload.selfBudget, { toolTokens: 378, clientBytes: 25131 });
  assert.equal(payload.persisted, true);
  assert.equal(payload.headerTokensRaw, 24000);
  assert.equal(payload.todo.length, 1);

  const ops = payload.plugins.find((plugin) => plugin.name === 'dsh-ops');
  assert.ok(ops.installedAt, 'installedAt 必须透传（抽屉要用）');
  assert.match(ops.hint.disable, /include:dsh-ops/);
  assert.match(ops.hint.uninstall, /remove_bundle target=dsh-ops/);
  assert.match(payload.plugins[1].hint.disable, /include:univer/, '停用命令必须用 patch 行 id');

  const { api, react } = loadClient(payload);
  const first = await render(panelOf(api), {}, react);
  assert.match(first.text, /panel\.title/);
  assert.match(first.text, /dsh-ops/);

  const out = await clickAndRender(panelOf(api), (node) => node.type === 'button' && node.props?.['aria-expanded'] !== undefined, react);
  assert.ok(find(out.tree, (node) => node.type === 'td' && (node.props?.colSpan ?? 0) >= 4).length >= 1, '展开后应有抽屉单元格');
  assert.match(out.text, /drawer\.installedAt/, '抽屉要显示安装时间');
});

test('panelView 透传 0.5.1 的 SRM 与 token 环比，面板不需要回查后端', async () => {
  const state = mockState();
  state.plugins[0].srm = 'leverage';
  state.plugins[0].spike = { current: 3000, baseline: 1000, change: 200, alarm: true };
  state.plugins[0].srmEvidence = ['占用 3000 token 但调用 1 次'];
  state.totals.bySrm = { leverage: 1, routine: 1 };
  const payload = panelView(state, history, null, [], []);
  const row = payload.plugins.find((plugin) => plugin.name === state.plugins[0].name);
  assert.equal(row.srm, 'leverage');
  assert.equal(row.spike.alarm, true);
  assert.equal(row.spike.change, 200);
  // 没有环比的插件必须是 null，不能伪造成 0（前端据此隐藏而不是显示 +0%）
  const other = payload.plugins.find((plugin) => plugin.name === state.plugins[1].name);
  assert.equal(other.spike, null);
});

test('panelView 对缺失的 srm/spike 给安全默认值，不抛错', async () => {
  const state = mockState();
  delete state.plugins[0].srm;
  delete state.plugins[0].spike;
  const payload = panelView(state, history, null, [], []);
  assert.equal(payload.plugins[0].srm, 'routine');
  assert.equal(payload.plugins[0].spike, null);
});

test('refused 与只读降级能通过 panelView 直达面板', async () => {
  const state = mockState();
  state.refused = { reason: 'log-format', kind: 'unrecognized-format', detail: '0 tool/call' };
  state.persisted = false;
  const payload = panelView(state, history, null, [], []);
  const { api, react } = loadClient(payload);
  const { text } = await render(panelOf(api), {}, react);
  assert.match(text, /refused\.title/);
  assert.match(text, /readonly\.title/);
});

test('panelView 透传 totals.toolTokens；缺口径的历史条目给 null 而不是 0', () => {
  const payload = panelView(mockState(), history, null, [], []);
  assert.equal(payload.totals.toolTokens, 6100);

  const legacy = { version: 4, entries: [{ kind: 'daily', at: '2026-11-01T00:00:00.000Z', totals: { toolTokens: 5000 } }] };
  const old = panelView(mockState(), legacy, null, [], []);
  assert.equal(old.history[0].latestTokens, null, '缺 latestTokens 的旧条目不能伪造成 0');
  assert.equal(old.history[0].toolTokens, 5000);
});

