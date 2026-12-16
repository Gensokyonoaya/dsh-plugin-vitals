/**
 * 会话日志采集：工具调用次数、失败次数、最近使用时间、每个工具的 schema 体积。
 *
 * 事实依据（本机实测）：$DSH_HOME/sessions/**\/session.v4.jsonl.zstd 是**多帧 zstd**，
 * zlib.zstdDecompressSync 只解第一帧，必须按魔数 28 B5 2F FD（LE 读作 0xfd2fb528）分帧逐帧解。
 *
 * 增量：按文件 mtime+size 缓存到 usage-cache.json，未改动就只读缓存，不重解 45MB。
 */
import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';

// 已知记录类型：只要出现其中之一，就说明日志格式是可读的（纯聊天窗口没有任何 tool/call 也算可读）。
const KNOWN_TYPES = new Set([
  'session',
  'turn/start',
  'step/start',
  'user/message',
  'assistant/message',
  'tool/call',
  'tool/result',
  'request/header',
  'request/context',
  'step/end',
  'turn/end',
]);
import { io } from './io.js';
import { estimateTokens } from '../../domain/tokens.js';

const ZSTD_MAGIC = 0xfd2fb528; // 0x28 0xb5 0x2f 0xfd 的小端读数
const CACHE_VERSION = 6; // 6：工具 schema 改为按码点估算 token（中文不再低估）

export function splitFrames(buffer) {
  const ranges = [];
  let start = -1;
  for (let i = 0; i + 4 <= buffer.length; ) {
    if (buffer.readUInt32LE(i) === ZSTD_MAGIC) {
      if (start >= 0) ranges.push([start, i]);
      start = i;
      i += 4;
    } else i += 1;
  }
  if (start >= 0) ranges.push([start, buffer.length]);
  return ranges;
}

function bump(map, key, delta = 1) {
  map[key] = (map[key] ?? 0) + delta;
}

