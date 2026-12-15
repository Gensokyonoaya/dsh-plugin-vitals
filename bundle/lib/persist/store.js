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

/** 原子写：先写 .tmp 再 rename，避免读到半截文件。 */
export async function writeJson(file, value) {
  const tmp = `${file}.tmp`;
  try {
    await ensureDir(path.dirname(file));
    await fsp.writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    await fsp.rename(tmp, file);
  } catch (error) {
    throw new WriteBlocked(file, error);
  }
}

export async function readText(file, fallback = null) {
  try {
    return await fsp.readFile(file, 'utf8');
  } catch {
    return fallback;
  }
}

export async function writeText(file, text) {
  const tmp = `${file}.tmp`;
  try {
    await ensureDir(path.dirname(file));
    await fsp.writeFile(tmp, text, 'utf8');
    await fsp.rename(tmp, file);
  } catch (error) {
    throw new WriteBlocked(file, error);
  }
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
