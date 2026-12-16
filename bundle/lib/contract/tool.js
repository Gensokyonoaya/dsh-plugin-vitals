/**
 * 工具表面：唯一的入口工具 plugin_ops。
 *
 * 一个工具 + action 分发（官方 user-actions 指南：相关操作共享一个工具），
 * 好处是首轮 prompt 只多一份 schema；每种 action 的输出都走 core/format 收口。
 */
import path from 'node:path';
import { ensureState, configFor, readScanProgress, startBackgroundScan, closePeriod, ensureDir, writeText, resolveReportOut } from '../app/runtime.js';
import { readHistory, cadenceOf } from '../domain/history.js';
import { scanText, statusText, costText, usageText, marketText, verdictText, explainText, reportMarkdown } from '../domain/format.js';
import { staleWatchlist, todoSection } from '../domain/history.js';
import { RECORD_KINDS, recordText } from './record.js';

const ACTIONS = ['status', 'scan', 'evaluate', 'cost', 'usage', 'market', 'report', 'explain', 'verdict', 'record'];

const DESCRIPTION = `插件运营助手：只读统计与建议，外加一条写私有账本的 record。
action=status 概览；scan/evaluate 体检表（默认后台扫描并立刻返回进度，加 wait:true 阻塞等结果；force 重算状态缓存，refresh 重跑静态扫描与市场查询）；cost 每请求工具面开销；usage 近 N 天调用；market 版本落后；verdict 分组建议；explain 单个插件成因（需 plugin）；report 写月度 Markdown 到 storages/plugin-vitals/reports（可加 out=绝对路径 另存，默认限制在该报告目录 *.md；外部目录需在 config.report.allowExternalPaths 显式白名单）；record 写决策/人工安全分/形态标注（kind+plugin+value，security_override 需 note）。`;

/** 历史里连续两期「观察/停用」且零调用的插件；读不到历史就跳过。 */
async function attachStale(runtime, state) {
  try {
    const doc = await readHistory(runtime);
    const config = await configFor(runtime);
    const months = config.history?.staleMonths ?? 2;
    const names = staleWatchlist(doc, months);
    if (names.length > 0) state.staleWatchlist = names;
    // 月报第一章节用的待办数据：连续两期未处置 + 最近一次建议码，要求二选一（停用/豁免）。
    const todo = todoSection(doc, months);
    if (todo.length > 0) state.todo = todo;
    // 结账倒计时（专家 Q19）：工具内提示，不做定时任务。一次 report = 一次结账。
    state.cadence = cadenceOf(doc, config);
  } catch {
    // 历史只是加分项，坏了不影响主流程
  }
  return state;
}

function topN(args, fallback = 20) {
  const raw = Number(args?.limit);
  if (!Number.isFinite(raw) || raw <= 0) return fallback;
  return Math.min(Math.floor(raw), 200);
}

