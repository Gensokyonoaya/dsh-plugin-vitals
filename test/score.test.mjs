/**
 * 评分与建议的单测：全靠构造事实，不碰真机、不读会话日志。
 * 口径改动时先改这里的断言，再改实现 —— 让「分数为什么变」有据可查。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRuntime } from '../bundle/lib/app/runtime.js';
import {
  gradeOf,
  securityDimension,
  benefitDimension,
  costDimension,
  reliabilityDimension,
  maintenanceDimension,
  buildState,
} from '../bundle/lib/domain/score.js';
import { verdictsFor } from '../bundle/lib/domain/verdict.js';
import { staleWatchlist } from '../bundle/lib/domain/history.js';

const defaults = JSON.parse(fs.readFileSync(new URL('../bundle/defaults.json', import.meta.url), 'utf8'));

test('gradeOf 按 grades 阈值降序匹配', () => {
  assert.equal(gradeOf(95, defaults), 'A');
  assert.equal(gradeOf(80, defaults), 'A');
  assert.equal(gradeOf(79.9, defaults), 'B');
  assert.equal(gradeOf(65, defaults), 'B');
  assert.equal(gradeOf(50, defaults), 'C');
  assert.equal(gradeOf(49.9, defaults), 'D');
});

test('securityDimension：无数据记未测，不误杀', () => {
  const dim = securityDimension(undefined, defaults);
  assert.equal(dim.value, defaults.security.unmeasured);
  assert.equal(dim.untested, true);
});

test('securityDimension 取值优先级：人工回填 > 扫描分 > band 映射', () => {
  const base = { name: 'x', band: 'red', score: 18, redLines: [] };
  assert.equal(securityDimension(base, defaults).value, 18);

  const bandOnly = securityDimension({ name: 'x', band: 'red', score: null, redLines: [] }, defaults);
  assert.equal(bandOnly.value, defaults.security.red);

  const config = { ...defaults, security: { ...defaults.security, overrides: { x: { score: 80, note: '误报' } } } };
  const overridden = securityDimension(base, config);
  assert.equal(overridden.value, 80);
  assert.equal(overridden.override, 80);
  assert.equal(overridden.overrideNote, '误报');
});

test('securityDimension：扫描分存在时不再叠加红线惩罚（评分已含扣分）', () => {
  const withScore = securityDimension({ name: 'x', band: 'red', score: 40, redLines: ['a'] }, defaults);
  assert.equal(withScore.value, 40);
  const withoutScore = securityDimension({ name: 'x', band: 'red', score: null, redLines: ['a'] }, defaults);
  assert.equal(withoutScore.value, defaults.security.red - defaults.security.unverifiedRedLinePenalty);
});

test('costDimension：分段曲线（≤2000 温和、2000→6000 陡降、6000 归零）', () => {
  assert.equal(costDimension(undefined, defaults).value, 70);
  assert.equal(costDimension({ tokens: 0, toolCount: 0 }, defaults).value, 100);
  // 2000 是软限，正好落在 80 分
  assert.equal(Math.round(costDimension({ tokens: 2000, toolCount: 5 }, defaults).value), 80);
  // 1000 = 软限一半 → 90
  assert.equal(Math.round(costDimension({ tokens: 1000, toolCount: 5 }, defaults).value), 90);
  assert.equal(costDimension({ tokens: 6000, toolCount: 9 }, defaults).value, 0);
  assert.equal(costDimension({ tokens: 20000, toolCount: 9 }, defaults).value, 0);
});

test('benefitDimension：无记录记未测；有记录按「均摊 + 活跃天数」两半', () => {
  assert.equal(benefitDimension(undefined, defaults, false).value, defaults.benefit.unmeasured);
  // 0 调用、0 活跃 → 两半都是最低档
  assert.equal(benefitDimension({ calls: 0, activeDays: 0 }, defaults, false, { toolCount: 3 }).value, 20);
  // 每工具 1 次（45）+ 活跃 3/30=0.1（60）→ 0.5*45+0.5*60 ≈ 53
  const mid = benefitDimension({ calls: 3, activeDays: 3 }, defaults, false, { toolCount: 3 });
  assert.equal(mid.perToolScore, 45);
  assert.equal(mid.activeScore, 60);
  assert.equal(mid.value, 53);
  // 全员天天用：均摊 100 + 活跃 100
  assert.equal(benefitDimension({ calls: 3000, activeDays: 30 }, defaults, false, { toolCount: 30 }).value, 100);
});

test('benefitDimension：essential 插件有下限', () => {
  const dim = benefitDimension({ calls: 0 }, defaults, true);
  assert.equal(dim.value, defaults.benefit.essentialFloor);
});

test('reliabilityDimension：失败次数按惩罚递减且有地板', () => {
  assert.equal(reliabilityDimension(undefined, defaults).value, 100);
  assert.equal(reliabilityDimension({ failures: 1 }, defaults).value, 85);
  assert.equal(reliabilityDimension({ failures: 20 }, defaults).value, 40);
  // 运行时错误率是主体：一半调用失败 → 50 分
  assert.equal(reliabilityDimension(undefined, defaults, { calls: 10, errorRate: 0.5 }).value, 50);
  assert.equal(reliabilityDimension({ failures: 1 }, defaults, { calls: 10, errorRate: 0 }).value, 85);
  assert.equal(reliabilityDimension(undefined, defaults, { calls: 2, errorRate: 0 }).lowSample, true);
});

test('maintenanceDimension：无数据未测；按发布时长分档', () => {
  assert.equal(maintenanceDimension(undefined, '1.0.0', defaults).value, defaults.maintenance.unmeasured);
  const fresh = maintenanceDimension({ publishedAt: new Date().toISOString(), latest: '1.0.0' }, '1.0.0', defaults);
  assert.equal(fresh.value, 100);
  const old = new Date(Date.now() - 500 * 86400000).toISOString();
  assert.equal(maintenanceDimension({ publishedAt: old, latest: '1.0.0' }, '1.0.0', defaults).value, 30);
});

test('verdictsFor：未回填的红线报 P0，回填后不再报', () => {
  const plugin = {
    name: 'p',
    grade: 'B',
    calls: 10,
    tokens: 0,
    dims: { security: { band: 'red', score: 0, redLines: ['x'], override: null } },
  };
  assert.ok(verdictsFor(plugin, { config: defaults, ops: {} }).includes('P0_SECURITY'));

  const reviewed = {
    ...plugin,
    dims: { security: { band: 'red', score: 0, redLines: ['x'], override: 70 } },
  };
  assert.equal(verdictsFor(reviewed, { config: defaults, ops: {} }).includes('P0_SECURITY'), false);
});

test('verdictsFor：停用决策与候选互斥，且不挂观察', () => {
  const config = { ...defaults, decisions: { disableCandidates: ['p'] } };
  const plugin = {
    name: 'p',
    grade: 'C',
    calls: 0,
    tokens: 0,
    dims: { security: { band: 'green', score: 90, redLines: [], override: null } },
  };
  const codes = verdictsFor(plugin, { config, ops: {} });
  assert.deepEqual(codes, ['DECIDED']);
});

test('verdictsFor：D 级零调用按开销区分停用/替换候选', () => {
  const base = {
    name: 'p',
    grade: 'D',
    calls: 0,
    publishedAt: null,
    dims: { security: { band: 'green', score: 90, redLines: [], override: null } },
  };
  assert.deepEqual(verdictsFor({ ...base, tokens: 100 }, { config: defaults, ops: {} }), ['DISABLE_CANDIDATE']);
  // 5000 token + 0 调用：同时命中「空闲且贵」与「停用候选」，前者 severity 更高
  assert.deepEqual(verdictsFor({ ...base, tokens: 5000 }, { config: defaults, ops: {} }), [
    'IDLE_EXPENSIVE',
    'DISABLE_CANDIDATE',
  ]);
});

test('buildState：self 单列、shipped 不评分、totals 汇总', async () => {
  const runtime = createRuntime(null, { home: path.join(os.tmpdir(), 'butler-test-home'), profile: 'test' });
  const bag = {
    inventory: {
      plugins: [
        { name: 'dsh-plugin-vitals', version: '0.2.0', installed: true, enabled: true, rows: [], disabledRows: [] },
        { name: 'alpha', version: '1.0.0', installed: true, enabled: true, rows: [], disabledRows: [] },
        { name: 'beta', version: '2.0.0', installed: true, enabled: false, rows: [], disabledRows: ['beta'] },
        { name: 'shipped-one', version: '9.9.9', kind: 'shipped', enabled: true },
      ],
    },
    cost: { byOwner: { alpha: { tokens: 1200, toolCount: 3 } }, totalTokens: 1200, latestTokens: 900, latestTools: 3 },
    usage: { byOwner: { alpha: { calls: 2, errorRate: 0, lastUsedAt: null } }, windowDays: 30 },
    trust: { byPackage: { alpha: { band: 'green', score: 90, redLines: [] } } },
    market: { byPackage: { alpha: { latest: '1.0.0', publishedAt: new Date().toISOString() } } },
    ops: { byPackage: { alpha: { failures: 1 } } },
    warnings: [],
    collectors: [{ id: 'inventory', ok: true, ms: 3 }],
  };

  const state = await buildState(runtime, bag);
  assert.equal(state.self.name, 'dsh-plugin-vitals');
  assert.deepEqual(state.plugins.map((row) => row.name).sort(), ['alpha', 'beta']);
  assert.equal(state.shipped.length, 1);
  assert.equal(state.totals.plugins, 3);
  assert.equal(state.totals.enabled, 2);
  assert.equal(state.totals.tools, 3);
  assert.equal(state.totals.latestTokens, 900);

  const alpha = state.plugins.find((row) => row.name === 'alpha');
  assert.equal(alpha.calls, 2);
  assert.equal(alpha.dims.reliability.value, 85);
  assert.ok(alpha.verdicts.includes('UPDATE_ISSUE'));

  // 停用插件：成本满分且标记 disabled
  const beta = state.plugins.find((row) => row.name === 'beta');
  assert.equal(beta.enabled, false);
  assert.equal(beta.dims.cost.value, 100);
  // 无工具面的插件：效益不适用，不参与加权
  assert.equal(beta.dims.benefit.notApplicable, true);
});

test('benefitDimension：去掉了低频保底，1 次误触不再被抬到 B 级', () => {
  const once = benefitDimension({ calls: 1, activeDays: 1 }, defaults, false, { toolCount: 3 });
  assert.equal(once.perToolScore, 20);
  assert.equal(once.activeScore, 20);
  assert.equal(once.value, 20);
  const degraded = benefitDimension({ calls: 0 }, defaults, false, { toolCount: 3, degraded: true });
  assert.equal(degraded.value, defaults.benefit.unmeasured);
});

test('buildState：未核实红线把等级压到 C，并标记 gradeGate', async () => {
  const runtime = createRuntime(null, { home: path.join(os.tmpdir(), 'butler-test-home'), profile: 'test' });
  const bag = {
    inventory: {
      plugins: [
        { name: 'risky', version: '1.0.0', installed: true, enabled: true, rows: [], disabledRows: [] },
        { name: 'ok', version: '1.0.0', installed: true, enabled: true, rows: [], disabledRows: [] },
      ],
    },
    cost: {
      byOwner: {
        risky: { tokens: 100, toolCount: 1, staticTokens: 0 },
        ok: { tokens: 0, toolCount: 0, staticTokens: 0 },
      },
      totalTokens: 100,
      latestTokens: 100,
      latestTools: 1,
    },
    usage: { byOwner: { risky: { calls: 900, errorRate: 0, lastUsedAt: null } }, windowDays: 30 },
    trust: {
      byPackage: {
        // 非能力型红线（漏洞类）才触发压级；能力型红线（读凭据 + 联网）在 0.3.0 起只提示不压级。
        risky: { band: 'red', score: null, redLines: ['executes bundled binary without integrity check'] },
        ok: { band: 'green', score: 92, redLines: [] },
      },
    },
    market: { byPackage: {} },
    ops: { byPackage: {} },
    warnings: [],
    collectors: [],
  };

  const state = await buildState(runtime, bag);
  const risky = state.plugins.find((row) => row.name === 'risky');
  assert.equal(risky.grade, 'C', '评分再高也不能超过 C');
  assert.equal(risky.gradeGate, 'security');
  assert.ok(risky.verdicts.includes('P0_SECURITY'));
  const ok = state.plugins.find((row) => row.name === 'ok');
  assert.equal(ok.gradeGate, null);
});

test('buildState：技能描述折算成 staticTokens 计入插件成本，未归属桶单列', async () => {
  const runtime = createRuntime(null, { home: path.join(os.tmpdir(), 'butler-test-home'), profile: 'test' });
  const bag = {
    inventory: {
      plugins: [
        { name: 'skills-only', version: '1.0.0', installed: true, enabled: true, rows: [], disabledRows: [], skills: { count: 2, catalogChars: 700, bodyBytes: 4000 } },
      ],
    },
    cost: {
      byOwner: {
        'skills-only': { tokens: 200, toolCount: 0, staticTokens: 200 },
        unattributed: { tokens: 5000, toolCount: 11, staticTokens: 0 },
      },
      totalTokens: 5200,
      latestTokens: 4400,
      latestTools: 11,
      tools: [{ name: 'mcp__foo__bar', owner: 'unattributed', bytes: 200 }],
      userSkills: { count: 3, catalogChars: 350, tokens: 100 },
    },
    usage: { byOwner: {}, windowDays: 30 },
    trust: { byPackage: {} },
    market: { byPackage: {} },
    ops: { byPackage: {} },
    warnings: [],
    collectors: [],
  };

  const state = await buildState(runtime, bag);
  const row = state.plugins[0];
  assert.equal(row.staticTokens, 200);
  assert.equal(row.skills.count, 2);
  assert.equal(state.totals.staticTokens, 200);
  assert.equal(state.totals.userSkillTokens, 100);
  assert.equal(state.totals.unattributed.tools, 11);
  assert.equal(state.totals.unattributed.tokens, 5000);
  assert.equal(state.version, 2);
});

test('staleWatchlist：连续两期观察且零调用才进名单', () => {
  // 0.4.0 起「一期」只认月度结账（kind='period'），日常流水不算（第三轮 D1/D4）。
  const period = (signals, month) => ({ kind: 'period', period: month, formulaVersion: '0.4', signals });
  const history = {
    entries: [
      period({ stale: { grade: 'C', calls: 0, codes: ['WATCH'] }, fresh: { grade: 'C', calls: 4, codes: ['WATCH'] } }, '2026-09'),
      period({ stale: { grade: 'C', calls: 0, codes: ['WATCH'] }, fresh: { grade: 'C', calls: 0, codes: [] } }, '2026-10'),
    ],
  };
  assert.deepEqual(staleWatchlist(history, 2), ['stale']);
  assert.deepEqual(staleWatchlist({ entries: [] }, 2), []);
  assert.deepEqual(staleWatchlist({ entries: [history.entries[1]] }, 2), [], '只有一期不升级');
});
