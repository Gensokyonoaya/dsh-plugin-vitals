/**
 * 参数表：把 defaults.json 里「会被解读成结论」的数字渲染成 Markdown。
 *
 * 目的不是文档好看，而是**防止文档与代码各说一套**：
 * docs/PARAMS.md 整篇由本脚本生成（文件头 + 包裹标记），selfcheck / CI 用 --check
 * 比对整篇，不一致就红。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BEGIN = '<!-- params:begin -->';
export const END = '<!-- params:end -->';
export const HEADER = `# 关键参数（自动生成）

> 本文件由 \`node build/params.mjs --write\` 从 \`bundle/defaults.json\` 生成，**请勿手改**。
> 想调数值就改 defaults.json 或用户 config.json，再重建本文件；CI 会校验两者一致。

DESIGN.md 讲「为什么这样定」，本文件只讲「现在是多少」——两者都被机器校验。
`;

/** 读取必填字段：缺失或类型不对就抛错，让生成失败而不是产出占位符。 */
function field(obj, pathExpr, label) {
  const parts = pathExpr.split('.');
  let cur = obj;
  for (const key of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') {
      throw new Error(`${label}：defaults.json 缺少 ${pathExpr}`);
    }
    cur = cur[key];
  }
  if (cur === undefined || cur === null) throw new Error(`${label}：defaults.json 缺少 ${pathExpr}`);
  return cur;
}

