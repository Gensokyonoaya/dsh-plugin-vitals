/**
 * 配置：包内 defaults.json 提供出厂值，$DSH_HOME/storages/plugin-vitals/config.json
 * 提供用户覆盖（深合并，数组整体替换）。
 *
 * 改配置不需要重装插件：下一次调用就会读到新值。JSON 写坏时退回默认并告警，
 * 不让一个手滑的逗号把整个管家弄瘫痪。
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readJson } from './store.js';

const DEFAULTS_FILE = fileURLToPath(new URL('../../defaults.json', import.meta.url));

// 不缓存：重装插件后宿主可能复用同一份模块实例，缓存住旧 defaults.json 会让
// 「改了默认值却没生效」这种坑非常难查（实测：归属规则改了，扫描结果还是旧的）。
// 文件只有几 KB，每次 loadConfig 读一遍的代价可以忽略。
export function defaults() {
  return JSON.parse(fs.readFileSync(DEFAULTS_FILE, 'utf8'));
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function deepMerge(base, patch) {
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch === undefined ? base : patch;
  const out = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    out[key] = isPlainObject(value) && isPlainObject(base[key]) ? deepMerge(base[key], value) : value;
  }
  return out;
}

/**
 * 旧包名 → 新包名：用户 config.json 里写过的历史键（豁免、决策、essential、归属）
 * 在 0.5.0 改名后仍然生效，不必让用户手工改配置。
 */
const LEGACY_NAMES = { 'dsh-plugin-butler': 'dsh-plugin-vitals' };
const rename = (name) => LEGACY_NAMES[name] ?? name;

function migrateUserConfig(user) {
  const out = { ...user };
  if (isPlainObject(out.security?.overrides)) {
    out.security = {
      ...out.security,
      overrides: Object.fromEntries(Object.entries(out.security.overrides).map(([k, v]) => [rename(k), v])),
    };
  }
  if (Array.isArray(out.decisions?.disableCandidates)) {
    out.decisions = {
      ...out.decisions,
      disableCandidates: out.decisions.disableCandidates.map((item) => (typeof item === 'string' ? rename(item) : item)),
    };
  }
  if (Array.isArray(out.essential)) out.essential = out.essential.map((name) => rename(String(name)));
  if (isPlainObject(out.toolOwnership?.byTool)) {
    out.toolOwnership = {
      ...out.toolOwnership,
      byTool: Object.fromEntries(Object.entries(out.toolOwnership.byTool).map(([tool, owner]) => [tool, rename(String(owner))])),
    };
  }
  return out;
}

export async function loadConfig(paths) {
  const user = await readJson(paths.config, null);
  const warnings = [];
  let merged = deepMerge(defaults(), {});
  if (isPlainObject(user)) {
    merged = deepMerge(merged, migrateUserConfig(user));
    if (Array.isArray(user.disabledCollectors)) {
      merged.disabledCollectors = user.disabledCollectors.map(String);
    }
  } else if (user !== null) {
    warnings.push('config.json 不是对象，已忽略');
  } else if (fs.existsSync(paths.config)) {
    // 文件在、但解析不出来：和「没写配置」不是一回事，必须让用户知道（专家 Q15）。
    warnings.push('config.json 无法解析，已忽略');
  }
  return { config: merged, user: isPlainObject(user) ? user : {}, warnings };
}

/** 配置指纹：defaults.json 与用户 config.json 的 mtime，用来判断缓存是否还能用。 */
export function configStamp(paths) {
  const mtime = (file) => {
    try {
      return fs.statSync(file).mtimeMs;
    } catch {
      return 0;
    }
  };
  return `${mtime(DEFAULTS_FILE)}:${mtime(paths.config)}`;
}
