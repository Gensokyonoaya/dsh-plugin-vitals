/**
 * 插件运行时：把「路径 / 配置 / 缓存 / 单飞」收在一处，表面层只调 runtime。
 */
import path from 'node:path';
import fs from 'node:fs';
import * as store from '../persist/store.js';
import { buildPaths, resolveHome, resolveProfile, migrateLegacyStorage } from '../persist/paths.js';
import { configStamp, loadConfig } from '../persist/overrides.js';
import { collectAll } from '../ingest/collectors/index.js';
import { appendDaily, closePeriod } from '../domain/history.js';

export { closePeriod };
import { buildState } from '../domain/score.js';

export function createRuntime(ctx, entryConfig) {
  const overrides = entryConfig ?? {};
  const home = typeof overrides.home === 'string' && overrides.home !== '' ? overrides.home : resolveHome(ctx);
  const resolved = resolveProfile(ctx, home);
  const profile = {
    name: typeof overrides.profile === 'string' && overrides.profile !== '' ? overrides.profile : resolved.name,
    dir: resolved.dir,
    patchPath: resolved.patchPath,
  };
  if (typeof overrides.profile === 'string' && overrides.profile !== '' && overrides.profile !== resolved.name) {
    profile.dir = path.join(home, 'profiles', overrides.profile);
    profile.patchPath = path.join(profile.dir, 'cordis.patch.yml');
  }
  const paths = buildPaths(home, profile.name);
  // 改名迁移：旧 storages/plugin-butler/ 的配置与缓存复制一份到新目录（只复制、不删旧目录）。
  const legacyMigrated = migrateLegacyStorage(home, paths.storage);
  const runtime = {
    ctx,
    entryConfig,
    home,
    profileName: profile.name,
    profileDir: profile.dir,
    patchPath: profile.patchPath,
    profilePackage: path.join(profile.dir, 'package.json'),
    paths,
    legacyMigrated,
    logger: ctx?.logger ?? console,
    config: null,
    state: null,
    inflight: null,
  };
  // 端口注入：ingest/domain 只认 runtime.io 与 runtime.configOf，不 import persist/app。
  runtime.io = store;
  runtime.configOf = () => configFor(runtime);
  return runtime;
}

export async function configFor(runtime) {
  const stamp = configStamp(runtime.paths);
  if (runtime.config !== null && runtime.configStamp === stamp) return runtime.config;
  const loaded = await loadConfig(runtime.paths);
  runtime.config = loaded.config;
  runtime.configStamp = stamp;
  runtime.configWarnings = loaded.warnings;
  return runtime.config;
}

export function statePath(runtime) {
  return runtime.paths.state;
}

/**
 * 落盘 + 降级：storage 不可写（只读挂载、权限、父路径是文件）时不让整次扫描失败，
 * 而是把结果留在内存里并标记 persisted:false —— 面板/工具仍能看，但会明确告诉用户「没存下来」。
 */
async function persistState(runtime, state) {
  state.persisted = true;
  try {
    await store.writeJson(statePath(runtime), state);
  } catch (error) {
    runtime.readonly = true;
    state.persisted = false;
    state.warnings = [...(state.warnings ?? []), `storage 不可写（${error instanceof Error ? error.message : String(error)}），本次结果只存在于内存`];
  }
  runtime.state = state;
  if (state.persisted) await appendDaily(runtime, state).catch(() => undefined);
}

/** 改名迁移提示：只在新目录缺文件、真的复制过时出现。 */
function noteMigration(runtime, state) {
  const copied = runtime.legacyMigrated ?? [];
  if (copied.length === 0) return;
  state.warnings = [...(state.warnings ?? []), `已从旧版 storages/plugin-butler/ 迁移 ${copied.join('、')}（旧目录保留未删）`];
}

/** 强制丢弃内存态（外部改过配置/数据后用）。 */
export function invalidate(runtime) {
  runtime.state = null;
  runtime.config = null;
}

/**
 * 取状态：优先内存 → 磁盘缓存（未过期）→ 重跑采集。
 * 单飞：并发调用共用同一次采集，避免面板与工具同时触发两遍 45MB 扫描。
 */
export async function ensureState(runtime, { force = false, maxAge, windowDays } = {}) {
  const config = await configFor(runtime);
  const limit = typeof maxAge === 'number' ? maxAge : config.stateMaxAgeMs;
  if (!force && windowDays === undefined && runtime.state !== null) return runtime.state;

  if (!force && windowDays === undefined) {
    const cached = await store.readJson(statePath(runtime), null);
    const age = cached?.generatedAt ? Date.now() - Date.parse(cached.generatedAt) : Number.POSITIVE_INFINITY;
    if (cached && Number.isFinite(age) && age < limit) {
      runtime.state = cached;
      return cached;
    }
  }

  if (runtime.inflight !== null && windowDays === undefined) return runtime.inflight;
  const job = (async () => {
    try {
      const bag = await collectAll(runtime, { force, windowDays });
      const state = await buildState(runtime, bag);
      noteMigration(runtime, state);
      // 历史只在标准窗口下写，避免一次 `days=7` 的临时查询把月度序列搅乱
      if (windowDays === undefined) await persistState(runtime, state);
      else runtime.state = state;
      return state;
    } finally {
      if (runtime.inflight === job) runtime.inflight = null;
    }
  })();
  if (windowDays === undefined) runtime.inflight = job;
  return job;
}

