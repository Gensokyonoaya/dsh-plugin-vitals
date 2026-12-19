import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../../bundle/client.js', import.meta.url), 'utf8');

/**
 * 极简 React：hooks 按「组件类型」隔离槽位（真正的 hooks 语义），
 * 因此点击导致子树结构变化后，其它组件的 state 不会串位。
 */
function createReact() {
  const store = new Map();
  const stack = [];
  let effects = [];
  let pendingCleanups = [];
  let dirty = false;

  const frame = () => {
    const type = stack[stack.length - 1];
    if (!store.has(type)) store.set(type, { slots: [], cursor: 0, cleanups: {} });
    return store.get(type);
  };

  const react = {
    createElement: (type, props, ...children) => ({
      type,
      props: props ?? {},
      children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false),
    }),
    useState(init) {
      const slot = frame();
      const index = slot.cursor++;
      if (!(index in slot.slots)) slot.slots[index] = typeof init === 'function' ? init() : init;
      return [slot.slots[index], (next) => {
        slot.slots[index] = typeof next === 'function' ? next(slot.slots[index]) : next;
        dirty = true;
      }];
    },
    useEffect(fn, deps) {
      const slot = frame();
      const index = slot.cursor++;
      const key = `e${index}`;
      const previous = slot.slots[key];
      const changed = deps === undefined || previous === undefined || previous.length !== deps.length || previous.some((v, i) => !Object.is(v, deps[i]));
      slot.slots[key] = deps === undefined ? null : [...deps];
      if (changed) {
        if (typeof slot.cleanups[key] === 'function') pendingCleanups.push({ fn: slot.cleanups[key], slot, key });
        effects.push({ fn, slot, key });
      }
    },
    useCallback(fn) { frame().cursor += 1; return fn; },
    useMemo(fn) { frame().cursor += 1; return fn(); },
    useRef(init) {
      const slot = frame();
      const index = slot.cursor++;
      if (!(index in slot.slots)) slot.slots[index] = { current: init };
      return slot.slots[index];
    },
    _begin() {
      for (const entry of store.values()) entry.cursor = 0;
      effects = [];
      pendingCleanups = [];
      dirty = false;
      stack.length = 0;
    },
    _cleanups() { return pendingCleanups; },
    _store() { return store; },
    _invoke(type, props) {
      stack.push(type);
      try {
        return type(props);
      } finally {
        stack.pop();
      }
    },
    _effects() { return effects; },
    _dirty() { return dirty; },
  };
  return react;
}

export function loadClient(fixture, options = {}) {
  let mod = null;
  const react = createReact();
  const makeResponse = (payload) => {
    if (payload instanceof Error) throw payload;
    if (payload && payload.__status) {
      return {
        ok: false,
        status: payload.__status,
        json: async () => payload.__body ?? { error: 'error' },
      };
    }
    return { ok: true, status: 200, json: async () => payload };
  };
  const intervals = [];
  const sandbox = {
    window: { __ModuleLoader__: { load: (m) => { mod = m; } } },
    // 客户端 fetch 带 180s 超时定时器；loading 用例的 fetch 永不 resolve，unref 避免钉子户挂住进程。
    setTimeout: (fn, ms, ...args) => {
      const timer = setTimeout(fn, ms, ...args);
      timer.unref?.();
      return timer;
    },
    clearTimeout, console, AbortController,
    // 客户端用 setInterval 轮询扫描进度；测试里 unref，避免一个渲染把进程挂住。
    // 回调另存一份，测试用 tick() 手动触发一次轮询，不依赖真实 3 秒。
    setInterval: (fn, ms, ...args) => {
      intervals.push(fn);
      const timer = setInterval(fn, ms, ...args);
      timer.unref?.();
      return timer;
    },
    clearInterval,
    navigator: {
      clipboard: {
        writeText: options.clipboardFails
          ? async () => { throw new Error('clipboard denied'); }
          : async () => {},
      },
    },
    fetch: async () => makeResponse(typeof fixture === 'function' ? fixture() : fixture),
  };
  vm.runInContext(source, vm.createContext(sandbox), { filename: 'client.js' });
  assert.ok(mod, 'client.js 必须通过 __ModuleLoader__.load 注册模块');
  const api = mod.factory((id) => {
    if (id === 'react') return react;
    throw new Error(`client 不得 require 其它模块：${id}`);
  });
  return {
    mod,
    api,
    react,
    /** 手动触发一次扫描轮询（最近注册的 setInterval 回调）。 */
    tick: async () => {
      const fn = intervals[intervals.length - 1];
      if (fn) await fn();
    },
  };
}

