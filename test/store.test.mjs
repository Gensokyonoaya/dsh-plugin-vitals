/**
 * 存储层单测：原子写、容错读、深合并、配置指纹。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readJson, writeJson, readText, writeText, listFiles, mtimeMs, exists } from '../bundle/lib/persist/store.js';
import { deepMerge, loadConfig, configStamp, defaults } from '../bundle/lib/persist/overrides.js';
import { buildPaths } from '../bundle/lib/persist/paths.js';

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'butler-store-'));

test('readJson：缺失与损坏都不抛，返回 fallback', async () => {
  const dir = tmpDir();
  assert.equal(await readJson(path.join(dir, 'nope.json'), 'fb'), 'fb');
  const bad = path.join(dir, 'bad.json');
  await fsp.writeFile(bad, '{oops', 'utf8');
  assert.equal(await readJson(bad, null), null);
});

test('writeJson：写入内容格式化、无 .tmp 残留、可回读', async () => {
  const dir = tmpDir();
  const file = path.join(dir, 'a/b.json');
  await writeJson(file, { a: 1 });
  const text = await fsp.readFile(file, 'utf8');
  assert.ok(text.endsWith('\n'));
  assert.deepEqual(JSON.parse(text), { a: 1 });
  assert.equal(fs.existsSync(`${file}.tmp`), false);
  assert.deepEqual(await readJson(file), { a: 1 });
});

test('writeText/readText：编码按 UTF-8 原样往返', async () => {
  const dir = tmpDir();
  const file = path.join(dir, 'note.md');
  await writeText(file, '# 插件管家\n');
  assert.equal(await readText(file), '# 插件管家\n');
  assert.equal(await readText(path.join(dir, 'missing.md'), 'fb'), 'fb');
});

test('listFiles：递归、可按谓词过滤、目录不存在返回空数组', async () => {
  const dir = tmpDir();
  await fsp.mkdir(path.join(dir, 'nested'), { recursive: true });
  await fsp.writeFile(path.join(dir, 'a.json'), '{}', 'utf8');
  await fsp.writeFile(path.join(dir, 'nested/b.json'), '{}', 'utf8');
  await fsp.writeFile(path.join(dir, 'nested/c.txt'), 'x', 'utf8');
  assert.equal((await listFiles(dir)).length, 3);
  assert.equal((await listFiles(dir, (file) => file.endsWith('.json'))).length, 2);
  assert.deepEqual(await listFiles(path.join(dir, 'absent')), []);
});

test('mtimeMs/exists：缺失路径返回 0/false，不抛异常', () => {
  assert.equal(mtimeMs(path.join(tmpDir(), 'none')), 0);
  assert.equal(exists(path.join(tmpDir(), 'none')), false);
});

test('deepMerge：对象递归、数组整体替换、不改原对象', () => {
  const base = { a: 1, nested: { x: 1, y: 2 }, list: [1, 2, 3] };
  const merged = deepMerge(base, { nested: { y: 9 }, list: [4] });
  assert.deepEqual(merged, { a: 1, nested: { x: 1, y: 9 }, list: [4] });
  assert.deepEqual(base, { a: 1, nested: { x: 1, y: 2 }, list: [1, 2, 3] });
});

test('loadConfig：用户 config.json 深合并覆盖默认值，坏文件只告警', async () => {
  const home = tmpDir();
  const paths = buildPaths(home, 'test');
  await fsp.mkdir(paths.storage, { recursive: true });
  await fsp.writeFile(paths.config, JSON.stringify({ weights: { cost: 40 }, security: { overrides: { x: 90 } } }), 'utf8');
  const loaded = await loadConfig(paths);
  assert.equal(loaded.config.weights.cost, 40);
  assert.equal(loaded.config.weights.security, defaults().weights.security);
  assert.equal(loaded.config.security.overrides.x, 90);
  assert.deepEqual(loaded.warnings, []);

  await fsp.writeFile(paths.config, '[]', 'utf8');
  const broken = await loadConfig(paths);
  assert.deepEqual(broken.warnings, ['config.json 不是对象，已忽略']);
  assert.deepEqual(broken.config.weights, defaults().weights);

  // 畸形 JSON 与半截文件同样只告警，必须能回落到默认值（专家 Q15）
  await fsp.writeFile(paths.config, '{broken', 'utf8');
  const malformed = await loadConfig(paths);
  assert.deepEqual(malformed.warnings, ['config.json 无法解析，已忽略']);
  assert.deepEqual(malformed.config.verdicts, defaults().verdicts);
});

test('configStamp：用户配置变化会改变指纹', async () => {
  const home = tmpDir();
  const paths = buildPaths(home, 'test');
  await fsp.mkdir(paths.storage, { recursive: true });
  const before = configStamp(paths);
  await fsp.writeFile(paths.config, '{"x":1}', 'utf8');
  assert.notEqual(configStamp(paths), before);
});

test('buildPaths：所有落点都在 storages/plugin-vitals 之下', () => {
  const paths = buildPaths('C:/home', 'desktop');
  assert.ok(paths.storage.endsWith(path.join('storages', 'plugin-vitals')));
  assert.equal(paths.reports, path.join(paths.storage, 'reports'));
  assert.equal(mtimeMs('C:/home'), 0);
});
