#!/usr/bin/env node
/**
 * 公开前泄露扫描：本地路径、代理端口、旧包名、个人豁免。
 *
 * 特征串一律拼接构造，避免这份脚本自己成为泄露样本（扫自己时直接跳过）。
 * 用法：node build/leak-scan.mjs [目录...]  —— 默认扫 bundle/ 与 docs/ 与根文档。
 */
import fs from 'node:fs';
import path from 'node:path';

const projectDir = path.resolve(import.meta.dirname, '..');
const SELF = path.join(projectDir, 'build', 'leak-scan.mjs');

const PATTERNS = [
  { id: 'windows-user-path', build: () => `${'C'}:${'\\'}Users${'\\'}`, hint: '本机 Windows 用户目录' },
  { id: 'posix-user-path', build: () => `${'/'}Users${'/'}`, hint: '本机 POSIX 用户目录' },
  { id: 'proxy-port', build: () => `${'127.0.0.1'}${':'}${'7897'}`, hint: '本机代理端口' },
  { id: 'old-package', build: () => ['dsh', 'plugin', 'butler'].join('-'), hint: '旧包名' },
  { id: 'old-route', build: () => `${'/api/'}${'plugin'}-${'butler'}/state`, hint: '旧路由（仅允许出现在迁移代码里）' },
  { id: 'pat', build: () => ['gh', 'p_'].join(''), hint: '疑似 PAT' },
  { id: 'npm-token', build: () => ['_auth', 'Token'].join(''), hint: 'npm token' },
];

const DEFAULT_TARGETS = ['bundle', 'docs', 'README.md', 'CHANGELOG.md', 'friction.md', 'package.json'];
/** 迁移代码与测试必须提到旧名，属于「已知且有意」，不算泄露。 */
const ALLOWLIST = [
  /bundle[\\/]lib[\\/]persist[\\/](paths|overrides)\.js$/,
  /bundle[\\/]lib[\\/]contract[\\/]routes\.js$/,
  /bundle[\\/]lib[\\/]domain[\\/]score\.js$/,
  /test[\\/]migration\.test\.mjs$/,
  /test[\\/]routes\.test\.mjs$/,
  /bundle[\\/]defaults\.json$/,
];

function walk(target, out = []) {
  let stat;
  try {
    stat = fs.statSync(target);
  } catch {
    return out;
  }
  if (stat.isFile()) {
    out.push(target);
    return out;
  }
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    walk(path.join(target, entry.name), out);
  }
  return out;
}

const patterns = PATTERNS.map((pattern) => ({ ...pattern, needle: pattern.build() }));
const targets = process.argv.slice(2).length > 0 ? process.argv.slice(2).map((item) => path.resolve(item)) : DEFAULT_TARGETS.map((item) => path.join(projectDir, item));
const files = targets.flatMap((target) => walk(target)).filter((file) => file !== SELF);

const hits = [];
for (const file of files) {
  if (!/\.(js|mjs|json|md|yml|yaml|txt|svg)$/i.test(file)) continue;
  const rel = path.relative(projectDir, file);
  if (ALLOWLIST.some((rule) => rule.test(file))) continue;
  const text = fs.readFileSync(file, 'utf8');
  const changelog = /CHANGELOG\.md$/i.test(file);
  for (const pattern of patterns) {
    if (changelog && (pattern.id === 'old-package' || pattern.id === 'old-route')) continue;
    const index = text.indexOf(pattern.needle);
    if (index < 0) continue;
    const line = text.slice(0, index).split('\n').length;
    hits.push(`${rel}:${line}  ${pattern.id}（${pattern.hint}）`);
  }
}

if (hits.length === 0) {
  console.log(`leak-scan: 0 命中 / ${files.length} 个文件`);
  process.exit(0);
}
console.error(`leak-scan: ${hits.length} 处命中 / ${files.length} 个文件`);
for (const hit of hits) console.error(`  - ${hit}`);
process.exit(1);
