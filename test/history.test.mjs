/**
 * 0.4.0 治理时钟：daily 去重、跨月按自身月份结账、period 覆盖、refused 不落盘、v2 迁移。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendDaily, closePeriod, readHistory, staleWatchlist, HISTORY_VERSION } from '../bundle/lib/domain/history.js';
import * as store from '../bundle/lib/persist/store.js';

function tempRuntime() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-history-'));
  const file = path.join(dir, 'history.json');
  return {
    file,
    runtime: { paths: { history: file }, io: store, config: {} },
  };
}

function stateWith(rows) {
  return {
    generatedAt: new Date().toISOString(),
    plugins: rows,
    totals: { calls: rows.reduce((sum, row) => sum + (row.calls ?? 0), 0) },
    refused: null,
  };
}

test('history：同一天先 scan 后 report 再 scan，仍然只有一条 daily', async () => {
  const { runtime, file } = tempRuntime();
  const state = stateWith([{ name: 'a', grade: 'B', calls: 3, verdicts: [] }]);

  await appendDaily(runtime, state, { formulaVersion: '0.4', today: '2026-11-22' });
  await closePeriod(runtime, state, { at: '2026-11-22T10:00:00.000Z' });
  await appendDaily(runtime, state, { formulaVersion: '0.4', today: '2026-11-22' });

  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const dailies = doc.entries.filter((entry) => entry.kind === 'daily' && entry.period === '2026-11-22');
  assert.equal(dailies.length, 1, '同一天只能有一条 daily（不能因为末条是 period 就漏判）');
  assert.equal(doc.entries.filter((entry) => entry.kind === 'period').length, 1);
  assert.equal(doc.version, HISTORY_VERSION);
});

test('history：跨月扫描不会自动结期（结期只由 report 触发）', async () => {
  const { runtime, file } = tempRuntime();
  const state = stateWith([{ name: 'a', grade: 'B', calls: 5, verdicts: [] }]);

  await appendDaily(runtime, state, { formulaVersion: '0.4', today: '2026-10-31' });
  await appendDaily(runtime, state, { formulaVersion: '0.4', today: '2026-12-01' });

  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const periods = doc.entries.filter((entry) => entry.kind === 'period');
  assert.deepEqual(periods, [], '扫描只是流水，不能自己造出「一期」');
});

test('history：冷却期内重复 report 覆盖该期，不追加', async () => {
  const { runtime, file } = tempRuntime();
  const state = stateWith([{ name: 'a', grade: 'B', calls: 5, verdicts: [] }]);

  await closePeriod(runtime, state, { at: '2026-11-02T00:00:00.000Z' });
  await closePeriod(runtime, state, { at: '2026-11-04T00:00:00.000Z' }); // 2 天内，仍在一期里

  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const periods = doc.entries.filter((entry) => entry.kind === 'period');
  assert.equal(periods.length, 1);
  assert.equal(periods[0].period, '2026-11-02', '冷却期内沿用同一个期标签');
});

test('history：超过冷却期再 report 会新起一期', async () => {
  const { runtime, file } = tempRuntime();
  const state = stateWith([{ name: 'a', grade: 'B', calls: 5, verdicts: [] }]);

  await closePeriod(runtime, state, { at: '2026-11-02T00:00:00.000Z' });
  await closePeriod(runtime, state, { at: '2026-11-20T00:00:00.000Z' }); // 18 天 > 7 天冷却

  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const periods = doc.entries.filter((entry) => entry.kind === 'period').map((entry) => entry.period);
  assert.deepEqual(periods, ['2026-11-02', '2026-11-20']);
});

test('history：120 条日常扫描不会把 period 挤出窗口', async () => {
  const { runtime, file } = tempRuntime();
  const state = stateWith([{ name: 'a', grade: 'B', calls: 5, verdicts: [] }]);

  await closePeriod(runtime, state, { at: '2026-11-01T00:00:00.000Z' });
  for (let day = 1; day <= 30; day += 1) {
    for (let round = 0; round < 5; round += 1) {
      await appendDaily(runtime, state, { formulaVersion: '0.4', today: `2026-12-${String(day).padStart(2, '0')}` });
    }
  }

  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(doc.entries.filter((entry) => entry.kind === 'period').length, 1, 'period 有自己的保留槽');
  assert.ok(doc.entries.filter((entry) => entry.kind === 'daily').length <= 30);
});

test('history：refused 的状态不写历史（避免污染趋势）', async () => {
  const { runtime, file } = tempRuntime();
  const state = {
    generatedAt: new Date().toISOString(),
    plugins: [],
    totals: { calls: 0 },
    refused: { reason: 'log-format', detail: 'unrecognized-format' },
  };

  await appendDaily(runtime, state, { formulaVersion: '0.4', today: '2026-11-22' });
  assert.equal(fs.existsSync(file), false, '拒绝出分时不落 history.json');
});

test('history：v2 旧条目读入补默认值，且不触发连续两期', async () => {
  const { runtime, file } = tempRuntime();
  fs.writeFileSync(
    file,
    JSON.stringify({
      version: 2,
      entries: [
        { at: '2026-11-20T00:00:00.000Z', signals: { a: { grade: 'C', calls: 0, codes: ['WATCH'] } } },
        { at: '2026-11-21T00:00:00.000Z', signals: { a: { grade: 'C', calls: 0, codes: ['WATCH'] } } },
      ],
    }),
  );

  const doc = await readHistory(runtime, { formulaVersion: '0.4', today: '2026-11-22' });
  assert.equal(doc.entries.length, 2);
  assert.equal(doc.entries.every((entry) => entry.kind === 'daily'), true);
  assert.deepEqual(staleWatchlist(doc, 2), [], '只有 daily 的旧数据不能升级为「连续两期」');
});

test('迁移后同一天的旧 daily 只留最后一条（v2 补 kind 产生的重复）', async () => {
  const { runtime, file } = tempRuntime();
  const doc = { version: 2, entries: [
    { at: '2026-11-22T01:00:00.000Z', totals: { plugins: 1 } },
    { at: '2026-11-22T02:00:00.000Z', totals: { plugins: 2 } },
    { at: '2026-11-22T03:00:00.000Z', totals: { plugins: 3 } },
  ] };
  fs.writeFileSync(file, JSON.stringify(doc));
  const history = await readHistory(runtime, { today: '2026-11-22' });
  const dailies = history.entries.filter((e) => e.kind === 'daily' && e.period === '2026-11-22');
  assert.equal(dailies.length, 1);
  assert.equal(dailies[0].totals.plugins, 3);
});

test('signals：连续三期挂起 → 待办行带连续期数（专家 Q18）', async () => {
  const { runtime, file } = tempRuntime();
  const period = (at, codes) => ({
    at,
    kind: 'period',
    period: at.slice(0, 10),
    formulaVersion: '0.4',
    totals: { calls: 0 },
    signals: { a: { grade: 'C', calls: 0, codes } },
  });
  fs.writeFileSync(
    file,
    JSON.stringify({
      version: HISTORY_VERSION,
      entries: [
        period('2026-11-01T00:00:00.000Z', ['WATCH']),
        period('2026-11-08T00:00:00.000Z', ['WATCH']),
        period('2026-11-15T00:00:00.000Z', ['WATCH']),
      ],
    }),
    'utf8',
  );
  const doc = await readHistory(runtime);
  const { todoSection } = await import('../bundle/lib/domain/signals.js');
  assert.deepEqual(todoSection(doc, 2), [
    { name: 'a', periods: 3, grade: 'C', calls: 0, codes: ['WATCH'] },
  ]);
  // 中间断了一期就不再算「连续」
  doc.entries[1].signals.a.calls = 4;
  assert.deepEqual(todoSection(doc, 2), []);
});

test('cadence：没结过账 / 3 天前 / 8 天前 三态（专家 Q19）', async () => {
  const { cadenceOf } = await import('../bundle/lib/domain/history.js');
  const config = { history: { cooldownDays: 7 } };
  assert.deepEqual(cadenceOf({ entries: [] }, config), {
    lastPeriodAt: null,
    daysSince: null,
    cooldownDays: 7,
    due: true,
  });
  const at = (days) => new Date(Date.now() - days * 86400000).toISOString();
  const entry = (days) => ({ at: at(days), kind: 'period', period: at(days).slice(0, 10) });
  assert.equal(cadenceOf({ entries: [entry(3)] }, config).due, false);
  assert.equal(cadenceOf({ entries: [entry(8)] }, config).due, true);
});

test('appendDaily 落盘 trackedTokens（plugin.tokens 已含常驻，不再重复相加）', async () => {
  const { runtime } = tempRuntime();
  await appendDaily(runtime, {
    plugins: [{ name: 'alpha', tokens: 1500, staticTokens: 300, grade: 'B', calls: 2, verdicts: [], score: 70 }],
  });
  const doc = await readHistory(runtime);
  const daily = doc.entries.find((entry) => entry.kind === 'daily');
  assert.equal(daily.signals.alpha.tokens, 1500);
});
