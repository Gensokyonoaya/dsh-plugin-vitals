/**
 * HTTP 表面：GET /api/plugin-vitals/state —— 只给面板读的只读快照。
 *
 * 宿主 webServer 不做鉴权（route owner 自查），所以这里必须自己校验：
 * - 有 connection 服务：`requestRejection(req)` / `admit(req)` 的 `rejection` 存在即拒绝（403/401）；
 * - 没有 connection 服务（老宿主/测试环境）：fail-closed 返回 503，绝不裸奔出数据。
 * 注意 `admit()` 拒绝时返回的是 `{ rejection }` 对象（truthy），不能只看真假。
 */
import { ensureState, readScanProgress, startBackgroundScan } from '../app/runtime.js';
import { readHistory, cadenceOf, staleWatchlist, todoSection } from '../domain/history.js';
import { configFor } from '../app/runtime.js';
import { hintFor } from '../domain/format.js';

const PATH = '/api/plugin-vitals/state';
// 0.5.0 改名后的旧路径别名：共用同一鉴权入口，响应头标 deprecation，下一版下线。
const LEGACY_PATH = '/api/plugin-butler/state';

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(payload);
}

function rejectionOf(connection, request) {
  if (typeof connection.requestRejection === 'function') return connection.requestRejection(request);
  const admission = typeof connection.admit === 'function' ? connection.admit(request) : undefined;
  return admission !== null && typeof admission === 'object' && 'rejection' in admission ? admission.rejection : undefined;
}

export function panelView(state, history, scan, staleNames, todoRows = []) {
  return {
    generatedAt: state.generatedAt,
    profile: state.profile,
    windowDays: state.windowDays,
    totals: {
      plugins: state.totals?.plugins ?? 0,
      enabled: state.totals?.enabled ?? 0,
      tools: state.totals?.tools ?? 0,
      latestTokens: state.totals?.latestTokens ?? 0,
      headerTokens: state.totals?.headerTokens ?? 0,
      calls: state.totals?.calls ?? 0,
      staticTokens: state.totals?.staticTokens ?? 0,
      byHealth: state.totals?.byHealth ?? {},
      bySrm: state.totals?.bySrm ?? {},
    },
    forms: state.forms ?? null,
    self: state.self,
    plugins: state.plugins.map((plugin) => ({
      name: plugin.name,
      version: plugin.version,
      enabled: plugin.enabled,
      essential: plugin.essential,
      tokens: plugin.tokens,
      toolCount: plugin.toolCount,
      calls: plugin.calls,
      errorRate: plugin.errorRate,
      dims: {
        security: plugin.dims.security.value,
        benefit: plugin.dims.benefit.value,
        cost: plugin.dims.cost.value,
        reliability: plugin.dims.reliability.value,
        maintenance: plugin.dims.maintenance.value,
      },
      benefitDetail:
        plugin.dims.benefit.notApplicable === true
          ? null
          : {
              perTool: plugin.dims.benefit.perToolScore,
              active: plugin.dims.benefit.activeScore,
              activeDays: plugin.dims.benefit.activeDays ?? 0,
              toolCount: plugin.dims.benefit.toolCount,
            },
      capability: plugin.capability ?? null,
      staticTokens: plugin.staticTokens ?? 0,
      skills: plugin.skills ?? { count: 0, catalogChars: 0, bodyBytes: 0 },
      verdicts: plugin.verdicts,
      form: plugin.form ?? 'execution',
      formSource: plugin.formSource ?? 'inferred',
      srm: plugin.srm ?? 'routine',
      lensScore: plugin.lensScore ?? null,
      spike: plugin.spike ?? null,
      lensDetail: plugin.lensDetail ?? null,
      clientBytes: plugin.clientBytes ?? 0,
      peerRank: plugin.peerRank ?? null,
      peerCount: plugin.peerCount ?? null,
      peerPercentile: plugin.peerPercentile ?? null,
      health: plugin.health ?? 'healthy',
      updateAvailable: plugin.updateAvailable,
      latest: plugin.latest,
      hint: hintFor(plugin),
      installedAt: plugin.installedAt ?? null,
      installedAtSource: plugin.installedAtSource ?? null,
    })),
    sources: state.sources,
    warnings: state.warnings.slice(0, 20),
    admission: state.admission ?? null,
    budget: state.admission?.budget ?? 0,
    selfBudget: state.selfBudget ?? null,
    refused: state.refused ?? null,
    persisted: state.persisted !== false,
    scan: scan ?? null,
    staleWatchlist: staleNames ?? [],
    todo: todoRows ?? [],
    cadence: state.cadence ?? null,
    headerTokensRaw: state.totals?.headerTokensRaw ?? 0,
    unattributed: state.totals?.unattributed ?? { tools: 0, tokens: 0, prefix: '' },
    degradation: state.degradation ?? null,
    history: (history?.entries ?? []).slice(-12).map((entry) => ({
      at: entry.at,
      toolTokens: entry.totals?.toolTokens ?? 0,
      latestTokens: entry.totals?.latestTokens ?? 0,
      headerTokens: entry.totals?.headerTokens ?? 0,
      calls: entry.totals?.calls ?? 0,
    })),
  };
}

export function registerRoutes(sctx, runtime) {
  const register = sctx?.webServer?.register;
  if (typeof register !== 'function') {
    runtime.logger.warn('[plugin-vitals] webServer 服务不可用，跳过面板路由');
    return;
  }
  const handlerFor = (deprecated) => async (request, response) => {
      if (deprecated) response.setHeader('deprecation', 'true');
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        sendJson(response, 405, { error: 'method not allowed' });
        return;
      }
      const ctx = runtime.ctx;
      const connection = typeof ctx?.get === 'function' ? ctx.get('connection') : undefined;
      if (connection === undefined || connection === null) {
        sendJson(response, 503, { error: 'connection service unavailable' });
        return;
      }
      try {
        const rejection = rejectionOf(connection, request);
        if (rejection !== undefined && rejection !== null) {
          sendJson(response, typeof rejection === 'number' ? rejection : 401, { error: rejection === 403 ? 'forbidden' : 'unauthorized' });
          return;
        }
      } catch {
        sendJson(response, 401, { error: 'unauthorized' });
        return;
      }
      try {
        const url = new URL(request.url ?? PATH, 'http://localhost');
        const force = url.searchParams.get('force') === '1';
        // 面板点「重新采集」不能等 90 秒：开后台扫描，本次响应带旧的快照 + 进度，下次轮询就是新结果。
        if (force) startBackgroundScan(runtime, { force: true });
        const state = await ensureState(runtime, { force: false });
        const history = await readHistory(runtime);
        const scan = await readScanProgress(runtime);
        const config = await configFor(runtime);
        const months = config.history?.staleMonths ?? 2;
        const staleNames = staleWatchlist(history, months);
        const todoRows = todoSection(history, months);
        state.cadence = cadenceOf(history, config);
        sendJson(response, 200, panelView(state, history, scan, staleNames, todoRows));
      } catch (error) {
        sendJson(response, 500, { error: error instanceof Error ? error.message : String(error) });
      }
  };
  for (const [routePath, deprecated] of [[PATH, false], [LEGACY_PATH, true]]) {
    const disposable = register.call(sctx.webServer, { kind: 'exact', path: routePath, handler: handlerFor(deprecated) });
    if (typeof disposable === 'function') runtime.disposers.push(disposable);
  }
}
