/**
 * 成本：每个插件每请求占用多少 token。
 *
 * 口径：token ≈ 工具 schema 字节 / 4.45（本机用 dsh-context 实测 tools 计数标定：
 * 230,096 B ↔ 51,733 token）。归属靠 defaults.json 的 toolOwnership 前缀规则，
 * 匹配不上就记 unattributed —— 宁可承认不知道，也不虚报成某个插件。
 *
 * 除了工具 schema，插件随包分发的技能描述也会进每轮提示词（只在目录里显示 description），
 * 按 3.5 字符/token 折算后并入该插件成本；用户级技能根单独一桶，只展示不评分。
 */
import path from 'node:path';
import fsp from 'node:fs/promises';
import { configOf, io } from './io.js';
import { parseSkillFrontmatter } from './inventory.js';
import { estimateTokens } from '../../domain/tokens.js';

/**
 * 宿主内置工具归 `dsh`（不计入任何插件）；只有「既没有归属规则、也不在宿主内置清单里」才算未归属，
 * 这样 `unattributed` 才能当作「该补规则了」的信号，而不是把 45 个内置工具一起喊成未归属。
 */
export function ownerOf(toolName, ownership, declared = null) {
  // 声明式优先（专家裁定 Q11）：插件自己在 package.json 里声明 dsh.tools 时，
  // 就用它，不再猜前缀 —— 前缀表只能做兜底，越加越长就是过拟合。
  if (declared !== null && declared !== undefined) {
    const owner = declared.get(toolName);
    if (owner !== undefined) return owner;
  }
  const rules = ownership?.rules ?? [];
  for (const rule of rules) {
    if (typeof rule?.prefix !== 'string' || typeof rule?.owner !== 'string') continue;
    if (toolName.startsWith(rule.prefix)) return rule.owner;
  }
  const hostTools = ownership?.hostTools ?? [];
  if (hostTools.includes(toolName)) return 'dsh';
  return ownership?.unknownOwner ?? 'unattributed';
}

/**
 * 读插件 package.json 里的工具声明：`dsh.tools` 或 `contributes.tools`，
 * 元素可以是字符串或 `{ name }`。返回 toolName → 包名 的映射（后写覆盖先写）。
 */
export async function declaredTools(plugins) {
  const map = new Map();
  for (const plugin of plugins ?? []) {
    if (!plugin.dir) continue;
    const pkgPath = path.join(plugin.dir, 'package.json');
    let doc = null;
    try {
      doc = JSON.parse(await fsp.readFile(pkgPath, 'utf8'));
    } catch {
      continue;
    }
    const raw = doc?.dsh?.tools ?? doc?.contributes?.tools ?? [];
    const list = Array.isArray(raw) ? raw : [];
    for (const item of list) {
      const name = typeof item === 'string' ? item : item?.name;
      if (typeof name === 'string' && name !== '') map.set(name, plugin.name);
    }
  }
  return map;
}

/** 用户级技能根：$DSH_HOME/skills、~/.agents/skills、~/.codex/skills（DSH 会扫描的两个用户根）。 */
async function scanUserSkills(home, runtime) {
  const userHome = path.dirname(home);
  const roots = [path.join(home, 'skills'), path.join(userHome, '.agents', 'skills'), path.join(userHome, '.codex', 'skills')];
  let count = 0;
  let catalogChars = 0;
  let catalogText = '';
  for (const root of roots) {
    let entries = [];
    try {
      entries = await fsp.readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const text = await io(runtime).readText(path.join(root, entry.name, 'SKILL.md'), null);
      if (text === null) continue;
      count += 1;
      const description = parseSkillFrontmatter(text).description;
      catalogChars += description.length;
      catalogText += description;
    }
  }
  return { count, catalogChars, catalogText };
}

