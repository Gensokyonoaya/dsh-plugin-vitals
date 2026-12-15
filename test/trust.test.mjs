import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { contentFingerprint } from '../bundle/lib/ingest/collectors/trust.js';

const defaults = JSON.parse(fs.readFileSync(new URL('../bundle/defaults.json', import.meta.url), 'utf8'));

function makeProfile(root) {
  fs.mkdirSync(path.join(root, 'node_modules', 'alpha'), { recursive: true });
  fs.mkdirSync(path.join(root, 'node_modules', 'dsh-trust-check'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { alpha: '1.0.0', missing: '2.0.0' } }));
  fs.writeFileSync(path.join(root, 'node_modules', 'alpha', 'package.json'), JSON.stringify({ name: 'alpha', version: '1.0.0' }));
  fs.writeFileSync(path.join(root, 'node_modules', 'alpha', 'cordis.patch.yml'), '- insert: []\n');
  fs.writeFileSync(path.join(root, 'node_modules', 'dsh-trust-check', 'package.json'), JSON.stringify({ name: 'dsh-trust-check', version: '0.2.6' }));
  fs.mkdirSync(path.join(root, 'node_modules', 'dsh-trust-check', 'bin'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'node_modules', 'dsh-trust-check', 'bin', 'trust-check.mjs'),
    'console.log("{}")\n',
  );
  return root;
}

test('contentFingerprint：同样输入稳定，插件文件变化后才变', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-fp-'));
  makeProfile(root);
  const first = contentFingerprint(root, defaults);
  const second = contentFingerprint(root, defaults);
  assert.equal(first, second, '不做任何修改时指纹必须一致（缓存可永久命中）');
  assert.match(first, /^[0-9a-f]{16}$/);

  // 改插件自身的 patch 文件（等价于升级/改配置）→ 指纹变化
  const patch = path.join(root, 'node_modules', 'alpha', 'cordis.patch.yml');
  fs.writeFileSync(patch, '- insert:\n    - id: alpha\n');
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(patch, later, later);
  const third = contentFingerprint(root, defaults);
  assert.notEqual(first, third);

  // 缺依赖目录不应抛错，也不应让指纹随每次调用漂移
  const a = contentFingerprint(root, defaults);
  const b = contentFingerprint(root, defaults);
  assert.equal(a, b);
});
