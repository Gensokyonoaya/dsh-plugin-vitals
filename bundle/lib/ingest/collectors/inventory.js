/**
 * 盘点：装了什么、什么版本、属于哪个 bundle、入口行是否被停用。
 *
 * 数据源全部是文件（profile package.json + 各包 cordis.patch.yml + profile 补丁），
 * 不依赖宿主内部 API —— 所以换 DSH 版本时这块最不容易坏。
 */
import path from 'node:path';
import fsp from 'node:fs/promises';
import { io } from './io.js';
import { estimateTokens } from '../../domain/tokens.js';

/** 目录 mtime：安装时间的兜底来源（operations.jsonl 缺记录时用）。 */
async function statMtimeMs(target) {
  try {
    const stat = await fsp.stat(target);
    return stat.mtimeMs;
  } catch {
    return null;
  }
}

/** 客户端产物的字节数：ui 形态的成本来自它，不是模型 token。 */
async function statBytes(target) {
  if (target === null) return 0;
  try {
    const stat = await fsp.stat(target);
    return stat.isFile() ? stat.size : 0;
  } catch {
    return 0;
  }
}

/** 从 manifest 的 exports["./client"]（或 dsh.client 的入口提示）推出客户端文件路径。 */
export function resolveClientFile(manifest, packageDir) {
  const raw = manifest?.exports?.['./client'];
  const spec = typeof raw === 'string' ? raw : raw?.default ?? raw?.import ?? null;
  if (typeof spec !== 'string' || spec === '') return null;
  return path.join(packageDir, spec);
}