/** 解析单个会话文件 → 扁平事实（不含文件级包装，便于合并）。 */
export function parseSessionFile(file, limits, cutoffMs = 0, costConfig = {}) {
  const stat = fs.statSync(file);
  if (stat.size > limits.maxFileBytes) return { skipped: `too-large:${stat.size}` };
  const buffer = fs.readFileSync(file);
  const fact = {
    calls: {},
    recent: {},
    errors: {},
    lastCall: {},
    toolBytes: {},
    toolTokens: {},
    headerAt: 0,
    headers: 0,
    headerBytes: 0,
    headerTokens: 0,
    maxHeaderTools: 0,
    latest: { at: 0, bytes: 0, tokens: 0, tools: 0 },
    // 活跃天数：当天只要出现过一次 tool/call 就算（专家裁定 Q3/Q4 —— 用「是否融入日常」替代「绝对调用量」）。
    activeDates: {},
    // 每个工具自己的活跃日期，用于把「活跃天数」摊到归属插件上。
    activeDatesByTool: {},
    callsTotal: 0,
    resultsTotal: 0,
    errorsTotal: 0,
    lines: 0,
    frames: 0,
    recordTypes: {},
  };
  // callId → 工具名 必须跨帧保留：真实日志里 call 与 result 常被切在不同帧，
  // 每帧新建 Map 会让一半以上的失败被记成 (unmapped)。
  const callNames = new Map();
  for (const [from, to] of splitFrames(buffer)) {
    fact.frames += 1;
    let text;
    try {
      text = zlib.zstdDecompressSync(buffer.subarray(from, to)).toString('utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n')) {
      if (line === '') continue;
      fact.lines += 1;
      // 隐私白名单：先用原文子串预筛类型，只对我们真的要的三类做 JSON.parse，
      // 其余记录（用户提问、助手回答、检索请求…）连解析都不做，正文不会进内存。
      const typeMatch = /"type":"([^"]+)"/.exec(line);
      const type = typeMatch === null ? '' : typeMatch[1];
      bump(fact.recordTypes, type === '' ? '(untyped)' : type);
      if (type !== 'tool/call' && type !== 'tool/result' && type !== 'request/header') continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }
      if (type === 'tool/call') {
        const name = String(record.data?.name ?? '');
        if (name === '') continue;
        callNames.set(record.data.callId, name);
        fact.callsTotal += 1;
        bump(fact.calls, name);
        if (record.time !== undefined && record.time !== null) {
          const timeMs = typeof record.time === 'number' ? record.time : Date.parse(String(record.time));
          if (Number.isFinite(timeMs)) {
            const iso = new Date(timeMs).toISOString();
            if (fact.lastCall[name] === undefined || fact.lastCall[name] < iso) fact.lastCall[name] = iso;
            if (cutoffMs > 0 && timeMs >= cutoffMs) {
              bump(fact.recent, name);
              // 用本地日期（不是 UTC）切分，避免东八区跨零点时把一天算成两天。
              const local = new Date(timeMs - new Date(timeMs).getTimezoneOffset() * 60000);
              const day = local.toISOString().slice(0, 10);
              fact.activeDates[day] = 1;
              (fact.activeDatesByTool[name] ??= {})[day] = 1;
            }
          }
        }
      } else if (type === 'tool/result') {
        fact.resultsTotal += 1;
        const message = record.data?.message ?? {};
        const name = callNames.get(message.toolCallId);
        // 只取前 400 字符判错：错误判据只需要开头，正文不进事实、不进缓存、不进报告。
        const head = String(message.content?.[0]?.text ?? '').slice(0, 400);
        const failed =
          message.isError === true || record.data?.error !== undefined || /^Error[\s:]/.test(head);
        if (failed) {
          fact.errorsTotal += 1;
          bump(fact.errors, name ?? '(unmapped)');
        }
      } else if (type === 'request/header') {
        const tools = record.data?.header?.tools;
        if (!Array.isArray(tools)) continue;
        fact.headers += 1;
        // 工具面按「窗口内每个工具的最大 schema 字节」聚合：
        // 单次最新请求会被子会话/窄 preset 采样影响（同一台机器能从 9.9K 跳到 19.4K），
        // 而工具 schema 只会在插件升级/停用时整体出现或消失，取窗口内最大值更稳定。
        const timeMs =
          typeof record.time === 'number'
            ? record.time
            : Number.isFinite(Date.parse(String(record.time)))
              ? Date.parse(String(record.time))
              : 0;
        if (timeMs > fact.headerAt) fact.headerAt = timeMs;
        const headerBytes = Buffer.byteLength(JSON.stringify(tools));
        if (headerBytes > fact.headerBytes) fact.headerBytes = headerBytes;
        const headerText = JSON.stringify(tools);
        const headerTokens = estimateTokens(headerText, costConfig);
        if (headerTokens > fact.headerTokens) fact.headerTokens = headerTokens;
        for (const tool of tools) {
          if (!tool?.name) continue;
          const toolText = JSON.stringify(tool);
          const bytes = Buffer.byteLength(toolText);
          if (bytes > (fact.toolBytes[tool.name] ?? 0)) fact.toolBytes[tool.name] = bytes;
          const tokens = estimateTokens(toolText, costConfig);
          if (tokens > (fact.toolTokens[tool.name] ?? 0)) fact.toolTokens[tool.name] = tokens;
        }
        if (tools.length > fact.maxHeaderTools) fact.maxHeaderTools = tools.length;
        // 另存「最近一次请求」的工具面，供 status 显示当前实际占用（窗口内最大值用于稳定排名）。
        if (timeMs >= (fact.latest?.at ?? 0)) fact.latest = { at: timeMs, bytes: headerBytes, tokens: headerTokens, tools: tools.length };
      }
    }
  }
  // 格式探针：文件里有内容却解析不出一次工具调用，说明宿主换了日志格式（或加密），
  // 此时「0 调用」不是事实而是采集失败 —— 必须在状态里明说，不能拿 0 去给插件打低分。
  if (fact.callsTotal === 0 && fact.lines > 0) fact.formatWarning = 'unrecognized-format';
  // 结构矛盾：有结果却没有调用 —— 说明 call 记录丢失/改名，不能当作「没有调用」。
  if (fact.callsTotal === 0 && fact.resultsTotal > 0) fact.formatWarning = 'missing-calls';
  return { stat: { mtimeMs: stat.mtimeMs, size: stat.size }, ...fact };
}