export function registerTool(sctx, runtime) {
  const register = sctx?.tools?.register;
  if (typeof register !== 'function') {
    runtime.logger.warn('[plugin-vitals] tools 服务不可用，跳过工具注册');
    return;
  }
  const definition = {
    name: 'plugin_ops',
    description: DESCRIPTION,
    parameters: {
      action: { type: 'string', enum: ACTIONS, description: '要执行的查询类型' },
      profile: { type: 'string', description: '目标 profile 名（默认当前 profile）' },
      days: { type: 'number', description: '统计窗口天数（默认取配置 30）' },
      plugin: { type: 'string', description: 'explain 用的插件名；record 时必填' },
      kind: { type: 'string', enum: RECORD_KINDS, description: 'record 的类型：决策/人工安全分/形态标注' },
      value: { type: 'string', description: 'record 的值：decision=disable|keep，security_override=0–100，classify=form:xxx|srm:xxx' },
      note: { type: 'string', description: 'record 的理由（security_override 必填）' },
      limit: { type: 'number', description: '列表截断条数（默认 20，最大 200）' },
      force: { type: 'boolean', description: '忽略状态缓存重新计算（默认 6 小时内复用 state.json）' },
      refresh: { type: 'boolean', description: '强制重跑内容型采集：trust-check 静态扫描（约 90s）与市场查询（约 8s）' },
      wait: { type: 'boolean', description: 'scan/evaluate 阻塞等扫描完成（默认后台扫描、立即返回进度）' },
      out: { type: 'string', description: 'report 的另存路径（绝对路径 + .md；默认只能写到 storages/plugin-vitals/reports 内，外部目录需 config.report.allowExternalPaths 白名单）' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string' },
          text: { type: 'string' },
          generatedAt: { type: 'string' },
        },
        required: ['action', 'text'],
      },
      render(_args, value) {
        return [{ type: 'text', text: value.text }];
      },
    },
    async execute(args) {
      const action = ACTIONS.includes(args?.action) ? args.action : 'status';
      const force = args?.force === true;
      // force 只影响「状态缓存」；refresh 才重跑昂贵的内容型采集（trust CLI / 市场网络）。
      const refresh = args?.refresh === true;
      runtime.refreshTrust = refresh;
      runtime.refreshMarket = refresh;
      const windowDays = typeof args?.days === 'number' && args.days > 0 ? Math.min(366, Math.floor(args.days)) : undefined;

      // 冷启动要跑 trust-check（~90s），不能占着工具调用不放：
      // scan/evaluate 默认开后台扫描并立刻返回进度，wait:true 才阻塞等结果。
      if ((action === 'scan' || action === 'evaluate') && args?.wait !== true) {
        const launched = startBackgroundScan(runtime, { windowDays, force });
        // 进度文件的首次写入是异步的，刚启动时直接读文件会读到上一轮的 finishedAt，故优先用返回值。
        const progress = launched.progress ?? await readScanProgress(runtime);
        const scanning = launched.started === true || progress.running === true || progress.finishedAt === null;
        const text = scanning
          ? `已在后台扫描 ${progress.done ?? 0}/${progress.total || '?'}${progress.current ? `（${progress.current}）` : ''}。进度写 scan-progress.json；完成后 status/cost 立即反映新结果，也可加 wait:true 阻塞等待。`
          : `上次扫描已结束（${progress.finishedAt ?? '未知时间'}）${progress.error ? `，错误：${progress.error}` : ''}。需要重扫加 force:true。`;
        return { action, text, generatedAt: new Date().toISOString() };
      }

      const state = await attachStale(runtime, await ensureState(runtime, { force, windowDays }));
      if (action === 'record') return { action, text: await recordText(runtime, state, args), generatedAt: new Date().toISOString() };
      const limit = topN(args);
      let text;
      switch (action) {
        case 'status':
          text = statusText(state, await readScanProgress(runtime));
          break;
        case 'cost':
          text = costText(state, limit);
          break;
        case 'usage':
          text = usageText(state, limit);
          break;
        case 'market':
          text = marketText(state, limit);
          break;
        case 'verdict':
          text = verdictText(state, limit);
          break;
        case 'explain':
          if (typeof args?.plugin !== 'string' || args.plugin === '') {
            text = 'explain 需要 plugin 参数，例如 {"action":"explain","plugin":"dsh-ops"}';
            break;
          }
          text = explainText(state, args.plugin);
          break;
        case 'report': {
          const month = new Date().toISOString().slice(0, 7);
          await ensureDir(runtime.paths.reports);
          const file = path.join(runtime.paths.reports, `${month}.md`);
          const markdown = reportMarkdown(state);
          await writeText(file, markdown);
          // 月报 = 治理结账事件：写报告的同时把本月记为 period（第三轮：'连续两期' 只锚定结账）。
          await closePeriod(runtime, state).catch(() => undefined);
          text = `已写入月报：${file}`;
          if (typeof args?.out === 'string' && args.out.trim() !== '') {
            let out;
            try {
              out = resolveReportOut(runtime, args.out, await configFor(runtime));
            } catch (error) {
              text += `\n另存失败：${error.message}`;
              break;
            }
            await ensureDir(path.dirname(out));
            await writeText(out, markdown);
            text += `\n另存：${out}`;
          }
          text += `\n\n${statusText(state)}`;
          break;
        }
        case 'scan':
        case 'evaluate':
        default:
          text = scanText(state, limit);
          break;
      }
      if (typeof args?.profile === 'string' && args.profile !== '' && args.profile !== runtime.profileName) {
        text = `（0.1 只读当前 profile「${runtime.profileName}」，忽略 profile=${args.profile}）\n${text}`;
      }
      return { action, text, generatedAt: state.generatedAt };
    },
  };
  const disposable = register.call(sctx.tools, definition);
  if (typeof disposable === 'function') runtime.disposers.push(disposable);
}
