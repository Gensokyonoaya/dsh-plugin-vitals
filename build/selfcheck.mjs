// 独立自检：不依赖工作区 ws-check，也能在 CI / 干净 checkout 里跑。
// 用法：node build/selfcheck.mjs（在项目根或工作区根都行，自动定位项目目录）
// 被 build/check.mjs 复用：verify() 允许调用方注入 fail/warn/pass 与文件清单。
import fs from 'node:fs';
import { renderParamsFile, PARAM_ROWS } from './params.mjs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// 0.4.7：活文档收敛为三篇；01–09 已归档到 archive/2026-11/dsh-plugin-vitals-docs/
const REQUIRED_DOCS = ['DESIGN.md', 'OPS.md', 'PARAMS.md', 'ARCHIVE.md'];
const REQUIRED_DEFAULT_KEYS = [
  'security',
  'benefit',
  'cost',
  'reliability',
  'maintenance',
  'verdicts',
  'toolOwnership',
];

// 「没能执行检查」与「检查了但不通过」必须分开（0.4.7.1）：
// 执行环境拒绝启动子进程时（EPERM / EACCES / ERR_ACCESS_DENIED…），判 fail 会让提交闸门给出 30 条噪声并整体通过不了，
// 只能靠 --no-verify 绕过——那等于闸门失效；而真正的语法错误必须继续判 fail。
const SPAWN_DENIED_CODES = new Set(['EPERM', 'EACCES', 'ENOENT', 'ERR_ACCESS_DENIED']);

function isSpawnFailure(error) {
  if (SPAWN_DENIED_CODES.has(error?.code)) return true;
  const syscall = String(error?.syscall ?? '');
  return syscall.startsWith('spawn') || syscall.startsWith('exec');
}

/** 语法检查：可注入 execFile（测试用），返回值只用于断言。 */
export function checkJsSyntax({ files, projectDir, fail, warn, rel, execFile = execFileSync }) {
  const inProject = (file) => path.relative(projectDir, file).split(path.sep).join('/');
  const jsFiles = files.filter((f) => /\.(m?js)$/.test(f) && inProject(f).startsWith('bundle/'));
  let skipped = 0;
  let skipReason = '';
  let checked = 0;
  for (const file of jsFiles) {
    try {
      execFile(process.execPath, ['--check', file], { stdio: 'pipe' });
      checked += 1;
    } catch (error) {
      if (isSpawnFailure(error)) {
        skipped += 1;
        skipReason = error.code ?? String(error.message ?? '').slice(0, 40);
        continue;
      }
      const detail = (error.stderr?.toString() ?? error.message).split('\n').slice(0, 5).join(' ');
      fail(rel(file), `语法检查失败：${detail}`);
    }
  }
  if (skipped > 0) {
    // 同一原因只报一条，避免 30 条同义 warn 淹没真正的失败。
    warn(
      rel(path.join(projectDir, 'bundle')),
      `无法执行语法检查（${skipReason}）：执行环境拒绝启动子进程，已跳过 ${skipped} 个文件的 node --check（已检查 ${checked} 个）；请在可 spawn 的环境跑 node build/selfcheck.mjs`,
    );
  }
  return { checked, skipped };
}


/** 分层依赖方向：contract → app → {domain, ingest, persist}；domain 纯函数、persist 只写盘、ingest 只用注入的 cachePort。 */
const LAYERS = ['contract', 'app', 'domain', 'ingest', 'persist'];
const LAYER_ALLOWED = {
  domain: new Set(['domain']),
  persist: new Set(['persist']),
  ingest: new Set(['ingest', 'domain']),
  contract: new Set(['contract', 'domain', 'app']),
  app: new Set(LAYERS),
};

export function checkLayers({ projectDir, files, fail, pass, rel }) {
  const libDir = path.join(projectDir, 'bundle', 'lib');
  let checked = 0;
  for (const file of files) {
    const relPath = path.relative(projectDir, file).split(path.sep).join('/');
    if (!relPath.startsWith('bundle/lib/') || !/\.(m?js)$/.test(relPath)) continue;
    const layer = relPath.slice('bundle/lib/'.length).split('/')[0];
    const allowed = LAYER_ALLOWED[layer];
    if (!allowed) continue;
    checked += 1;
    const text = fs.readFileSync(file, 'utf8');
    const re = /(?:from\s+|import\()\s*['"](\.{1,2}\/[^'"]+)['"]/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const targetAbs = path.resolve(path.dirname(file), m[1]);
      const targetRel = path.relative(libDir, targetAbs).split(path.sep).join('/');
      const targetLayer = targetRel.split('/')[0];
      if (!LAYERS.includes(targetLayer)) continue;
      if (!allowed.has(targetLayer)) {
        fail(rel(file), `${layer} 层不得依赖 ${targetLayer} 层（${m[1]}），分层规则见 docs/DESIGN.md §2`);
      }
    }
  }
  if (checked > 0) pass(`分层依赖方向正确（${checked} 个文件）`);
}

