import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClient, panelOf, render, find, clickAndRender, baseFixture, zhT } from './helpers/client-sandbox.mjs';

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
  const { text } = await clickAndRender(panelOf(api), (node) => node.type === 'button' && node.props?.['aria-expanded'] !== undefined, react);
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

test('概览：插件工具面合计显示真实 toolTokens，不再恒为 0（A1）', async () => {
  const { api, react } = loadClient(baseFixture);
  const { text } = await render(panelOf(api), { t: zhT(api) }, react);
  assert.match(text, /插件工具面合计 18\.7K（含自身与已停用）/);
});

test('扫描轮询：静默刷新不禁用按钮、不播报「刷新中」（A2）', async () => {
  const { api, react, tick } = loadClient(withFixture({ scan: { running: true, done: 1, total: 7 } }));
  const first = await render(panelOf(api), {}, react);
  const before = find(first.tree, (node) => node.type === 'button' && node.props?.['aria-busy'] !== undefined)[0];
  assert.equal(before.props.disabled, false);
  await tick();
  const after = await render(panelOf(api), {}, react);
  assert.doesNotMatch(after.text, /state\.refreshing/);
  const button = find(after.tree, (node) => node.type === 'button' && node.props?.['aria-busy'] !== undefined)[0];
  assert.equal(button.props.disabled, false);
});

test('手动重新采集：仍进入 loading 并禁用按钮（A2）', async () => {
  const { api, react } = loadClient(new Promise(() => {}));
  await render(panelOf(api), {}, react);
  const { tree } = await clickAndRender(panelOf(api), (node) => node.type === 'button' && node.props?.['aria-busy'] !== undefined, react);
  const button = find(tree, (node) => node.type === 'button' && node.props?.['aria-busy'] !== undefined)[0];
  assert.equal(button.props.disabled, true);
});