function entries(obj, pathExpr, label) {
  const value = field(obj, pathExpr, label);
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label}：${pathExpr} 应为对象`);
  return Object.entries(value);
}

/** 每一行都是「显示标签 + 从 defaults 取值」的函数；行表是本文件唯一真源，selfcheck 据此核行。 */
export const PARAM_ROWS = [
  {
    label: '安全分档',
    pick: (d) => `green ${field(d, 'security.green', '安全分档')} / yellow ${field(d, 'security.yellow', '安全分档')} / red ${field(d, 'security.red', '安全分档')} / 未测 ${field(d, 'security.unmeasured', '安全分档')} / 未核实红线 −${field(d, 'security.unverifiedRedLinePenalty', '安全分档')}`,
  },
  {
    label: '效益分档',
    pick: (d) => `未测 ${field(d, 'benefit.unmeasured', '效益分档')}，essential 下限 ${field(d, 'benefit.essentialFloor', '效益分档')}，窗口 ${field(d, 'benefit.windowDays', '效益分档')} 天`,
  },
  {
    label: '成本曲线',
    pick: (d) =>
      `软上限 ${field(d, 'cost.softLimit', '成本曲线')} / 硬上限 ${field(d, 'cost.hardLimit', '成本曲线')} / 软段扣 ${field(d, 'cost.softPenalty', '成本曲线')} 分；${field(d, 'cost.bytesPerToken', '成本曲线')} B/token；非 ASCII ${field(d, 'cost.nonAsciiTokensPerChar', '成本曲线')} token/码点`,
  },
  {
    label: '可靠性',
    pick: (d) =>
      `错误率线性，安装失败每次 −${field(d, 'reliability.installFailurePenalty', '可靠性')}，下限 ${field(d, 'reliability.floor', '可靠性')}，零调用未观测 ${field(d, 'reliability.unobserved', '可靠性')}`,
  },
  {
    label: '维护分档',
    pick: (d) => {
      const bands = field(d, 'maintenance.bands', '维护分档');
      if (!Array.isArray(bands) || bands.length === 0) throw new Error('维护分档：defaults.json 的 maintenance.bands 为空');
      const text = bands
        .map((b) => {
          if (!b || typeof b !== 'object') throw new Error('维护分档：maintenance.bands 项格式错误');
          const days = b.maxDays === null ? '更久' : `≤${b.maxDays}天`;
          return `${days} ${b.score}`;
        })
        .join(' / ');
      return `${text}；无源 ${field(d, 'maintenance.unmeasured', '维护分档')}；落后 ≥${field(d, 'maintenance.minorBehindThreshold', '维护分档')} minor −${field(d, 'maintenance.minorBehindPenalty', '维护分档')}`;
    },
  },
  {
    label: '宽限期',
    pick: (d) => {
      const v = 'verdicts';
      return `新装 ${field(d, `${v}.newPluginGraceDays`, '宽限期')} 天；闲置 ${field(d, `${v}.idleGraceDays`, '宽限期')} 天（≤${field(d, `${v}.idleMaxCalls`, '宽限期')} 次且 >${field(d, `${v}.idleMinTokens`, '宽限期')} token）；停用候选 ${field(d, `${v}.newPluginGraceDays`, '宽限期')} 天；停用分界 <${field(d, `${v}.disableMaxLens`, '宽限期')}，观察分界 <${field(d, `${v}.watchMaxLens`, '宽限期')}`;
    },
  },
  {
    label: '形态/组合阈值',
    pick: (d) =>
      `strategic 占比 ${field(d, 'tiers.strategicSpikePct', '形态/组合阈值')}%；leverage ≥${field(d, 'tiers.leverMinTokens', '形态/组合阈值')} token 且占工具面 ≥${field(d, 'tiers.leverTokenSharePct', '形态/组合阈值')}%；环比基线 ${field(d, 'tiers.baselineDays', '形态/组合阈值')} 天 / 下限 ${field(d, 'tiers.baselineMinTokens', '形态/组合阈值')} token / 报警 ${field(d, 'tiers.spikePct', '形态/组合阈值')}%；同组百分位 ≥${field(d, 'lenses.minPeers', '形态/组合阈值')}`,
  },
  {
    label: '软预算',
    pick: (d) => `${field(d, 'budget.latestTokens', '软预算')} token/请求`,
  },
  {
    label: '治理时钟',
    pick: (d) =>
      `冷却 ${field(d, 'history.cooldownDays', '治理时钟')} 天；period 保留 ${field(d, 'history.periodRetention', '治理时钟')} 条；连续观察 ${field(d, 'history.stalePeriods', '治理时钟')} 期进待办`,
  },
  {
    label: '缓存',
    pick: (d) =>
      `trust ${(field(d, 'caches.trustMaxAgeMs', '缓存') / 86400000)} 天 / market ${(field(d, 'caches.marketMaxAgeMs', '缓存') / 3600000)} 小时 / usage ${(field(d, 'caches.usageMaxAgeMs', '缓存') / 3600000)} 小时`,
  },
  {
    label: '会话扫描上限',
    pick: (d) => `${(field(d, 'sessions.maxFileBytes', '会话扫描上限') / 1048576)}MB / ${field(d, 'sessions.maxFiles', '会话扫描上限')} 文件`,
  },
  {
    label: 'trust 超时',
    pick: (d) =>
      `全量 ${(field(d, 'trust.timeoutMs', 'trust 超时') / 1000)}s；单包 ${(field(d, 'trust.perPackageTimeoutMs', 'trust 超时') / 1000)}s；并发 ${field(d, 'trust.concurrency', 'trust 超时')}`,
  },
];

/** 纯函数：给定 defaults 对象，返回 Markdown 表格（不含包裹标记）。 */
export function renderParams(defaults) {
  const lines = ['| 参数 | 取值 |', '| --- | --- |'];
  for (const row of PARAM_ROWS) {
    const value = String(row.pick(defaults) ?? '');
    lines.push(`| ${row.label} | ${value.replaceAll('|', '\\|')} |`);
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

/** 整篇 PARAMS.md 的内容（--check 与 --write 共用）。 */
export function renderParamsFile(defaults) {
  return `${HEADER}\n${wrapParams(defaults)}\n`;
}

const selfPath = fileURLToPath(import.meta.url);
const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(selfPath);

if (isMain) {
  const projectDir = path.resolve(path.dirname(selfPath), '..');
  const defaults = JSON.parse(fs.readFileSync(path.join(projectDir, 'bundle', 'defaults.json'), 'utf8'));
  let expected;
  try {
    expected = renderParamsFile(defaults);
  } catch (error) {
    console.error(`参数表生成失败：${error.message}`);
    process.exit(1);
  }
  const targetPath = path.join(projectDir, 'docs', 'PARAMS.md');
  const mode = process.argv.includes('--write') ? 'write' : 'check';
  if (mode === 'write') {
    fs.writeFileSync(targetPath, expected);
    console.log('已更新 docs/PARAMS.md');
  } else {
    const actual = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : null;
    if (actual === null) {
      console.error('缺少 docs/PARAMS.md：跑 node build/params.mjs --write 后提交');
      process.exit(1);
    }
    if (actual.trim() !== expected.trim()) {
      console.error('docs/PARAMS.md 与 defaults.json 不一致：跑 node build/params.mjs --write 后提交');
      process.exit(1);
    }
    console.log('参数表与 defaults.json 一致');
  }
}
