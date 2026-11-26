#!/usr/bin/env node
// 把 src/client 源码构建成符合 DSH __ModuleLoader__ 约定的单文件 bundle/client.js。
// 设计要点（0.4.5）：
//  - 源码多文件、可读；产物由 esbuild 机器压缩，禁止手改产物。
//  - 产物首行写入 src 树摘要，selfcheck 据此发现「改了 src 忘构建」。
//  - 语言真源在 src/client/locale.js：ui 词典打进产物，meta 生成 bundle/locale/*.json。
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(projectDir, 'src', 'client');
const bundleDir = path.join(projectDir, 'bundle');
const outFile = path.join(bundleDir, 'client.js');
const checkOnly = process.argv.includes('--check');
const noMin = process.argv.includes('--no-min');

async function listFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full)));
    else if (entry.isFile() && /\.(js|json)$/.test(entry.name)) out.push(full);
  }
  return out.sort();
}

async function digest() {
  const files = await listFiles(srcDir);
  const hash = createHash('sha256');
  for (const file of files.slice().sort()) {
    hash.update(path.relative(srcDir, file).split(path.sep).join('/'));
    hash.update('\0');
    hash.update(await readFile(file));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}

async function loadEsbuild() {
  try {
    return await import('esbuild');
  } catch {
    console.error('缺少 esbuild。请先执行：');
    console.error('  cd projects/dsh-plugin-vitals && npm i');
    console.error('（esbuild 只在开发机用；bundle/ 仍零运行时依赖）');
    process.exit(2);
  }
}

async function renderLocale() {
  const mod = await import(pathToFileURL(path.join(srcDir, 'locale.js')).href);
  for (const [lang, meta] of Object.entries(mod.META)) {
    const target = path.join(bundleDir, 'locale', `${lang}.json`);
    const body = JSON.stringify({ meta }, null, 2) + '\n';
    const current = await readFile(target, 'utf8').catch(() => null);
    if (current !== body) {
      if (checkOnly) {
        console.error(`locale 不同步：${path.relative(projectDir, target)} 需由 node build/client.mjs 重新生成`);
        process.exit(1);
      }
      await writeFile(target, body, 'utf8');
      console.log(`写入 ${path.relative(projectDir, target)}`);
    }
  }
}

const stamp = await digest();
const banner = `/* built from src/client @ ${stamp} — run "node build/client.mjs" after editing src */`;

if (checkOnly) {
  await renderLocale();
  const current = await readFile(outFile, 'utf8').catch(() => '');
  if (!current.startsWith(banner)) {
    console.error('bundle/client.js 与 src/client 不同步：请运行 node build/client.mjs');
    process.exit(1);
  }
  console.log(`client 产物与源码同步（${stamp}）`);
  process.exit(0);
}

const esbuild = await loadEsbuild();
const built = await esbuild.build({
  entryPoints: [path.join(srcDir, 'index.js')],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'ButlerClient',
  platform: 'browser',
  target: 'es2020',
  external: ['react'],
  minify: !noMin,
  legalComments: 'none',
  charset: 'utf8',
  logLevel: 'silent',
});

const code = built.outputFiles[0].text.trimEnd();
const artifact = [
  banner,
  'window.__ModuleLoader__.load({',
  "id: 'dsh-plugin-vitals',",
  'factory(require) {',
  code,
  'return { inject: ButlerClient.inject, apply: ButlerClient.apply };',
  '}',
  '});',
  '',
].join('\n');

const previous = await readFile(outFile, 'utf8').catch(() => '');
if (previous !== artifact) {
  await writeFile(outFile, artifact, 'utf8');
}
await renderLocale();
const CLIENT_LIMIT = 36 * 1024;
const size = (await stat(outFile)).size;
console.log(`bundle/client.js ${size} B（src ${stamp}${noMin ? '，未压缩' : ''}）`);
if (size > CLIENT_LIMIT) {
  console.error(`体积超限：${size} B > ${CLIENT_LIMIT} B（36KB 预算：超了先确认是否真需要新增前端逻辑）`);
  process.exit(1);
}