/** 从 YAML 文本里抽「行 id + 是否 disabled」；只认本插件需要的两个字段。 */
export function parsePatchRows(text) {
  const rows = [];
  let current = null;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    // 手写补丁里两种顺序都出现过：id 在前，或 disabled 在前（同一个列表项内换行）。
    if (line.startsWith('- ')) {
      if (current !== null && current.id === null) rows.pop();
      current = { id: null, disabled: false };
      rows.push(current);
      const inline = line.slice(2).trim();
      const inlineId = /^id:\s*(.+)$/.exec(inline);
      if (inlineId !== null) current.id = inlineId[1].replace(/['"]/g, '').trim();
      else if (/^disabled:\s*true\b/.test(inline)) current.disabled = true;
      continue;
    }
    const idMatch = /^id:\s*(.+)$/.exec(line);
    if (idMatch !== null) {
      const id = idMatch[1].replace(/['"]/g, '').trim();
      if (current !== null && current.id === null) current.id = id;
      else {
        current = { id, disabled: false };
        rows.push(current);
      }
      continue;
    }
    if (current !== null && /^disabled:\s*true\b/.test(line)) current.disabled = true;
  }
  return rows.filter((row) => row.id !== null);
}

/** 技能说明：frontmatter 里的 description 会随技能目录进入每轮提示词，属于真实静态开销。 */
export function parseSkillFrontmatter(text) {
  const source = String(text ?? '');
  if (!source.startsWith('---')) return { description: '' };
  const end = source.indexOf('\n---', 3);
  if (end < 0) return { description: '' };
  const block = source.slice(3, end);
  const match = /^description:\s*(.+)$/m.exec(block);
  return { description: match === null ? '' : match[1].trim().replace(/^['"]|['"]$/g, '') };
}

export function extractSkillCatalog(skills, config = {}) {
  let catalogChars = 0;
  let bodyBytes = 0;
  let catalogTokens = 0;
  for (const skill of skills ?? []) {
    const description = String(skill.description ?? '').trim();
    catalogChars += description.length;
    catalogTokens += estimateTokens(description, config);
    bodyBytes += Buffer.byteLength(String(skill.body ?? ''), 'utf8');
  }
  return { count: (skills ?? []).length, catalogChars, bodyBytes, catalogTokens: Math.round(catalogTokens) };
}

/** 未归属工具的公共前缀，用来提示「补一条前缀规则」而不是让人一个个填。 */
export function longestCommonPrefix(names) {
  const list = (names ?? []).map(String).filter((name) => name !== '');
  if (list.length === 0) return '';
  let prefix = list[0];
  for (const name of list.slice(1)) {
    let i = 0;
    while (i < prefix.length && i < name.length && prefix[i] === name[i]) i += 1;
    prefix = prefix.slice(0, i);
    if (prefix === '') break;
  }
  return prefix;
}

async function readSkillFiles(packageDir, runtime) {
  const found = [];
  const single = path.join(packageDir, 'skill', 'SKILL.md');
  if (await io(runtime).readText(single, null) !== null) found.push(single);
  let entries = [];
  try {
    entries = await fsp.readdir(path.join(packageDir, 'skills'), { withFileTypes: true });
  } catch {
    entries = [];
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const file = path.join(packageDir, 'skills', entry.name, 'SKILL.md');
    if (await io(runtime).readText(file, null) !== null) found.push(file);
  }
  return found;
}

async function readPackageJson(file, runtime) {
  const text = await io(runtime).readText(file, null);
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export default {
  id: 'inventory',
  order: 10,
  label: { zh: '已装插件', en: 'Installed plugins' },

  async collect({ runtime, config = {} }) {
    const warnings = [];
    const profile = await readPackageJson(path.join(runtime.profileDir, 'package.json'), runtime);
    if (profile === null) warnings.push(`读不到 profile package.json${runtime.profileDir}`);

    const deps = Object.entries(profile?.dependencies ?? {}).map(([name, spec]) => ({ name, spec: String(spec) }));
    const bundles = (profile?.dsh?.profile?.bundles ?? profile?.dsh?.bundles ?? []).map(String);

    const patchText = await io(runtime).readText(runtime.patchPath, '');
    const profileRows = parsePatchRows(patchText);
    const disabledRows = new Set(profileRows.filter((row) => row.disabled).map((row) => row.id));

    const names = new Set([...bundles, ...deps.map((dep) => dep.name)]);
    const plugins = [];
    for (const name of names) {
      const packageDir = path.join(runtime.profileDir, 'node_modules', name);
      const manifest = await readPackageJson(path.join(packageDir, 'package.json'), runtime);
      const dep = deps.find((item) => item.name === name);
      const isBundle = bundles.includes(name);
      // 官方随宿主分发的 bundle 也在 bundles 列表里，但不是「用户装的插件」：
      // 只有出现在 profile dependencies 里的才算用户可管理对象（否则会被当成待评分插件误伤）。
      const kind = dep !== undefined ? 'installed' : isBundle ? 'shipped' : 'other';
      const ownPatch = manifest ? await io(runtime).readText(path.join(packageDir, 'cordis.patch.yml'), '') : '';
      const ownRows = parsePatchRows(ownPatch);
      const rows = ownRows.map((row) => ({ ...row, disabled: row.disabled || disabledRows.has(row.id) }));
      const skillFiles = await readSkillFiles(packageDir, runtime);
      const skills = [];
      for (const file of skillFiles) {
        const text = await io(runtime).readText(file, '');
        skills.push({ description: parseSkillFrontmatter(text).description, body: text });
      }
      plugins.push({
        name,
        version: manifest?.version ?? null,
        private: manifest?.private === true,
        dir: packageDir,
        dirMtime: await statMtimeMs(packageDir),
        clientBytes: await statBytes(resolveClientFile(manifest, packageDir)),
        spec: dep?.spec ?? null,
        bundled: isBundle,
        kind,
        installed: kind === 'installed',
        description: manifest?.description ?? null,
        dsh: manifest?.dsh ?? null,
        rows,
        enabled: rows.length === 0 ? true : rows.some((row) => !row.disabled),
        disabledRows: rows.filter((row) => row.disabled).map((row) => row.id),
        skills: extractSkillCatalog(skills, config),
      });
    }

    plugins.sort((a, b) => a.name.localeCompare(b.name));
    return {
      facts: {
        profile: runtime.profileName,
        profileDir: runtime.profileDir,
        patchPath: runtime.patchPath,
        bundlesCount: bundles.length,
        depsCount: deps.length,
        installedCount: plugins.filter((plugin) => plugin.kind === 'installed').length,
        shippedCount: plugins.filter((plugin) => plugin.kind === 'shipped').length,
        plugins,
      },
      warnings,
    };
  },
};
