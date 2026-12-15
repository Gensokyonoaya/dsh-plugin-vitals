/**
 * 会话日志解析单测：用 zlib.zstdCompressSync 造多帧文件，锁住「分帧 / 错误识别 / 只留统计量」三条不变量。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { splitFrames, parseSessionFile } from '../bundle/lib/ingest/collectors/sessions.js';

const LIMITS = { maxFileBytes: 8 * 1024 * 1024, maxFiles: 10 };

function writeSession(lines) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'butler-session-'));
  const file = path.join(dir, 'session.v4.jsonl.zstd');
  // 两帧拼接：模拟真实会话日志的多帧结构（单帧解压只会拿到第一帧）
  const half = Math.ceil(lines.length / 2);
  const frameA = zlib.zstdCompressSync(Buffer.from(`${lines.slice(0, half).join('\n')}\n`, 'utf8'));
  const frameB = zlib.zstdCompressSync(Buffer.from(`${lines.slice(half).join('\n')}\n`, 'utf8'));
  fs.writeFileSync(file, Buffer.concat([frameA, frameB]));
  return file;
}

const call = (time, callId, name) =>
  JSON.stringify({ type: 'tool/call', seq: 1, time, data: { turn: 1, step: 1, callId, name } });
const result = (time, callId, text, isError) =>
  JSON.stringify({
    type: 'tool/result',
    seq: 2,
    time,
    data: { turn: 1, step: 1, message: { role: 'tool', toolCallId: callId, content: [{ type: 'text', text }], isError } },
  });
const header = (time, tools) =>
  JSON.stringify({ type: 'request/header', seq: 3, time, data: { header: { tools } } });

test('splitFrames：按魔数切出两帧，长度之和等于文件大小', () => {
  const file = writeSession(['{}']);
  const buffer = fs.readFileSync(file);
  const ranges = splitFrames(buffer);
  assert.equal(ranges.length, 2);
  assert.equal(ranges.reduce((sum, [from, to]) => sum + (to - from), 0), buffer.length);
  assert.equal(ranges[0][0], 0);
});

test('parseSessionFile：统计调用/错误/最近使用时间，跨帧合并', () => {
  const now = Date.now();
  const file = writeSession([
    call(now - 60_000, 'c1', 'plugin_ops'),
    result(now - 59_000, 'c1', 'ok', false),
    call(now - 30_000, 'c2', 'web_search'),
    result(now - 29_000, 'c2', 'Error: boom', true),
    call(now - 10_000, 'c3', 'missing_tool'),
    result(now - 9_000, 'c3', 'unknown tool', true),
  ]);
  const fact = parseSessionFile(file, LIMITS, now - 3600_000);
  assert.equal(fact.frames, 2);
  assert.equal(fact.callsTotal, 3);
  assert.equal(fact.errorsTotal, 2);
  assert.equal(fact.calls.plugin_ops, 1);
  assert.equal(fact.errors.web_search, 1);
  assert.equal(fact.errors.missing_tool, 1);
  assert.ok(fact.lastCall.plugin_ops.startsWith(new Date(now - 60_000).toISOString().slice(0, 16)));
});

test('parseSessionFile：时间按毫秒数解释，recent 只统计窗口内', () => {
  const now = Date.now();
  const file = writeSession([call(now - 40 * 86400000, 'old', 'plugin_ops'), call(now - 1_000, 'new', 'plugin_ops')]);
  const fact = parseSessionFile(file, LIMITS, now - 30 * 86400000);
  assert.equal(fact.callsTotal, 2);
  assert.equal(fact.recent.plugin_ops, 1);
});

test('parseSessionFile：工具面记录窗口内最大 schema 与最近一次请求总量', () => {
  const now = Date.now();
  const small = [{ name: 'a', description: 'x', parameters: {} }];
  const big = [
    { name: 'a', description: 'x'.repeat(200), parameters: {} },
    { name: 'b', description: 'y', parameters: { type: 'object' } },
  ];
  const file = writeSession([header(now - 7200_000, small), header(now - 60_000, big)]);
  const fact = parseSessionFile(file, LIMITS, now - 86400000);
  assert.equal(fact.headers, 2);
  assert.equal(fact.maxHeaderTools, 2);
  assert.equal(fact.latest.tools, 2);
  assert.equal(fact.latest.at, now - 60_000);
  assert.ok(fact.toolBytes.a > 100);
  assert.equal(fact.toolBytes.b > 0, true);
});

test('parseSessionFile：事实里不保留 message 正文与参数（隐私白名单）', () => {
  const now = Date.now();
  const file = writeSession([
    JSON.stringify({ type: 'tool/call', time: now, data: { callId: 'c1', name: 'plugin_ops', arguments: { secret: 'S3CRET' } } }),
    result(now, 'c1', 'Error: S3CRET leaked in result', true),
  ]);
  const fact = parseSessionFile(file, LIMITS, 0);
  const serialized = JSON.stringify(fact);
  assert.equal(serialized.includes('S3CRET'), false);
  assert.equal(fact.errors.plugin_ops, 1);
});

test('parseSessionFile：截断的 zstd（完整帧 + 半帧）不抛错，只统计完整帧', () => {
  const now = Date.now();
  const file = writeSession([call(now - 20_000, 'c1', 'plugin_ops'), call(now - 10_000, 'c2', 'web_search')]);
  const buffer = fs.readFileSync(file);
  const ranges = splitFrames(buffer);
  assert.equal(ranges.length, 2);
  const cut = ranges[1][0] + Math.floor((ranges[1][1] - ranges[1][0]) / 2);
  fs.writeFileSync(file, buffer.subarray(0, cut));
  const fact = parseSessionFile(file, LIMITS, 0);
  assert.equal(fact.callsTotal, 1, '只应统计第一帧的调用');
  assert.equal(fact.calls.plugin_ops, 1);
});

test('parseSessionFile：request/header 缺 tools 字段时跳过而不是抛错', () => {
  const now = Date.now();
  const file = writeSession([
    JSON.stringify({ type: 'request/header', time: now, data: {} }),
    JSON.stringify({ type: 'request/header', time: now, data: { header: {} } }),
    call(now, 'c1', 'plugin_ops'),
  ]);
  const fact = parseSessionFile(file, LIMITS, 0);
  assert.equal(fact.headers, 0);
  assert.equal(fact.callsTotal, 1);
});

test('parseSessionFile：超大文件跳过而不是读进内存', () => {
  const file = writeSession(['{}']);
  const fact = parseSessionFile(file, { maxFileBytes: 4, maxFiles: 1 }, 0);
  assert.ok(String(fact.skipped).startsWith('too-large:'));
});
