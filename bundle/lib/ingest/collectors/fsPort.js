/**
 * ingest 的只读文件系统端口：mtime 之类的小查询不需要注入完整 runtime，
 * 但也不能 import persist —— 这里只依赖 node:fs，保持 ingest 自洽。
 */
import fs from 'node:fs';

export function statMtime(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
}
