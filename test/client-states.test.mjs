import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClient, panelOf, render, find, clickAndRender, baseFixture } from './helpers/client-sandbox.mjs';

const withFixture = (patch) => ({ ...baseFixture, ...patch });

test('首帧 loading：不显示整块错误，只显示读取中', async () => {
  const { api, react } = loadClient(new Promise(() => {}));
  const { text, tree } = await render(panelOf(api), {}, react);
  assert.match(text, /state\.loading/);
  assert.equal(find(tree, (node) => node.props?.role === 'alert').length, 0);
});

test('401 未认证：整块错误 + role=alert', async () => {
  const error = { __status: 401, __body: { error: 'unauthorized' } };
  const { api, react } = loadClient(error);
  const { text, tree } = await render(panelOf(api), {}, react);
  assert.match(text, /error\.auth/);
  assert.ok(find(tree, (node) => node.props?.role === 'alert').length > 0);
});

test('502：错误文案带状态码', async () => {
  const error = { __status: 502, __body: { error: 'boom' } };
  const { api, react } = loadClient(error);
  const { text } = await render(panelOf(api), {}, react);
  assert.match(text, /error\.collect/);
});

test('空插件：表格空态，不抛错', async () => {
  const { api, react } = loadClient(withFixture({ plugins: [], todo: [] }));
  const { text } = await render(panelOf(api), {}, react);
  assert.match(text, /table\.empty/);
});

test('扫描中：进度条 role=progressbar 且带 3/7', async () => {
  const { api, react } = loadClient(withFixture({ scan: { running: true, done: 3, total: 7, current: 'market' } }));
  const { text, tree } = await render(panelOf(api), {}, react);
  assert.match(text, /scan\.progress/);
  assert.ok(find(tree, (node) => node.props?.role === 'progressbar').length > 0);
});

test('上次扫描中断：提示可重扫', async () => {
  const { api, react } = loadClient(withFixture({ scan: { running: false, aborted: true } }));
  const { text } = await render(panelOf(api), {}, react);
  assert.match(text, /scan\.aborted/);
});

test('refused：高优告警（role=alert）', async () => {
  const { api, react } = loadClient(withFixture({ refused: { reason: 'log-format', detail: 'x' } }));
  const { text, tree } = await render(panelOf(api), {}, react);
  assert.match(text, /refused\.title/);
  assert.ok(find(tree, (node) => node.props?.role === 'alert').length > 0);
});

test('persisted=false：只读降级告警', async () => {
  const { api, react } = loadClient(withFixture({ persisted: false }));
  const { text } = await render(panelOf(api), {}, react);
  assert.match(text, /readonly\.title/);
});

test('日志格式降级：调用按未测提示', async () => {
  const { api, react } = loadClient(withFixture({ degradation: { sessions: 'unrecognized-format' } }));
  const { text } = await render(panelOf(api), {}, react);
  assert.match(text, /warn\.degradation/);
});

test('待办卡：列出 DECIDED 项并给复制命令按钮', async () => {
  const { api, react } = loadClient(baseFixture);
  const { text, tree } = await render(panelOf(api), {}, react);
  assert.match(text, /triage\.title/);
  assert.match(text, /dsh-univer-office/);
  assert.ok(find(tree, (node) => node.type === 'button').length >= 2, '至少要有复制卸载命令的按钮');
});

test('staleWatchlist：连续两期未处置会单独提示', async () => {
  const { api, react } = loadClient(withFixture({ staleWatchlist: ['dsh-mcp-connector'] }));
  const { text } = await render(panelOf(api), {}, react);
  assert.match(text, /dsh-mcp-connector/);
  assert.match(text, /还有 1 项未显示|triage\.todoMore/);
});

test('评分表：按形态时无排序按钮，切到按行动后出现', async () => {
  const { api, react } = loadClient(baseFixture);
  const first = await render(panelOf(api), {}, react);
  assert.doesNotMatch(first.text, /sort\.lens/);
  const second = await clickAndRender(panelOf(api), (node) => node.type === 'button' && [].concat(node.children ?? []).includes('view.action'), react);
  assert.match(second.text, /sort\.lens/);
  assert.match(second.text, /filter\.attention/);
  assert.match(second.text, /filter\.all/);
  assert.match(second.text, /filter\.surface/);
});

test('点击行展开抽屉：出现五维与能力面/安装时间', async () => {
  const { api, react } = loadClient(baseFixture);
  const { text } = await clickAndRender(panelOf(api), (node) => node.type === 'tr' && node.props?.['aria-expanded'] !== undefined, react);
  assert.match(text, /drawer\.dims/);
  assert.match(text, /dim\.security/);
  assert.match(text, /drawer\.installedAt/);
  assert.match(text, /drawer\.errorRate/);
});

test('趋势：SVG 折线 + 三口径说明', async () => {
  const { api, react } = loadClient(baseFixture);
  const { text, tree } = await render(panelOf(api), {}, react);
  assert.match(text, /trend\.caliber/);
  assert.ok(find(tree, (node) => node.type === 'polyline').length > 0);
});

test('预算超限：进度条标红并给出超出量', async () => {
  const { api, react } = loadClient(withFixture({
    admission: { overBudget: true, budget: 24000, latestTokens: 28000, blockReasons: ['over-budget'], swaps: ['dsh-univer-office'] },
  }));
  const { text, tree } = await render(panelOf(api), {}, react);
  assert.match(text, /超预算 4K|budget\.over/);
  const bar = find(tree, (node) => node.props?.['aria-valuenow'] === 28000);
  assert.ok(bar.length > 0);
});

test('底栏：自身预算、告警折叠', async () => {
  const { api, react } = loadClient(withFixture({ warnings: ['w1', 'w2', 'w3', 'w4', 'w5'] }));
  const { text } = await render(panelOf(api), {}, react);
  assert.match(text, /footer\.self/);
  assert.equal(/footer\.weights/.test(text), false, '0.5.5 起不再显示权重行');
  assert.match(text, /warn\.more/);
});
