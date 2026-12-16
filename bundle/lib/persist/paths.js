/**
 * 路径解析：不写死用户名、不写死 profile 名。
 *
 * 优先问宿主（profileContext / dshHomePath），拿不到才退回 ~/.dsh 约定：
 * 这样同一份代码在别人的机器上、在测试 profile 里都能跑。
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

export function resolveHome(ctx) {
  try {
    const api = ctx?.get?.('dshHomePath');
    if (typeof api === 'function') {
      const storages = api('storages');
      if (typeof storages === 'string' && storages.length > 0) return path.dirname(storages);
    }
  } catch {
    /* 宿主未提供该服务：走约定 */
  }
  return path.join(os.homedir(), '.dsh');
}

export function resolveProfile(ctx, home) {
  let profile;
  try {
    profile = ctx?.get?.('profileContext');
  } catch {
    profile = undefined;
  }
  const name = typeof profile?.name === 'string' ? profile.name : 'default';
  const dir =
    typeof profile?.dir === 'string' ? profile.dir : path.join(home, 'profiles', name);
  return { name, dir, patchPath: profile?.patchPath ?? path.join(dir, 'cordis.patch.yml') };
}

export function buildPaths(home, profileName) {
  const storage = path.join(home, 'storages', 'plugin-vitals');
  return {
    home,
    storage,
    config: path.join(storage, 'config.json'),
    state: path.join(storage, 'state.json'),
    history: path.join(storage, 'history.json'),
    usageCache: path.join(storage, 'usage-cache.json'),
    marketCache: path.join(storage, 'market-cache.json'),
    trustCache: path.join(storage, 'trust-cache.json'),
    reports: path.join(storage, 'reports'),
    sessions: path.join(home, 'sessions'),
    operationsLog: path.join(home, 'logs', 'plugin-operations', 'operations.jsonl'),
    profilesDir: path.join(home, 'profiles'),
    defaultProfile: profileName,
  };
}

/**
 * 从旧包名目录迁移（0.5.0 改名 plugin-butler → plugin-vitals）。
 *
 * 只复制、不删除、不覆盖：目标已存在就跳过，旧目录原样留给用户回滚。
 * 复制 trust-cache 是为了避免切换后首次启动重跑 81–280 秒的静态扫描。
 */
const LEGACY_FILES = ['config.json', 'history.json', 'trust-cache.json'];

export function migrateLegacyStorage(home, storage) {
  const legacy = path.join(home, 'storages', 'plugin-butler');
  const copied = [];
  for (const name of LEGACY_FILES) {
    const from = path.join(legacy, name);
    const to = path.join(storage, name);
    try {
      if (!fs.existsSync(from) || fs.existsSync(to)) continue;
      fs.mkdirSync(storage, { recursive: true });
      fs.copyFileSync(from, to);
      copied.push(name);
    } catch {
      /* 迁移是加分项：失败不影响主流程，首启按空配置跑 */
    }
  }
  return copied;
}

export function profileJson(profileDir) {
  return path.join(profileDir, 'package.json');
}

export function hasFile(file) {
  try {
    return fs.existsSync(file);
  } catch {
    return false;
  }
}