// ---------------------------------------------------------------------------
// 后台扫描：冷启动要 90 秒以上（trust-check），不能吊死在一次工具调用里。
// 工具/命令立即返回「已在后台扫描」，进度写 scan-progress.json，面板轮询读它。
// ---------------------------------------------------------------------------

function progressPath(runtime) {
  return path.join(runtime.paths.storage, 'scan-progress.json');
}

export async function readScanProgress(runtime) {
  const doc = await store.readJson(progressPath(runtime), null);
  if (doc === null) {
    return { running: false, aborted: false, done: 0, total: 0, current: null, startedAt: null, finishedAt: null };
  }
  const unfinished = doc.finishedAt === null || doc.finishedAt === undefined;
  // 宿主重启 / 被强杀：进度文件停在未完成，但里面的 pid 已经不是当前进程。
  // 不校验 pid 的话，面板会永远显示「扫描中」，用户也无法分辨是真在跑还是僵尸。
  const stalePid = unfinished && typeof doc.pid === 'number' && doc.pid !== process.pid;
  if (stalePid) {
    return { ...doc, running: false, aborted: true };
  }
  return { ...doc, running: unfinished, aborted: false };
}

export function startBackgroundScan(runtime, { windowDays, force = false } = {}) {
  if (runtime.scan !== null && runtime.scan !== undefined) {
    return { started: false, progress: runtime.scanProgress ?? null };
  }
  const startedAt = new Date().toISOString();
  const progress = {
    pid: process.pid,
    startedAt,
    finishedAt: null,
    total: 0,
    done: 0,
    current: null,
    error: null,
    windowDays: windowDays ?? null,
  };
  runtime.scanProgress = progress;
  const write = async (patch) => {
    Object.assign(progress, patch);
    runtime.scanProgress = progress;
    try {
      await store.writeJson(progressPath(runtime), progress);
    } catch {
      /* 进度文件写不进去不影响扫描本身 */
    }
  };
  void write({});

  // 节流：collector 可能高频回调，但进度文件不需要每秒写 10 次。
  let lastWrite = 0;
  const onProgress = (event) => {
    if (runtime.disposed === true) return;
    const now = Date.now();
    if (event.done !== true && now - lastWrite < 200) return;
    lastWrite = now;
    const patch = {
      total: event.total ?? progress.total,
      done: event.index ?? progress.done,
      current: event.id === null || event.id === undefined ? null : (event.detail ?? event.label ?? event.id),
    };
    if (event.done === true) patch.finishedAt = null; // 由收尾统一写
    void write(patch);
  };

  runtime.scan = (async () => {
    try {
      const bag = await collectAll(runtime, { force, windowDays, onProgress });
      if (runtime.disposed === true) return null;
      const state = await buildState(runtime, bag);
      noteMigration(runtime, state);
      if (windowDays === undefined) await persistState(runtime, state);
      else runtime.state = state;
      await write({ done: progress.total, current: null, finishedAt: new Date().toISOString() });
      return state;
    } catch (error) {
      await write({ error: error instanceof Error ? error.message : String(error), finishedAt: new Date().toISOString() });
      return null;
    } finally {
      runtime.scan = null;
    }
  })();
  return { started: true, progress };
}

export function disposeRuntime(runtime) {
  runtime.disposed = true;
}

function safeRealpath(value) {
  const resolved = path.resolve(value);
  const tail = [];
  let cur = resolved;
  for (;;) {
    try {
      const real = fs.realpathSync(cur);
      return tail.length > 0 ? path.join(real, ...tail.reverse()) : real;
    } catch (error) {
      if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) {
        const parent = path.dirname(cur);
        if (parent === cur) return resolved;
        tail.push(path.basename(cur));
        cur = parent;
        continue;
      }
      throw error;
    }
  }
}

function comparePath(value) {
  return process.platform === 'win32' ? value.toLowerCase() : value;
}

function isInside(root, target) {
  const relative = path.relative(comparePath(root), comparePath(target));
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * 报表另存路径守卫：默认只能写到 <storage>/reports/*.md；
 * 只有 config.report.allowExternalPaths 显式列出的绝对目录才可另存。
 * 用 path.relative 判断边界，并用 realpath 解开父目录符号链接。
 */
export function resolveReportOut(runtime, requested, config = runtime.config ?? {}) {
  const raw = String(requested ?? '').trim();
  if (raw === '') throw new Error('out 不能为空');
  if (!path.isAbsolute(raw)) throw new Error('out 必须是绝对路径');
  const target = path.resolve(raw);
  if (path.extname(target).toLowerCase() !== '.md') throw new Error('out 只允许 .md 文件');

  const defaultRoot = path.join(runtime.paths.storage, 'reports');
  const external = Array.isArray(config?.report?.allowExternalPaths) ? config.report.allowExternalPaths : [];
  const roots = [defaultRoot, ...external.filter((entry) => typeof entry === 'string' && entry.trim() !== '' && path.isAbsolute(entry))];
  const realTarget = safeRealpath(target);
  for (const root of roots) {
    const realRoot = safeRealpath(root);
    if (isInside(realRoot, realTarget)) return target;
  }
  throw new Error(`out 只能写到插件报告目录 ${defaultRoot} 内（可用 config.report.allowExternalPaths 显式白名单）`);
}

export { ensureDir, writeText } from '../persist/store.js';