function mergeInto(target, fact) {
  for (const [key, value] of Object.entries(fact.calls ?? {})) bump(target.calls, key, value);
  for (const [key, value] of Object.entries(fact.recent ?? {})) bump(target.recent, key, value);
  for (const [key, value] of Object.entries(fact.errors ?? {})) bump(target.errors, key, value);
  for (const [key, value] of Object.entries(fact.recordTypes ?? {})) bump((target.recordTypes ??= {}), key, value);
  for (const [date] of Object.entries(fact.activeDates ?? {})) (target.activeDates ??= {})[date] = 1;
  for (const [tool, days] of Object.entries(fact.activeDatesByTool ?? {})) {
    const bucket = (target.activeDatesByTool ??= {})[tool] ??= {};
    for (const [date] of Object.entries(days)) bucket[date] = 1;
  }
  for (const [key, value] of Object.entries(fact.lastCall ?? {})) {
    if (!target.lastCall[key] || target.lastCall[key] < value) target.lastCall[key] = value;
  }
  target.headers += fact.headers ?? 0;
  // 跨会话合并同样取「每个工具的最大 schema 字节」，而不是整体覆盖成某一次请求。
  if ((fact.headerAt ?? 0) > (target.headerAt ?? 0)) target.headerAt = fact.headerAt ?? 0;
  if ((fact.headerBytes ?? 0) > (target.headerBytes ?? 0)) target.headerBytes = fact.headerBytes ?? 0;
  if ((fact.headerTokens ?? 0) > (target.headerTokens ?? 0)) target.headerTokens = fact.headerTokens ?? 0;
  for (const [name, bytes] of Object.entries(fact.toolBytes ?? {})) {
    if (bytes > (target.toolBytes[name] ?? 0)) target.toolBytes[name] = bytes;
  }
  for (const [name, tokens] of Object.entries(fact.toolTokens ?? {})) {
    if (tokens > (target.toolTokens[name] ?? 0)) target.toolTokens[name] = tokens;
  }
  target.maxHeaderTools = Math.max(target.maxHeaderTools ?? 0, fact.maxHeaderTools ?? 0);
  if ((fact.latest?.at ?? 0) >= (target.latest?.at ?? 0)) target.latest = fact.latest ?? { at: 0, bytes: 0, tokens: 0, tools: 0 };
  target.callsTotal += fact.callsTotal ?? 0;
  target.resultsTotal += fact.resultsTotal ?? 0;
  target.errorsTotal += fact.errorsTotal ?? 0;
  target.lines += fact.lines ?? 0;
  target.frames += fact.frames ?? 0;
}