export function slotsOf(api) {
  const slots = [];
  const ctx = {
    slots: { inject: (_name, fn) => fn(), register: (spec, comp) => slots.push({ spec, comp }) },
    locale: { register: () => {}, bind: () => (key) => key },
    effect: (fn) => fn(),
  };
  api.apply(ctx);
  return slots;
}

/** 捕获客户端注册的真实词典，供文案类断言用（沙箱默认 t 返回 key 本身）。 */
export function localeOf(api) {
  let dict = null;
  const ctx = {
    slots: { inject: () => {}, register: () => {} },
    locale: { register: (_ns, value) => { dict = value; }, bind: () => (key) => key },
    effect: (fn) => fn(),
  };
  api.apply(ctx);
  return dict;
}

export function zhT(api) {
  const dict = localeOf(api);
  return (key) => dict?.zh?.[key] ?? key;
}

export function panelOf(api) {
  return slotsOf(api).find((slot) => slot.spec.name === 'main').comp;
}

function walk(node, visit, out) {
  if (node === null || node === undefined || node === false) return out;
  if (Array.isArray(node)) {
    node.forEach((child) => walk(child, visit, out));
    return out;
  }
  if (typeof node !== 'object') return out;
  if (visit) visit(node, out);
  if (typeof node.type === 'function') walk(INVOKER.current(node), visit, out);
  walk(node.children, visit, out);
  return out;
}

/** 由 render 注入：把元素渲染成子树（按组件类型分配 hooks 槽位）。 */
const INVOKER = { current: null };

/**
 * 把函数组件展开成纯元素树（只在一次 _begin 之后调用，保证 hooks 槽位顺序与渲染一致）。
 * text()/find() 之后只处理展开后的树，不再触发组件调用——否则中途调用会打乱游标，
 * 让 useState 读到错的槽位（曾导致抽屉内容“消失”的假象）。
 */
function inflate(node) {
  if (node === null || node === undefined || node === false) return null;
  if (Array.isArray(node)) return node.map(inflate).filter((child) => child !== null);
  if (typeof node !== 'object') return node;
  const expanded = typeof node.type === 'function' ? inflate(INVOKER.current(node)) : null;
  const own = { type: expanded ? expanded.type : node.type, props: node.props, children: node.children.map(inflate).filter((child) => child !== null) };
  if (expanded) {
    own.children = [...(Array.isArray(expanded) ? expanded : [expanded]), ...own.children].filter((child) => child !== null);
    return expanded && !Array.isArray(expanded) && own.children.length === 0 ? expanded : own;
  }
  return own;
}

export function text(node) {
  const out = [];
  if (node === null || node === undefined || node === false) return out;
  if (Array.isArray(node)) { node.forEach((child) => out.push(...text(child))); return out; }
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (typeof node !== 'object') return out;
  if (typeof node.type === 'function') out.push(...text(INVOKER.current(node)));
  out.push(...text(node.children));
  return out;
}

export function find(node, predicate) {
  const out = [];
  walk(node, (element, acc) => { if (predicate(element)) acc.push(element); }, out);
  return out;
}

/** 卸载：调用所有已注册 effect 的 cleanup（避免测试残留定时器）。 */
export function cleanupAll(react) {
  if (!react?._store) return;
  for (const entry of react._store().values()) {
    for (const [key, cleanup] of Object.entries(entry.cleanups ?? {})) {
      if (typeof cleanup === 'function') {
        try { cleanup(); } catch { /* ignore */ }
      }
      entry.cleanups[key] = null;
    }
  }
}

