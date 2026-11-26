/**
 * 参数表：把 defaults.json 里「会被解读成结论」的数字渲染成 Markdown。
 *
 * 目的不是文档好看，而是**防止文档与代码各说一套**：
 * docs/DESIGN.md 里夹一段 <!-- params:begin --> … <!-- params:end -->，
 * selfcheck / CI 用 --check 比对，不一致就红。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BEGIN = '<!-- params:begin -->';
export const END = '<!-- params:end -->';

const rows = [
  ['评分权重', (d) => Object.entries(d.weights ?? {}).map(([k, v]) => `${k} ${v}`).join(' / ')],
  ['等级阈值', (d) => Object.entries(d.grades ?? {}).map(([k, v]) => `${k}≥${v}`).join(' / ')],
  ['安全分档', (d) => `green ${d.security?.green} / yellow ${d.security?.yellow} / red ${d.security?.red} / 未测 ${d.security?.unmeasured} / 未核实红线 −${d.security?.unverifiedRedLinePenalty}`],
  ['效益分档', (d) => `未测 ${d.benefit?.unmeasured}，essential 下限 ${d.benefit?.essentialFloor}，窗口 ${d.benefit?.windowDays} 天`],
  ['成本曲线', (d) => `软上限 ${d.cost?.softLimit} / 硬上限 ${d.cost?.hardLimit} / 软段扣 ${d.cost?.softPenalty} 分；${d.cost?.bytesPerToken} B/token；高频下限 ${d.cost?.callsFloor?.minCalls} 次→${d.cost?.callsFloor?.floor} 分`],
  ['可靠性', (d) => `错误率线性，安装失败每次 −${d.reliability?.installFailurePenalty}，下限 ${d.reliability?.floor ?? 40}`],
  ['维护分档', (d) => (d.maintenance?.bands ?? []).map((b) => `≤${b.maxDays}天 ${b.score}`).join(' / ') + `；无源 ${d.maintenance?.unmeasured}；落后 ≥${d.maintenance?.minorBehindThreshold} minor −${d.maintenance?.minorBehindPenalty}`],
  ['宽限期', (d) => `新装 ${d.verdicts?.newPluginGraceDays} 天；闲置 ${d.verdicts?.idleGraceDays} 天（≤${d.verdicts?.idleMaxCalls} 次且 >${d.verdicts?.idleMinTokens} token）；停用候选 ${d.verdicts?.newPluginGraceDays} 天`],
  ['形态/组合阈值', (d) => `strategic 占比 ${d.tiers?.strategicSpikePct}%；leverage ≥${d.tiers?.leverMinTokens} token；环比基线 ${d.tiers?.baselineDays} 天 / 下限 ${d.tiers?.baselineMinTokens} token / 报警 ${d.tiers?.spikePct}%；同组百分位 ≥${d.lenses?.minPeers}`],
  ['软预算', (d) => `${d.budget?.latestTokens} token/请求`],
  ['治理时钟', (d) => `冷却 ${d.history?.cooldownDays} 天；daily 保留 ${d.history?.dailyRetention ?? 120} 条；period 保留 ${d.history?.periodRetention} 条`],
  ['缓存', (d) => `trust ${(d.caches?.trustMaxAgeMs ?? 0) / 86400000} 天 / market ${(d.caches?.marketMaxAgeMs ?? 0) / 3600000} 小时 / usage ${(d.caches?.usageMaxAgeMs ?? 0) / 3600000} 小时`],
  ['会话扫描上限', (d) => `${(d.sessions?.maxFileBytes ?? 0) / 1048576}MB / ${d.sessions?.maxFiles} 文件`],
  ['trust 超时', (d) => `全量 ${(d.trust?.timeoutMs ?? 0) / 1000}s；单包 ${(d.trust?.perPackageTimeoutMs ?? 0) / 1000}s；并发 ${d.trust?.concurrency}`],
];

/** 纯函数：给定 defaults 对象，返回 Markdown 表格（不含包裹标记）。 */
export function renderParams(defaults) {
  const lines = ['| 参数 | 取值 |', '| --- | --- |'];
  for (const [label, pick] of rows) {
    let value = '';
    try {
      value = String(pick(defaults) ?? '');
    } catch {
      value = '（读取失败）';
    }
    lines.push(`| ${label} | ${value.replaceAll('|', '\\|')} |`);
  }
  return lines.join('\n');
}

export function wrapParams(defaults) {
  return `${BEGIN}\n${renderParams(defaults)}\n${END}`;
}

export function replaceParams(markdown, defaults) {
  const begin = markdown.indexOf(BEGIN);
  const end = markdown.indexOf(END);
  if (begin === -1 || end === -1 || end < begin) return null;
  return `${markdown.slice(0, begin)}${wrapParams(defaults)}${markdown.slice(end + END.length)}`;
}

const selfPath = fileURLToPath(import.meta.url);
const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(selfPath);

if (isMain) {
  const projectDir = path.resolve(path.dirname(selfPath), '..');
  const defaults = JSON.parse(fs.readFileSync(path.join(projectDir, 'bundle', 'defaults.json'), 'utf8'));
  const designPath = path.join(projectDir, 'docs', 'DESIGN.md');
  const design = fs.readFileSync(designPath, 'utf8');
  const mode = process.argv.includes('--write') ? 'write' : 'check';
  if (mode === 'write') {
    const next = replaceParams(design, defaults);
    if (next === null) {
      console.error('DESIGN.md 缺少 params 标记');
      process.exit(1);
    }
    fs.writeFileSync(designPath, next);
    console.log('已更新 docs/DESIGN.md 的参数表');
  } else {
    const expected = renderParams(defaults);
    const m = design.match(new RegExp(`${BEGIN}\\n([\\s\\S]*?)\\n${END}`));
    if (m === null) {
      console.error('DESIGN.md 缺少 <!-- params:begin --> / <!-- params:end --> 标记');
      process.exit(1);
    }
    if (m[1].trim() !== expected.trim()) {
      console.error('参数表与 defaults.json 不一致：跑 node build/params.mjs --write 后提交');
      process.exit(1);
    }
    console.log('参数表与 defaults.json 一致');
  }
}
