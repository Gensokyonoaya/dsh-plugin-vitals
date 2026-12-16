/**
 * 0.4.7.1：语法检查的失败分类。
 * 背景：执行环境拒绝启动子进程（EPERM / EACCES / ERR_ACCESS_DENIED）时，原来每个文件各报一条 fail，
 * 一次性 30 条噪声、且提交闸门整体不可过 → 只能 --no-verify。执行失败降级为一条 warn，真正的语法错误仍 fail。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { checkJsSyntax } from '../build/selfcheck.mjs';

const projectDir = path.resolve('C:/tmp/butler-selfcheck-fixture');
const files = [
  path.join(projectDir, 'bundle', 'a.js'),
  path.join(projectDir, 'bundle', 'b.mjs'),
  path.join(projectDir, 'src', 'client', 'index.js'),
];

function collect(run) {
  const failures = [];
  const warnings = [];
  const result = run({
    files,
    projectDir,
    fail: (where, why) => failures.push(`${where}: ${why}`),
    warn: (where, why) => warnings.push(`${where}: ${why}`),
    rel: (target) => path.relative(projectDir, target).split(path.sep).join('/'),
  });
  return { failures, warnings, result };
}

test('子进程被拒（EPERM）：只报一条 warn，不判 fail', () => {
  const error = Object.assign(new Error('spawnSync node EPERM'), { code: 'EPERM', syscall: 'spawnSync node' });
  const { failures, warnings, result } = collect((ctx) => checkJsSyntax({ ...ctx, execFile: () => { throw error; } }));
  assert.deepEqual(failures, []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /EPERM/);
  assert.match(warnings[0], /已跳过 2 个文件/); // src/ 下的文件不在 bundle/，不参与
  assert.deepEqual(result, { checked: 0, skipped: 2 });
});

test('Node 权限模型拒绝（ERR_ACCESS_DENIED）同样走 warn', () => {
  const error = Object.assign(new Error('Access to this API has been restricted'), { code: 'ERR_ACCESS_DENIED' });
  const { failures, warnings } = collect((ctx) => checkJsSyntax({ ...ctx, execFile: () => { throw error; } }));
  assert.deepEqual(failures, []);
  assert.match(warnings[0], /ERR_ACCESS_DENIED/);
});

test('真正的语法错误仍然 fail，并带 stderr 摘要', () => {
  const error = Object.assign(new Error('Command failed'), {
    code: 1,
    stderr: Buffer.from('bundle/a.js:1\nconst = ;\n  ^^^\nSyntaxError: Unexpected token'),
  });
  let calls = 0;
  const { failures, warnings } = collect((ctx) => checkJsSyntax({
    ...ctx,
    execFile: () => { calls += 1; if (calls === 1) throw error; },
  }));
  assert.equal(warnings.length, 0);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /语法检查失败/);
  assert.match(failures[0], /SyntaxError/);
});

test('能执行时全部通过，不产生任何输出', () => {
  const { failures, warnings, result } = collect((ctx) => checkJsSyntax({ ...ctx, execFile: () => {} }));
  assert.deepEqual(failures, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(result, { checked: 2, skipped: 0 });
});