/** 渲染到稳定：fetch → setState → 重渲染；最多 8 轮。 */
export async function render(comp, props, react) {
  INVOKER.current = (element) => react._invoke(element.type, element.props);
  let tree = null;
  for (let pass = 0; pass < 8; pass += 1) {
    react._begin();
    tree = react._invoke(comp, { t: (key) => key, ...(props ?? {}) });
    for (const cleanup of react._cleanups()) {
      try { cleanup.fn(); } catch { /* 旧 effect 的清理失败不该影响本轮渲染 */ }
      cleanup.slot.cleanups[cleanup.key] = null;
    }
    for (const effect of react._effects()) {
      try {
        const cleanup = effect.fn();
        effect.slot.cleanups[effect.key] = typeof cleanup === 'function' ? cleanup : null;
      } catch { /* 忽略 effect 异常 */ }
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (!react._dirty()) break;
  }
  react._begin();
  const flat = inflate(tree);
  return { tree: flat, text: text(flat).join(' ') };
}

/** 点击匹配的元素后重渲染（用于抽屉/折叠等交互）。 */
export async function clickAndRender(comp, predicate, react, props) {
  const first = await render(comp, props ?? {}, react);
  const target = find(first.tree, (element) => predicate(element) && typeof element.props.onClick === 'function')[0];
  assert.ok(target, '没找到可点击的目标');
  target.props.onClick();
  return render(comp, props ?? {}, react);
}

export const baseFixture = {
  generatedAt: '2026-11-23T00:00:00.000Z',
  windowDays: 30,
  profile: { name: 'desktop' },
  weights: { security: 25, benefit: 30, cost: 25, reliability: 10, maintenance: 10 },
  admission: { overBudget: false, budget: 24000, latestTokens: 19559, blockReasons: [], swaps: [] },
  selfBudget: { toolTokens: 378, clientBytes: 25131 },
  totals: {
    plugins: 26, enabled: 25, tools: 84, toolTokens: 18700, headerTokens: 30676, headerTokensRaw: 61093,
    staticTokens: 591, userSkillTokens: 894, calls: 3398, grades: { A: 11, B: 11, C: 3, D: 1 },
  },
  unattributed: { tools: 0, tokens: 0, prefix: '' },
  plugins: [
    {
      name: 'dsh-ops', version: '0.5.5', grade: 'A', score: 82.7, enabled: true, tokens: 5200, toolCount: 18,
      calls: 2894, errorRate: 0.004, dims: { security: 88, benefit: 94, cost: 50, reliability: 100, maintenance: 100 },
      benefitDetail: { perTool: 97, active: 91, activeDays: 17, toolCount: 18 },
      capability: { level: 'high', label: '高（可联网 + 可读写/执行）' },
      gradeGate: null, staticTokens: 0, verdicts: [], updateAvailable: false, latest: '0.5.5',
      installedAt: '2026-11-14T00:00:00.000Z', installedAtSource: 'package-mtime',
      hint: { disable: 'plugin_manager set_plugin enabled=false target=include:dsh-ops', uninstall: 'plugin_manager remove_bundle target=dsh-ops', prompt: '请用 plugin_ops explain dsh-ops', record: 'plugin_ops action=record kind=decision plugin=dsh-ops value=keep note=<为什么保留>' },
    },
    {
      name: 'dsh-univer-office', version: '0.5.1', grade: 'D', score: 47.5, enabled: true, tokens: 0, toolCount: 0,
      calls: 0, errorRate: 0, dims: { security: 30, benefit: 20, cost: 100, reliability: 100, maintenance: 100 },
      benefitDetail: null, capability: { level: 'low', label: '低（无外部能力）' },
      gradeGate: null, staticTokens: 0, verdicts: ['DECIDED'], updateAvailable: false, latest: '0.5.1',
      installedAt: '2026-11-10T00:00:00.000Z', installedAtSource: 'operations.jsonl',
      hint: { disable: '', uninstall: 'plugin_manager remove_bundle target=dsh-univer-office', prompt: '请用 plugin_ops explain dsh-univer-office', record: 'plugin_ops action=record kind=decision plugin=dsh-univer-office value=keep note=<为什么保留>' },
    },
  ],
  history: [
    { at: '2026-11-21T15:18:51Z', toolTokens: 18000 },
    { at: '2026-11-22T10:43:52Z', toolTokens: 18700 },
  ],
  todo: [{ name: 'dsh-univer-office', grade: 'D', calls: 0, codes: ['DECIDED'] }],
  staleWatchlist: [],
  warnings: [],
  refused: null,
  persisted: true,
  degradation: null,
  scan: { running: false, aborted: false },
};
