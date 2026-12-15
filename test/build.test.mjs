import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clientFile = path.join(root, 'bundle', 'client.js');

function digestSrc() {
  const dir = path.join(root, 'src', 'client');
  const files = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && /\.(js|json)$/.test(entry.name)) files.push(full);
    }
  };
  walk(dir);
  const hash = crypto.createHash('sha256');
  for (const file of files.sort()) {
    hash.update(path.relative(dir, file).split(path.sep).join('/'));
    hash.update('\0');
    hash.update(fs.readFileSync(file));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}

test('产物首行 banner 的摘要与当前 src/client 一致', () => {
  const first = fs.readFileSync(clientFile, 'utf8').split('\n')[0];
  const match = first.match(/^\/\* built from src\/client @ ([0-9a-f]{16}) /);
  assert.ok(match, `首行不是构建 banner：${first.slice(0, 80)}`);
  assert.equal(match[1], digestSrc(), 'src/client 变了但没重新构建（node build/client.mjs）');
});

test('--check 只比对、不写盘', () => {
  const before = fs.statSync(clientFile).mtimeMs;
  const output = execFileSync(process.execPath, [path.join(root, 'build', 'client.mjs'), '--check'], { encoding: 'utf8' });
  assert.match(output, /同步/);
  assert.equal(fs.statSync(clientFile).mtimeMs, before);
});

test('locale 由 src/client/locale.js 的 META 生成', async () => {
  const { META, UI } = await import('../src/client/locale.js');
  for (const lang of ['zh', 'en']) {
    const json = JSON.parse(fs.readFileSync(path.join(root, 'bundle', 'locale', `${lang}.json`), 'utf8'));
    assert.equal(json.meta.title, META[lang].title);
    assert.equal(json.meta.description, META[lang].description);
    assert.equal(json.meta.detail, META[lang].detail);
    assert.ok(Object.keys(UI[lang]).length > 60, `${lang} 词典条目太少`);
  }
  assert.deepEqual(Object.keys(UI.zh), Object.keys(UI.en), '中英词典键必须同序同集合');
});
