/**
 * 0.4.0 三道护栏：格式异常拒绝出分、高频成本下限、未归属前缀只有 ≥2 个工具才给。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildState, costDimension } from '../bundle/lib/domain/score.js';
import { unattributedPrefix } from '../bundle/lib/domain/util.js';
import { writeJson, WriteBlocked } from '../bundle/lib/persist/store.js';
import * as store from '../bundle/lib/persist/store.js';
import { createRuntime, resolveReportOut } from '../bundle/lib/app/runtime.js';
import { admissionOf } from '../bundle/lib/domain/admission.js';

const defaults = JSON.parse(fs.readFileSync(new URL('../bundle/defaults.json', import.meta.url), 'utf8'));

function runtime() {
  return createRuntime(null, { home: path.join(os.tmpdir(), 'butler-guards-home'), profile: 'test' });
}

function bag(overrides = {}) {
  return {
    inventory: {
      plugins: [{ name: 'alpha', version: '1.0.0', installed: true, enabled: true, rows: [], disabledRows: [], dir: os.tmpdir() }],
    },
    cost: {
      byOwner: { alpha: { tokens: 5200, toolCount: 26, bytes: 23140 } },
      totalTokens: 5200,
      latestTokens: 19559,
      latestTools: 93,
      tools: [],
      headerTokens: 30676,
      declared: {},
    },
    usage: { byOwner: { alpha: { calls: 2599, errorRate: 0, activeDays: 20 } }, windowDays: 30, activeDays: 20 },
    trust: { byPackage: { alpha: { band: 'green', score: 90, redLines: [], capabilities: [] } } },
    market: { byPackage: { alpha: { latest: '1.0.0', publishedAt: new Date().toISOString() } } },
    ops: { byPackage: { alpha: { failures: 0, installedAt: new Date('2026-10-01').toISOString() } } },
    sessions: { degradation: null, format: { refused: false, types: ['tool/call'], calls: 1, results: 1, files: 1 } },
    warnings: [],
    collectors: [{ id: 'inventory', ok: true, ms: 1 }],
    ...overrides,
  };
}

test('costDimension：按 2000/6000 分段曲线，不再有高频下限', () => {
  const hot = costDimension({ tokens: 5200, toolCount: 26 }, defaults);
  assert.equal(hot.value, 16, '5200 token 落到曲线末端附近');
  const cold = costDimension({ tokens: 1600, toolCount: 9 }, defaults);
  assert.ok(cold.value > 50, '低频不应被抬分');
});

test('refused：日志格式异常时拒绝出分，只留安全维度', async () => {
  const state = await buildState(
    runtime(),
    bag({ sessions: { degradation: { sessions: 'unrecognized-format' }, format: { refused: true, types: [], calls: 0, results: 0, files: 3 } } }),
  );
  assert.equal(state.refused.reason, 'log-format');
  assert.equal(state.refused.kind, 'unrecognized-format');
  assert.equal(state.plugins[0].lensScore, null);
  assert.equal(Object.values(state.totals.byHealth ?? {}).reduce((sum, n) => sum + n, 0), 1);
});

test('admission：超预算与未核实 P0 各自进 blockReasons', async () => {
  const state = await buildState(
    runtime(),
    bag({
      cost: { byOwner: { alpha: { tokens: 26000, toolCount: 26, bytes: 23140 } }, totalTokens: 26000, latestTokens: 30676, latestTools: 93, tools: [], headerTokens: 30676, declared: {} },
      trust: { byPackage: { alpha: { band: 'red', score: 23, redLines: ['executes bundled binary without integrity check'], capabilities: ['network'] } } },
    }),
  );
  assert.equal(state.admission.overBudget, true);
  assert.ok(state.admission.blockReasons.includes('over-budget'));
  assert.ok(state.admission.blockReasons.includes('p0-unverified'));
  assert.equal(state.selfBudget.clientBytes > 0, true, '自身预算要能读到 client.js 体积');
});

test('resolveReportOut：默认只允许插件报告目录，外置需白名单', () => {
  const rt = runtime();
  const config = { report: { allowExternalPaths: [] } };
  const inside = path.join(rt.paths.storage, 'reports', 'ok.md');
  assert.equal(resolveReportOut(rt, inside, config), path.resolve(inside));
  const outside = path.join(os.tmpdir(), 'plugin-vitals-outside', 'bad.md');
  assert.throws(() => resolveReportOut(rt, outside, config), /只能写到插件报告目录/);
  const allowed = { report: { allowExternalPaths: [path.dirname(outside)] } };
  assert.equal(resolveReportOut(rt, outside, allowed), path.resolve(outside));
  assert.throws(() => resolveReportOut(rt, 'relative.md', config), /绝对路径/);
  assert.throws(() => resolveReportOut(rt, path.join(rt.paths.storage, 'reports', 'ok.txt'), config), /\.md/);
});

test('unattributedPrefix：只有 1 个工具时不给前缀建议', () => {
  const config = { toolOwnership: { unknownOwner: 'unattributed' } };
  assert.equal(unattributedPrefix([{ owner: 'unattributed', name: 'claudian_x' }], config), '');
  assert.equal(unattributedPrefix([
    { owner: 'unattributed', name: 'claudian_a' },
    { owner: 'unattributed', name: 'claudian_b' },
  ], config), 'claudian_');
});

test('writeJson：目标不可写时抛 WriteBlocked，不静默丢数据', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-blocked-'));
  const blocker = path.join(dir, 'blocked');
  fs.writeFileSync(blocker, 'not a directory');
  await assert.rejects(() => writeJson(path.join(blocker, 'state.json'), { a: 1 }), (error) => error instanceof WriteBlocked);
});

test('capabilityOnly：凭据 + 联网的组合红线不算能力面，照常出 P0', async () => {
  const state = await buildState(
    runtime(),
    bag({
      trust: {
        byPackage: {
          alpha: {
            band: 'red',
            score: null,
            redLines: ['reads credentials/secrets AND has network access'],
            capabilities: ['network', 'filesystem'],
          },
        },
      },
    }),
  );
  const row = state.plugins.find((plugin) => plugin.name === 'alpha');
  assert.equal(row.dims.security.capabilityOnly, false, '组合能力不能被能力面兜底');
  assert.equal(row.dims.security.gated, true);
  assert.equal(row.health, 'blocked');
  assert.ok(row.verdicts.includes('P0_SECURITY'));
});

test('在册交集：包还在但 patch 行停用的插件，不计入当前工具面', async () => {
  const cost = (await import('../bundle/lib/ingest/collectors/cost.js')).default;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-cost-home-'));
  const result = await cost.collect({
    runtime: { home, profileName: 'test', paths: { config: path.join(home, 'config.json') }, io: store, config: defaults },
    config: defaults,
    force: true,
    bag: {
      inventory: {
        plugins: [
          { name: 'dsh-mnemon', version: '1.0.0', enabled: true, skills: {} },
          { name: 'dsh-ops', version: '1.0.0', enabled: false, skills: {} },
        ],
      },
      sessions: {
        toolBytes: { mnemon_a: 4450, ops_b: 8900 },
        latest: { bytes: 1000, tools: 2 },
        headers: 1,
        headerBytes: 13350,
      },
    },
  });
  assert.equal(result.facts.byOwner['dsh-mnemon'].toolCount, 1);
  assert.equal(result.facts.byOwner['dsh-ops'].tokens, 0, '停用的包不占成本');
  assert.equal(result.facts.headerBytes, 4450, '在册交集只算启用的插件');
  assert.equal(result.facts.headerTokensRaw, Math.round(13350 / 4.45), '展示仍保留原始最宽值');
});

test('scan-progress：别的进程留下的未完成进度判为 aborted，而不是一直「扫描中」', async () => {
  const { readScanProgress } = await import('../bundle/lib/app/runtime.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-progress-'));
  const file = path.join(dir, 'scan-progress.json');
  await writeJson(file, { pid: process.pid + 1, startedAt: new Date().toISOString(), finishedAt: null, total: 7, done: 3 });
  const aborted = await readScanProgress({ paths: { storage: dir }, config: {} });
  assert.equal(aborted.running, false);
  assert.equal(aborted.aborted, true);
  await writeJson(file, { pid: process.pid, startedAt: new Date().toISOString(), finishedAt: null, total: 7, done: 3 });
  const running = await readScanProgress({ paths: { storage: dir }, config: {} });
  assert.equal(running.running, true, '本进程的进度仍算运行中');
  assert.equal(running.aborted, false);
});

test('executeHint：已停用的插件不再给「停用」命令，只给卸载', async () => {
  const { verdictText } = await import('../bundle/lib/domain/format.js');
  const text = verdictText({
    plugins: [
      {
        name: 'beta',
        version: '1.0.0',
        lensScore: 60,
        health: 'watch',
        calls: 0,
        tokens: 0,
        verdicts: ['DECIDED'],
        enabled: false,
        rows: [{ id: 'beta', disabled: true }],
      },
    ],
    admission: { blockReasons: [] },
  });
  assert.equal(text.includes('set_plugin'), false);
  assert.ok(text.includes('remove_bundle target=beta'));
});

test('admission：按启用插件上限锚点判断，不拿最近一次请求比预算', () => {
  const state = { plugins: [], totals: { latestTokens: 21814, anchorTokens: 24136, windowPeakTokens: 50100 } };
  const adm = admissionOf(state, defaults, []);
  assert.equal(adm.overBudget, true);
  assert.equal(adm.latestTokens, 21814);
  assert.ok(adm.blockReasons.includes('over-budget'));
  const safe = admissionOf({ plugins: [], totals: { latestTokens: 21814, anchorTokens: 23000 } }, defaults, []);
  assert.equal(safe.overBudget, false);
});