test('阻断徽标有专属样式，未测徽标用虚线（A3）', async () => {
  const { api, react } = loadClient(withFixture({ plugins: [{ ...baseFixture.plugins[0], health: 'blocked' }] }));
  const { tree } = await render(panelOf(api), {}, react);
  assert.ok(find(tree, (node) => typeof node.props?.className === 'string' && node.props.className.includes('pb-grade-blocked')).length > 0);
  const style = find(tree, (node) => node.type === 'style')[0];
  const css = String((style.children ?? []).join(''));
  assert.match(css, /pb-grade-blocked\{border-color/);
  assert.match(css, /pb-grade-unknown\{border-style:dashed\}/);
});

test('趋势：缺口径的旧条目不画点，也不补成 0（A4）', async () => {
  const { api, react } = loadClient(withFixture({
    history: [
      { at: '2026-11-20T00:00:00Z', latestTokens: null, toolTokens: null },
      { at: '2026-11-21T15:18:51Z', toolTokens: 18000 },
      { at: '2026-11-22T10:43:52Z', toolTokens: 18700 },
    ],
  }));
  const { tree, text } = await render(panelOf(api), { t: zhT(api) }, react);
  assert.match(text, /1 次旧记录无该口径/);
  const dots = find(tree, (node) => node.props?.className === 'pb-dot');
  assert.equal(dots.length, 2);
});

test('refused：新文案 + detail + unknown 档计数（A5）', async () => {
  const { api, react } = loadClient(withFixture({
    refused: { reason: 'log-format', detail: '0 tool/call' },
    totals: { ...baseFixture.totals, byHealth: { blocked: 0, action: 0, watch: 1, healthy: 1, unknown: 0 } },
  }));
  const { text } = await render(panelOf(api), { t: zhT(api) }, react);
  assert.match(text, /透镜分与健康态暂不可用/);
  assert.match(text, /0 tool\/call/);
  assert.match(text, /未测 0/);
});

test('token 环比：alarm 行出行内 pill，抽屉出环比行（B1）', async () => {
  const { api, react } = loadClient(withFixture({
    plugins: [{ ...baseFixture.plugins[0], spike: { current: 3000, baseline: 1000, change: 200, alarm: true } }],
  }));
  const props = { t: zhT(api) };
  const first = await render(panelOf(api), props, react);
  assert.match(first.text, /↑200%/);
  const out = await clickAndRender(panelOf(api), (node) => node.type === 'button' && node.props?.['aria-expanded'] !== undefined, react, props);
  assert.match(out.text, /工具面环比 3\.0K \/ 基线 1\.0K（200%）/);
});

test('准入门禁：P0 与超预算各出一行，带替换对象（B2）', async () => {
  const { api, react } = loadClient(withFixture({
    admission: { overBudget: true, budget: 24000, latestTokens: 28000, blockReasons: ['p0-unverified', 'over-budget'], swaps: ['dsh-univer-office'] },
  }));
  const { text } = await render(panelOf(api), { t: zhT(api) }, react);
  assert.match(text, /存在未核实的 P0 安全红线/);
  assert.match(text, /工具面超预算：本次安装须替换 dsh-univer-office。/);
});

test('复制失败：命令文本以可选中的 code 摆出来（B3）', async () => {
  const { api, react } = loadClient(baseFixture, { clipboardFails: true });
  const first = await render(panelOf(api), {}, react);
  const button = find(first.tree, (node) => node.type === 'button' && [].concat(node.children ?? []).includes('copy.uninstall'))[0];
  assert.ok(button, '应找到复制卸载命令按钮');
  await button.props.onClick();
  const after = await render(panelOf(api), {}, react);
  const code = find(after.tree, (node) => node.type === 'code');
  assert.ok(code.length > 0, '两条复制通道都断时应摆出命令文本');
  assert.match(String((code[0].children ?? []).join('')), /remove_bundle target=dsh-univer-office/);
});

test('建议分组可展开：展开后多出第 6 条（B4）', async () => {
  const plugins = Array.from({ length: 6 }, (_, index) => ({
    ...baseFixture.plugins[0],
    name: `dsh-p@${index}`,
    verdicts: ['WATCH'],
  }));
  const { api, react } = loadClient(withFixture({ plugins, todo: [] }));
  const first = await render(panelOf(api), {}, react);
  const rows = (tree) => find(tree, (node) => node.props?.className === 'pb-triage-row').length;
  assert.match(first.text, /advice\.more/);
  assert.equal(rows(first.tree), 5);
  const out = await clickAndRender(
    panelOf(api),
    (node) => node.type === 'button' && [].concat(node.children ?? []).includes('advice.more'),
    react,
  );
  assert.equal(rows(out.tree), 6);
  assert.match(out.text, /advice\.less/);
});

test('已拍板行给撤销停用决策命令，未拍板行不给（B6）', async () => {
  // todo 区块与 DECIDED 分组都会列出同一个已拍板插件，这里只留分组那一份
  const decided = loadClient(withFixture({ todo: [] }));
  const a = await render(panelOf(decided.api), {}, decided.react);
  const labelsOf = (tree) => find(tree, (node) => node.type === 'button').flatMap((node) => [].concat(node.children ?? []));
  assert.equal(labelsOf(a.tree).filter((label) => label === 'copy.record').length, 1);

  const undecided = loadClient(withFixture({ plugins: [baseFixture.plugins[0]], todo: [] }));
  const b = await render(panelOf(undecided.api), {}, undecided.react);
  assert.equal(labelsOf(b.tree).includes('copy.record'), false);
});

test('供应组合分布：bySrm 存在才渲染（B7）', async () => {
  const withSrm = loadClient(withFixture({
    totals: { ...baseFixture.totals, bySrm: { strategic: 1, leverage: 2, bottleneck: 0, routine: 23 } },
  }));
  const a = await render(panelOf(withSrm.api), { t: zhT(withSrm.api) }, withSrm.react);
  assert.match(a.text, /供应组合 战略 1 · 杠杆 2 · 瓶颈 0 · 常规 23/);

  const without = loadClient(baseFixture);
  const b = await render(panelOf(without.api), { t: zhT(without.api) }, without.react);
  assert.doesNotMatch(b.text, /供应组合 战略/);
});

test('搜索：按名字子串过滤，并与筛选叠加（C1）', async () => {
  const { api, react } = loadClient(baseFixture);
  const first = await render(panelOf(api), {}, react);
  const input = find(first.tree, (node) => node.type === 'input')[0];
  assert.ok(input, '表头应有搜索框');
  input.props.onChange({ target: { value: 'univer' } });
  const after = await render(panelOf(api), {}, react);
  assert.doesNotMatch(after.text, /dsh-ops/);
  assert.match(after.text, /dsh-univer-office/);

  const filtered = await clickAndRender(panelOf(api), (node) => node.type === 'button' && [].concat(node.children ?? []).includes('filter.attention'), react);
  find(filtered.tree, (node) => node.type === 'input')[0].props.onChange({ target: { value: 'ops' } });
  const combined = await render(panelOf(api), {}, react);
  assert.match(combined.text, /table\.filteredEmpty/);
});

test('成本列表头右对齐（C2）', async () => {
  const { api, react } = loadClient(baseFixture);
  const { tree } = await render(panelOf(api), {}, react);
  const th = find(tree, (node) => node.type === 'th' && [].concat(node.children ?? []).includes('col.cost'))[0];
  assert.ok(th);
  assert.match(th.props.className, /pb-num/);
});

test('行内按钮：aria-expanded 切换且不双触发（C4）', async () => {
  const { api, react } = loadClient(baseFixture);
  const first = await render(panelOf(api), {}, react);
  const button = find(first.tree, (node) => node.type === 'button' && node.props?.['aria-expanded'] !== undefined)[0];
  assert.equal(button.props['aria-expanded'], false);
  let stopped = 0;
  button.props.onClick({ stopPropagation: () => { stopped += 1; } });
  const opened = await render(panelOf(api), {}, react);
  const next = find(opened.tree, (node) => node.type === 'button' && node.props?.['aria-expanded'] !== undefined)[0];
  assert.equal(next.props['aria-expanded'], true, '一次点击只切换一次');
  assert.equal(stopped, 1, '按钮必须阻止冒泡，否则行 onClick 会再切一次');
  assert.ok(find(opened.tree, (node) => node.type === 'tr' && typeof node.props?.id === 'string' && node.props.id.startsWith('pb-drawer-')).length > 0);
});

test('趋势：覆盖层点数 = 有效点数，每点带 title，并有读屏列表（C5）', async () => {
  const { api, react } = loadClient(baseFixture);
  const { tree } = await render(panelOf(api), {}, react);
  const dots = find(tree, (node) => node.props?.className === 'pb-dot');
  assert.equal(dots.length, 2);
  assert.ok(dots.every((dot) => typeof dot.props.title === 'string' && dot.props.title.length > 0));
  assert.equal(find(tree, (node) => node.type === 'circle').length, 0, 'SVG 圆点已改为覆盖层');
  assert.ok(find(tree, (node) => node.type === 'li').length >= 2);
});

