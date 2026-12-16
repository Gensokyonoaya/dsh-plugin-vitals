import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const file = new URL('../bundle/client.js', import.meta.url);
const source = fs.readFileSync(file, 'utf8');

/** 极简 React：让 Panel 真的跑一遍 hooks、effects 与 setState 重渲染。 */
function createReact() {
  let slots = [];
  let cursor = 0;
  let dirty = false;
  let effects = [];
  let effectCursor = 0;
  const react = {
    createElement: (type, props, ...children) => ({
      type,
      props: props ?? {},
      children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false),
    }),
    useState(init) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof init === 'function' ? init() : init;
      return [slots[i], (next) => {
        slots[i] = typeof next === 'function' ? next(slots[i]) : next;
        dirty = true;
      }];
    },
    useEffect(fn) { effects.push(fn); },
    useCallback(fn) { cursor++; return fn; },
    useMemo(fn) { cursor++; return fn(); },
    useRef(init) { cursor++; return { current: init }; },
    // 测试内部用
    _begin() { cursor = 0; dirty = false; effects = []; effectCursor = 0; },
    _effects() { return effects.slice(effectCursor); },
    _consumed() { effectCursor = effects.length; },
    _dirty() { return dirty; },
  };
  return react;
}

function loadClient(fixture) {
  let mod = null;
  const react = createReact();
  const sandbox = {
    window: { __ModuleLoader__: { load: (m) => { mod = m; } } },
    setTimeout, clearTimeout, console, AbortController,
    fetch: async (url) => ({ ok: true, status: 200, json: async () => (typeof fixture === 'function' ? fixture(url) : fixture) }),
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(source, ctx, { filename: 'client.js' });
  assert.ok(mod, 'client.js 必须通过 window.__ModuleLoader__.load 注册模块');
  const api = mod.factory((id) => {
    if (id === 'react') return react;
    throw new Error(`client 不得 require 其它模块：${id}`);
  });
  return { mod, api, react };
}

function registrations(api) {
  const slots = [];
  const locales = [];
  const ctx = {
    slots: { inject: (_name, fn) => fn(), register: (spec, comp) => slots.push({ spec, comp }) },
    locale: { register: (ns, dict) => locales.push({ ns, dict }), bind: () => (key) => key },
    effect: (fn) => fn(),
  };
  api.apply(ctx);
  return { slots, locales };
}

function collectText(node, out = []) {
  if (node === null || node === undefined || node === false) return out;
  if (Array.isArray(node)) { node.forEach((child) => collectText(child, out)); return out; }
  if (typeof node === 'string' || typeof node === 'number') { out.push(String(node)); return out; }
  if (typeof node === 'object') {
    if (typeof node.type === 'function') collectText(node.type(node.props), out);
    collectText(node.children, out);
  }
  return out;
}

const fixture = {
  generatedAt: '2026-11-22T10:43:52.819Z',
  windowDays: 30,
  profile: { name: 'desktop' },
  totals: {
    plugins: 26, enabled: 25, tools: 84, toolTokens: 18700, headerTokens: 30676,
    staticTokens: 591, userSkillTokens: 894, calls: 3398, grades: { A: 11, B: 11, C: 3, D: 1 },
  },
  plugins: [
    { name: 'dsh-ops', grade: 'A', score: 82.7, tokens: 5200, calls: 2894, enabled: true },
    { name: 'dsh-univer-office', grade: 'D', score: 74.4, tokens: 0, calls: 0, enabled: true, gradeGate: 'security' },
  ],
  history: [
    { at: '2026-11-21T15:18:51Z', toolTokens: 18000 },
    { at: '2026-11-22T10:43:52Z', toolTokens: 18700 },
  ],
  warnings: [],
  scan: { running: false, aborted: false },
};

test('模块 id 是包名，只注入 slots/locale，只 require("react")', () => {
  const { mod, api } = loadClient(fixture);
  assert.equal(mod.id, 'dsh-plugin-vitals');
  assert.deepEqual([...api.inject].sort(), ['locale', 'slots']);
  const { slots } = registrations(api);
  assert.deepEqual(slots.map((s) => s.spec.name).sort(), ['main', 'sidebar.panellist']);
});

test('侧栏图标与主面板同 id（面板进不去的那次事故的护栏）', () => {
  const { api } = loadClient(fixture);
  const { slots, locales } = registrations(api);
  const sidebar = slots.find((s) => s.spec.name === 'sidebar.panellist');
  const main = slots.find((s) => s.spec.name === 'main');
  assert.equal(sidebar.spec.id, 'plugin-vitals');
  assert.equal(sidebar.spec.order, 25);
  assert.equal(main.spec.key, 'plugin-vitals');
  assert.equal(locales.length, 1);
  const { dict } = locales[0];
  assert.deepEqual(Object.keys(dict.zh).sort(), Object.keys(dict.en).sort());
  for (const [key, value] of Object.entries(dict.zh)) assert.ok(value && value !== key, `zh 缺 ${key}`);
});

test('主面板首屏渲染出标题与刷新按钮（data 未到位也不能抛错）', () => {
  const { api, react } = loadClient({ ...fixture, plugins: [], totals: {}, history: [] });
  const { slots } = registrations(api);
  const main = slots.find((s) => s.spec.name === 'main');
  react._begin();
  const text = collectText(main.comp({ t: (key) => key })).join(' ');
  assert.match(text, /panel\.title/);
  assert.match(text, /action\.refresh/);
});

test('主面板加载完数据后渲染概览/评分表/趋势/建议四块', async () => {
  const { api, react } = loadClient(fixture);
  const { slots } = registrations(api);
  const main = slots.find((s) => s.spec.name === 'main');
  let text = '';
  let hasSparkline = false;
  const scan = (node) => {
    if (node === null || node === undefined || node === false) return;
    if (Array.isArray(node)) { node.forEach(scan); return; }
    if (typeof node !== 'object') return;
    if (node.type === 'polyline' || (node.props && typeof node.props.points === 'string')) hasSparkline = true;
    if (typeof node.type === 'function') scan(node.type(node.props));
    scan(node.children);
  };
  for (let pass = 0; pass < 4; pass += 1) {
    react._begin();
    const tree = main.comp({ t: (key) => key });
    text = collectText(tree).join(' ');
    scan(tree);
    for (const effect of react._effects()) effect();
    react._consumed();
    if (!react._dirty()) break;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  assert.match(text, /table\.title/);
  assert.match(text, /dsh-ops/);
  assert.match(text, /dsh-univer-office/);
  assert.match(text, /trend\.summary/);
  assert.ok(hasSparkline, '趋势图必须是 SVG 折线（字符火花线只有两三个点，肉眼看不见）');
  assert.match(text, /advice\.title/);
});