export default {
  id: 'cost',
  order: 30,
  label: { zh: '每请求成本', en: 'Per-request cost' },

  async collect({ runtime, config, bag }) {
    const cfg = await configOf(runtime);
    const sessions = bag.sessions ?? {};
    const toolBytes = sessions.toolBytes ?? {};
    const toolTokens = sessions.toolTokens ?? {};
    const toolTokenOf = (name) =>
      typeof toolTokens[name] === 'number' ? toolTokens[name] : (toolBytes[name] ?? 0) / perToken;
    const perToken = cfg.cost?.bytesPerToken ?? 4.45;
    const skillCharsPerToken = cfg.cost?.skillCharsPerToken ?? 3.5;
    const latestBytes = sessions.latest?.bytes ?? 0;
    // 已停用的插件不占当前工具面：窗口内它的旧 schema 不再计入合计，只留一条 0 记录供展示。
    const disabled = new Set(
      (bag.inventory?.plugins ?? []).filter((p) => p.enabled === false).map((p) => p.name),
    );
    // 静态注入：技能 description 随目录进提示词，属于每轮都付的固定成本。
    const staticByOwner = {};
    for (const plugin of bag.inventory?.plugins ?? []) {
      const catalogChars = plugin.skills?.catalogChars ?? 0;
      if (catalogChars <= 0) continue;
      staticByOwner[plugin.name] = Math.round(
        typeof plugin.skills?.catalogTokens === 'number'
          ? plugin.skills.catalogTokens
          : catalogChars / skillCharsPerToken,
      );
    }

    // 「在册工具集合」：只有仍在安装且**启用**的插件 + 宿主内置，才算进当前工具面。
    // 整包卸载、以及包还在但 patch 行被 disabled 的插件，都不该继续占用「当前开销」。
    const declared = await declaredTools(bag.inventory?.plugins ?? []);
    const installed = new Set(
      (bag.inventory?.plugins ?? []).filter((p) => p.enabled !== false).map((p) => p.name),
    );
    const registered = new Set(['dsh', ...installed]);

    const byOwner = {};
    const tools = [];
    let totalBytes = 0;
    let totalTokenSum = 0;
    let headerBytesRegistered = 0;
    let headerBytesRaw = 0;
    let headerTokensRegistered = 0;
    let headerTokensRaw = 0;
    let totalStaticTokens = 0;
    for (const [name, bytes] of Object.entries(toolBytes)) {
      const owner = ownerOf(name, cfg.toolOwnership, declared);
      const tokens = toolTokenOf(name);
      headerBytesRaw += bytes;
      headerTokensRaw += tokens;
      const entry = (byOwner[owner] ??= { owner, bytes: 0, tokens: 0, toolTokens: 0, toolCount: 0, staticTokens: 0, disabled: false });
      if (disabled.has(owner)) {
        entry.disabled = true;
        tools.push({ name, owner, bytes });
        continue;
      }
      if (!registered.has(owner)) {
        // 已卸载插件留下的历史工具：只记录在 tools 里，不进当前工具面。
        tools.push({ name, owner, bytes, unregistered: true });
        continue;
      }
      headerBytesRegistered += bytes;
      headerTokensRegistered += tokens;
      totalBytes += bytes;
      totalTokenSum += tokens;
      entry.bytes += bytes;
      entry.toolTokens += tokens;
      entry.toolCount += 1;
      tools.push({ name, owner, bytes });
    }
    // 只有静态开销、没有工具面的插件（纯 Skill 插件）也要出现在成本表里。
    for (const [owner, staticTokens] of Object.entries(staticByOwner)) {
      if (disabled.has(owner)) continue;
      const entry = (byOwner[owner] ??= { owner, bytes: 0, tokens: 0, toolTokens: 0, toolCount: 0, staticTokens: 0, disabled: false });
      entry.staticTokens = staticTokens;
      totalStaticTokens += staticTokens;
    }
    for (const entry of Object.values(byOwner)) {
      entry.toolTokens = Math.round(entry.toolTokens ?? 0);
      entry.tokens = entry.disabled ? 0 : entry.toolTokens + (entry.staticTokens ?? 0);
    }

    const userSkills = await scanUserSkills(runtime.home, runtime);
    const userSkillsTokens = Math.round(estimateTokens(userSkills.catalogText, cfg));
    const hasSessionTokens = typeof sessions.headerTokens === 'number';
    const headerTokens = hasSessionTokens ? Math.round(sessions.headerTokens) : Math.round(headerBytesRegistered / perToken);
    const latestTokens =
      typeof sessions.latest?.tokens === 'number' ? Math.round(sessions.latest.tokens) : Math.round(latestBytes / perToken);

    return {
      facts: {
        perTokenBytes: perToken,
        skillCharsPerToken,
        declared: Object.fromEntries(declared),
        totalBytes,
        totalTokens: Math.round(totalTokenSum),
        headerBytes: Math.round(headerBytesRegistered),
        headerTokens,
        headerTokensRaw: hasSessionTokens || Object.keys(toolTokens).length > 0 ? Math.round(headerTokensRaw) : Math.round(headerBytesRaw / perToken),
        totalStaticTokens,
        byOwner,
        tools: tools.sort((a, b) => b.bytes - a.bytes),
        userSkills: { count: userSkills.count, catalogChars: userSkills.catalogChars, tokens: userSkillsTokens },
        headers: sessions.headers ?? 0,
        latestBytes,
        latestTokens,
        latestTools: sessions.latest?.tools ?? 0,
        latestAt: sessions.latest?.at ?? 0,
        windowPeakTokens: hasSessionTokens ? Math.round(sessions.headerTokens) : Math.round((sessions.headerBytes ?? 0) / perToken),
      },
      warnings: Object.keys(toolBytes).length === 0 ? ['没有可用的工具 schema（会话日志里没有 request/header）'] : [],
    };
  },
};