export function verify({ projectDir, files, fail, warn, pass, read, exists, rel, execFile }) {
  const bundleDir = path.join(projectDir, 'bundle');
  if (!exists(bundleDir)) {
    fail(rel(bundleDir), '缺少 bundle/ 目录');
    return;
  }

  const pkgPath = path.join(bundleDir, 'package.json');
  if (!exists(pkgPath)) {
    fail(rel(pkgPath), '缺少 bundle/package.json');
  } else {
    let pkg = null;
    try {
      pkg = JSON.parse(read(pkgPath));
    } catch (error) {
      fail(rel(pkgPath), `package.json 不是合法 JSON：${error.message}`);
    }
    if (pkg) {
      if (pkg.name !== 'dsh-plugin-vitals') fail(rel(pkgPath), `包名应为 dsh-plugin-vitals，实际 ${pkg.name}`);
      if (!/^\d+\.\d+\.\d+$/.test(String(pkg.version ?? ''))) fail(rel(pkgPath), `version 不是 x.y.z：${pkg.version}`);
      if (pkg.dsh?.bundle?.patch !== './cordis.patch.yml') fail(rel(pkgPath), '缺少 dsh.bundle.patch 指向 cordis.patch.yml');
      if (pkg.dsh?.client?.platform !== 'web') fail(rel(pkgPath), '缺少 dsh.client.platform = web');
      if (!pkg.exports?.['./client']) fail(rel(pkgPath), '缺少 exports["./client"]');
      if (!pkg.exports?.['./icon']) fail(rel(pkgPath), '缺少 exports["./icon"]');
      for (const entry of pkg.files ?? []) {
        if (entry.includes('*')) continue;
        if (!exists(path.join(bundleDir, entry))) fail(rel(path.join(bundleDir, entry)), `package.json files 列了不存在的文件：${entry}`);
      }
      for (const required of ['cordis.patch.yml', 'defaults.json', 'icon.svg']) {
        if (!(pkg.files ?? []).includes(required)) fail(rel(pkgPath), `files 未包含 ${required}`);
      }
    }
  }

  const patchPath = path.join(bundleDir, 'cordis.patch.yml');
  if (exists(patchPath)) {
    const patch = read(patchPath);
    if (!/id:\s*plugin-vitals/.test(patch)) fail(rel(patchPath), 'patch 缺少 id: plugin-vitals');
    if (!/name:\s*dsh-plugin-vitals/.test(patch)) fail(rel(patchPath), 'patch 缺少 name: dsh-plugin-vitals');
  } else {
    fail(rel(patchPath), '缺少 cordis.patch.yml');
  }

  const defaultsPath = path.join(bundleDir, 'defaults.json');
  if (!exists(defaultsPath)) {
    fail(rel(defaultsPath), '缺少 defaults.json');
  } else {
    try {
      const defaults = JSON.parse(read(defaultsPath));
      for (const key of REQUIRED_DEFAULT_KEYS) {
        if (!(key in defaults)) fail(rel(defaultsPath), `defaults.json 缺少 ${key}`);
      }
      if (!Array.isArray(defaults.toolOwnership?.rules)) fail(rel(defaultsPath), 'toolOwnership.rules 必须是数组');
      if (String(defaults.selfPlugin ?? '') !== 'dsh-plugin-vitals') fail(rel(defaultsPath), 'selfPlugin 应为 dsh-plugin-vitals');
      // 个人安全背书只能放用户 config.json：defaults.json 随包分发，含个人豁免=供应链漏洞。
      const overrides = defaults.security?.overrides;
      if (overrides === undefined || overrides === null || Object.keys(overrides).length > 0) {
        fail(rel(defaultsPath), 'security.overrides 必须为空对象（个人回填写用户 config.json）');
      }
    } catch (error) {
      fail(rel(defaultsPath), `defaults.json 不是合法 JSON：${error.message}`);
    }
  }

  for (const locale of ['zh.json', 'en.json']) {
    const file = path.join(bundleDir, 'locale', locale);
    if (!exists(file)) {
      fail(rel(file), `缺少 locale/${locale}`);
      continue;
    }
    try {
      const data = JSON.parse(read(file));
      if (!data.meta?.title) fail(rel(file), `${locale} 缺少 meta.title`);
      if (!data.meta?.description) fail(rel(file), `${locale} 缺少 meta.description`);
      if (!data.meta?.detail) fail(rel(file), `${locale} 缺少 meta.detail`);
      else if (!exists(path.join(bundleDir, data.meta.detail))) fail(rel(file), `${locale} 的 meta.detail 指向不存在的文件`);
    } catch (error) {
      fail(rel(file), `${locale} 不是合法 JSON：${error.message}`);
    }
  }

  for (const file of ['docs/DETAIL.md', 'docs/DETAIL.zh.md', 'docs/preview.svg', 'icon.svg', 'skill/SKILL.md', 'README.md', 'LICENSE']) {
    const target = path.join(bundleDir, file);
    if (!exists(target)) fail(rel(target), `缺少 ${file}`);
  }
  for (const file of ['docs/DETAIL.md', 'docs/DETAIL.zh.md']) {
    const detail = path.join(bundleDir, file);
    if (!exists(detail)) continue;
    const lines = read(detail).split(/\r?\n/).filter((line) => line.trim() !== '');
    if (lines.length !== 1 || !/^!\[[^\]]+\]\(preview\.svg\)$/.test(lines[0].trim())) {
      fail(rel(detail), '详情文档必须恰好一行图片：![替代文本](preview.svg)');
    }
  }

  const inProject = (file) => path.relative(projectDir, file).split(path.sep).join('/');
  const syntax = checkJsSyntax({ files, projectDir, fail, warn, rel, execFile });
  // 只在实际跑过 --check 时才说「语法通过」；被环境拒绝时上面已发一条 warn。
  if (syntax.checked > 0) pass(`bundle JS 语法通过（${syntax.checked} 个文件）`);
  else if (syntax.skipped === 0) warn(rel(bundleDir), '未发现 bundle 内 JS 文件');
  checkLayers({ projectDir, files, fail, pass, rel });
  // 体积闸门：评分/渲染层先于 ws-check 的 20KB 红线报警，避免「能跑但一改就 warn」。
  const LIMITS = {
    // 0.5.1：score 增加了 SRM 分布与 token 环比（拆到 12KB 会破坏「一处编排」的可读性）
    'bundle/lib/domain/score.js': 14336,
    'bundle/lib/domain/format.js': 14336,
    'bundle/lib/domain/report.js': 8192,
    'bundle/lib/domain/tables.js': 6144,
    // 0.5.1：baselineTokens 与 signalsOf 的 tokens 落盘必须同文件，避免两套口径
    'bundle/lib/domain/history.js': 10240,
    'bundle/lib/ingest/collectors/sessions.js': 17408,
    'bundle/lib/ingest/collectors/trust.js': 12288,
    'bundle/lib/contract/tool.js': 10240,
    'bundle/client.js': 40960,
  };
  for (const [name, limit] of Object.entries(LIMITS)) {
    const file = path.join(projectDir, name);
    if (!exists(file)) continue;
    const size = fs.statSync(file).size;
    if (size > limit) fail(name, `${size} B 超过自定体积上限 ${limit} B：请继续拆分`);
    else if (size > limit * 0.98) warn(name, `${size} B 已接近自定上限 ${limit} B`);
  }

  // 客户端产物必须由 src/client 构建而来：首行 banner 记录源码摘要，避免「改了 src 忘构建」
  const clientPath = path.join(projectDir, 'bundle', 'client.js');
  if (exists(clientPath)) {
    const head = fs.readFileSync(clientPath, 'utf8').split('\n', 1)[0];
    if (!/^\/\* built from src\/client @ [0-9a-f]{16} /.test(head)) {
      fail('bundle/client.js', '缺少构建 banner：请运行 node build/client.mjs');
    } else {
      pass('client.js 由 src/client 构建（banner 在位）');
    }
    if (/console\.log\(/.test(fs.readFileSync(clientPath, 'utf8'))) warn('bundle/client.js', '产物里出现 console.log，检查 src/client');
  }
  for (const doc of REQUIRED_DOCS) {
    const file = path.join(projectDir, 'docs', doc);
    if (!exists(file) && exists(path.join(projectDir, 'bundle'))) {
      // 发布仓库里 docs/ 是项目文档；干净 checkout 缺文档只告警，不阻塞 CI 的代码自检
      warn(rel(file), `缺少 docs/${doc}`);
    }
  }

  // 参数表闸门：docs/PARAMS.md 整篇由 defaults.json 生成，比对整篇而非片段。
  // 单列一篇是为了让正文文档（DESIGN/OPS）不因参数表膨胀而超 15KB 线。
  const paramsDocPath = path.join(projectDir, 'docs', 'PARAMS.md');
  const paramsDefaults = path.join(projectDir, 'bundle', 'defaults.json');
  if (exists(paramsDocPath) && exists(paramsDefaults)) {
    let actual = null;
    let defaults = null;
    try {
      actual = fs.readFileSync(paramsDocPath, 'utf8');
      defaults = JSON.parse(fs.readFileSync(paramsDefaults, 'utf8'));
    } catch (error) {
      fail('docs/PARAMS.md', `参数表校验未执行：${error.message}`);
    }
    if (actual !== null && defaults !== null) {
      let expected = null;
      try {
        expected = renderParamsFile(defaults);
      } catch (error) {
        fail('docs/PARAMS.md', `参数表生成失败（不得产出占位符）：${error.message}`);
      }
      if (expected !== null) {
        const actualTrim = actual.trim();
        const expectedTrim = expected.trim();
        // 1) 整篇一致：生成物就是 defaults.json 的投影。
        if (actualTrim !== expectedTrim) {
          fail('docs/PARAMS.md', '参数表与 defaults.json 不一致：请运行 node build/params.mjs --write');
        } else {
          pass('参数表与 defaults.json 一致');
        }
        // 2) 无占位符 / 未渲染值。
        const placeholders = ['undefined', 'null', 'NaN', '（读取失败）', '≤null', '→undefined'];
        const hits = placeholders.filter((token) => actualTrim.includes(token));
        if (hits.length > 0) fail('docs/PARAMS.md', `参数表出现占位符：${hits.join('、')}`);
        // 3) 每一行的来源固定：表格里的每个标签都必须来自 PARAM_ROWS，行数与生成器一致。
        const actualLabels = actualTrim
          .split('\n')
          .filter((line) => line.startsWith('| ') && !line.startsWith('| 参数 |') && !line.startsWith('| ---'))
          .map((line) => line.split('|')[1].trim());
        const known = new Set(PARAM_ROWS.map((row) => row.label));
        const unknownRows = actualLabels.filter((label) => !known.has(label));
        if (actualLabels.length !== PARAM_ROWS.length || unknownRows.length > 0) {
          fail('docs/PARAMS.md', `参数表行与生成器不一致（${actualLabels.length}/${PARAM_ROWS.length}）：${unknownRows.join('、') || '行数不符'}`);
        }
        // 4) 已退休的旧字段不得再出现在参数表里。
        const retired = ['评分权重', '等级阈值', '高频下限'];
        const stale = retired.filter((label) => actualLabels.includes(label));
        if (stale.length > 0) fail('docs/PARAMS.md', `参数表仍列已退休字段：${stale.join('、')}`);
      }
    }
  }

  for (const file of files) {
    if (!inProject(file).startsWith('bundle/')) continue;
    if (!/\.(m?js|json|md|yml|yaml|svg)$/.test(file)) continue;
    const head = fs.readFileSync(file).subarray(0, 3);
    if (head.length === 3 && head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf) {
      fail(rel(file), '文件带 UTF-8 BOM，应为无 BOM');
    }
  }
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const failures = [];
  const warnings = [];
  const passes = [];
  verify({
    projectDir,
    files: walk(projectDir),
    fail: (file, message) => failures.push(`${file}: ${message}`),
    warn: (file, message) => warnings.push(`${file}: ${message}`),
    pass: (message) => passes.push(message),
    read: (file) => fs.readFileSync(file, 'utf8'),
    exists: (file) => fs.existsSync(file),
    rel: (file) => path.relative(projectDir, file).split(path.sep).join('/'),
  });
  for (const line of passes) console.log(`ok   ${line}`);
  for (const line of warnings) console.log(`warn ${line}`);
  for (const line of failures) console.log(`fail ${line}`);
  console.log(`\nselfcheck: ${failures.length} fail / ${warnings.length} warn / ${passes.length} ok`);
  process.exit(failures.length === 0 ? 0 : 1);
}