export default {
  id: 'sessions',
  order: 20,
  label: { zh: '会话与用量', en: 'Sessions & usage' },

  async collect({ runtime, config, force, windowDays: windowOverride }) {
    const warnings = [];
    const limits = {
      maxFileBytes: config.sessions?.maxFileBytes ?? 67108864,
      maxFiles: config.sessions?.maxFiles ?? 400,
    };
    const files = (
      await io(runtime).listFiles(runtime.paths.sessions, (file) => file.endsWith('session.v4.jsonl.zstd'))
    ).slice(0, limits.maxFiles);
    if (files.length === 0) warnings.push('没有找到会话日志');

    const cachedDoc = force ? null : await io(runtime).readJson(runtime.paths.usageCache, null);
    const windowDays = windowOverride ?? config.benefit?.windowDays ?? 30;
    // CACHE_VERSION 提升即让旧缓存（例如早期「取最大 header」口径）整体失效。
    const tokenParams = `${config.cost?.bytesPerToken ?? 4.45}|${config.cost?.nonAsciiTokensPerChar ?? 1.25}`;
    const cacheValid =
      cachedDoc !== null &&
      cachedDoc.windowDays === windowDays &&
      cachedDoc.cacheVersion === CACHE_VERSION &&
      cachedDoc.tokenParams === tokenParams;
    const cache = cacheValid ? (cachedDoc.files ?? {}) : {};
    const filesCache = {};
    const totals = {
      calls: {},
      recent: {},
      errors: {},
      lastCall: {},
      toolBytes: {},
      toolTokens: {},
      headerAt: 0,
      headers: 0,
      headerBytes: 0,
      headerTokens: 0,
      callsTotal: 0,
      resultsTotal: 0,
      errorsTotal: 0,
      lines: 0,
      frames: 0,
      filesScanned: 0,
      filesFromCache: 0,
      sessions: 0,
      maxHeaderTools: 0,
      latest: { at: 0, bytes: 0, tokens: 0, tools: 0 },
      recordTypes: {},
    };
    const cutoffMs = Date.now() - windowDays * 86400000;
    // 过期清理（专家 Q13）：超过 90 天没写过的会话文件不必再进缓存——
    // 它不可能包含窗口内的调用，留着只会让 usage-cache.json 越滚越大。
    const staleMs = 90 * 86400000;
    let pruned = 0;

    for (const file of files) {
      const key = path.relative(runtime.paths.sessions, file);
      const cached = cache[key];
      const stat = { mtimeMs: io(runtime).mtimeMs(file), size: fs.statSync(file).size };
      if (stat.mtimeMs !== null && Date.now() - stat.mtimeMs > staleMs) {
        pruned += 1;
        continue;
      }
      let fact = cached;
      if (!cached || cached.stat?.mtimeMs !== stat.mtimeMs || cached.stat?.size !== stat.size) {
        try {
          fact = parseSessionFile(file, limits, cutoffMs, config.cost);
          totals.filesScanned += 1;
        } catch (error) {
          warnings.push(`${key}: ${error instanceof Error ? error.message : String(error)}`);
          continue;
        }
      } else {
        totals.filesFromCache += 1;
      }
      if (fact?.skipped) continue;
      filesCache[key] = fact;
      totals.sessions += 1;
      mergeInto(totals, fact);
    }

    if (pruned > 0) warnings.push(`${pruned} 个超过 90 天的会话文件已跳过，不再进缓存`);

    if (totals.filesScanned > 0 || pruned > 0) {
      await io(runtime).writeJson(runtime.paths.usageCache, {
        version: 1,
        cacheVersion: CACHE_VERSION,
        tokenParams,
        windowDays,
        savedAt: new Date().toISOString(),
        files: filesCache,
      });
    }

    const toolCount = Object.keys(totals.toolBytes).length;
    const recordTypes = {};
    for (const [type, count] of Object.entries(totals.recordTypes ?? {})) recordTypes[type] = count;
    // 格式指纹（专家 D3）：只留类型名与计数，不存任何正文。
    // 判「拒绝出分」的条件只有两条，避免把纯聊天窗口误判成格式坏了：
    //   1) 有行却一个已知类型都没有 —— 宿主真的换了日志格式；
    //   2) 有 tool/result 却没有 tool/call —— 结构矛盾（call 记录丢失或改名）。
    const known = Object.keys(recordTypes).filter((type) => KNOWN_TYPES.has(type));
    const unreadable = totals.lines > 0 && known.length === 0;
    const contradictory = totals.callsTotal === 0 && totals.resultsTotal > 0;
    const refused = unreadable || contradictory;
    const degradation = refused
      ? {
          sessions: unreadable ? 'unrecognized-format' : 'missing-calls',
          message: unreadable
            ? `会话日志可读 ${totals.lines} 行，但没有识别出任何已知记录类型（宿主日志格式可能已变化），本期不出总分。`
            : `会话日志有 ${totals.resultsTotal} 条 tool/result 却没有 tool/call，结构不一致，本期不出总分。`,
        }
      : null;
    return {
      facts: {
        sessions: totals.sessions,
        filesScanned: totals.filesScanned,
        filesFromCache: totals.filesFromCache,
        headers: totals.headers,
        headerBytes: totals.headerBytes,
        headerTokens: totals.headerTokens,
        maxHeaderTools: toolCount,
        callsTotal: totals.callsTotal,
        resultsTotal: totals.resultsTotal,
        errorsTotal: totals.errorsTotal,
        callsByTool: totals.calls,
        callsRecentByTool: totals.recent,
        windowDays,
        errorsByTool: totals.errors,
        lastCallByTool: totals.lastCall,
        toolBytes: totals.toolBytes,
        toolTokens: totals.toolTokens,
        latest: totals.latest,
        lines: totals.lines,
        frames: totals.frames,
        recordTypes,
        format: { types: Object.keys(recordTypes).sort(), calls: totals.callsTotal, results: totals.resultsTotal, files: totals.filesScanned, refused },
        activeDays: Object.keys(totals.activeDates ?? {}).length,
        activeDatesByTool: totals.activeDatesByTool,
        degradation,
      },
      warnings: refused ? [...warnings, '会话日志格式异常，本期不出总分（见 state.refused）'] : warnings,
    };
  },
};
