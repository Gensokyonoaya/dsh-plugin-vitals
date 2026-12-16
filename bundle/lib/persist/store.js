/**
 * 存储读写：全部落在 $DSH_HOME/storages/plugin-vitals/。
 *
 * 只用 node:fs，不引入数据库：数据量是「几十个插件 + 24 条历史」级别，
 * 用单文件 JSON 换取可手工检查、可整目录删除的简单性。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

/** 写盘被拒（只读挂载/权限/父路径是文件）：调用方据此降级为「只存在于内存」。 */
export class WriteBlocked extends Error {
  constructor(file, cause) {
    super(`无法写入 ${file}: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'WriteBlocked';
    this.file = file;
    this.cause = cause;
  }
}

export function exists(file) {
  try {
    return fs.existsSync(file);
  } catch {
    return false;
  }
}

export async function ensureDir(dir) {
  await fsp.mkdir(dir, { recursive: true });
}

/** 读 JSON；文件缺失或损坏都不抛，交给调用方按 fallback 决策。 */
export async function readJson(file, fallback = null) {
  try {
    const text = await fsp.readFile(file, 'utf8');
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

const RETRY_DELAYS_MS = [20, 60, 150];
const RETRYABLE_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 原子写：先写 .tmp 再 rename；Windows 上偶尔被杀软/索引占用，短暂重试几次。 */
async function writeAtomic(file, text) {
  const tmp = `${file}.tmp`;
  try {
    await ensureDir(path.dirname(file));
  } catch (error) {
    throw new WriteBlocked(file, error);
  }
  let lastError;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      await fsp.writeFile(tmp, text, 'utf8');
      await fsp.rename(tmp, file);
      return;
    } catch (error) {
      lastError = error;
      if (!RETRYABLE_CODES.has(error?.code) || attempt === RETRY_DELAYS_MS.length) break;
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
  try {
    await fsp.unlink(tmp);
  } catch {
    // tmp 可能尚未写入或已随失败消失
  }
  throw new WriteBlocked(file, lastError);
}

export async function writeJson(file, value) {
  await writeAtomic(file, `${JSON.stringify(value, null, 2)}\n`);
}

export async function readText(file, fallback = null) {
  try {
    return await fsp.readFile(file, 'utf8');
  } catch {
    return fallback;
  }
}

export async function writeText(file, text) {
  await writeAtomic(file, text);
}

export function mtimeMs(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

export async function listFiles(dir, filter = () => true) {
  const out = [];
  const walk = async (here) => {
    let entries;
    try {
      entries = await fsp.readdir(here, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(here, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && filter(full)) out.push(full);
    }
  };
  await walk(dir);
  return out;
}
