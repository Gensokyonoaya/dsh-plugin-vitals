import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyPlugin, inferSrm } from '../bundle/lib/domain/classify.js';
import { registerCommand } from '../bundle/lib/contract/command.js';

const config = { tiers: { byPlugin: {}, strategicSpikePct: 25, leverMinTokens: 1500 }, essential: [] };

test('gateway：包名里的 mcp 网关词算硬证据（0.5.2）', () => {
  const connector = classifyPlugin({ plugin: { name: 'dsh-mcp-connector' }, tools: [{ name: 'fetch' }], config });
  assert.equal(connector.form, 'gateway');
  assert.match(connector.formEvidence.join(' '), /包名含 mcp 网关词/);
  const windows = classifyPlugin({ plugin: { name: 'dsh-windows-mcp' }, tools: [], config });
  assert.equal(windows.form, 'gateway');
});

test('gateway：mcp 词必须带分隔边界，不能凭子串命中', () => {
  const mcpfoo = classifyPlugin({ plugin: { name: 'dsh-mcpfoo' }, tools: [{ name: 'run' }], config });
  assert.equal(mcpfoo.form, 'execution');
  const notmcp = classifyPlugin({ plugin: { name: 'notmcp' }, tools: [{ name: 'run' }], config });
  assert.equal(notmcp.form, 'execution');
});

test('SRM：安全护栏再贵也不落 leverage（0.5.2）', () => {
  const res = inferSrm({ plugin: { name: 'cc-safety-net' }, form: 'guardrail', calls: 1, tokens: 6000, totalCalls: 3000, config });
  assert.equal(res.srm, 'routine');
  assert.match(res.evidence.join(' '), /缺省 routine/);
});

test('SRM：只有遥测可证的「贵且没在跑」才落 leverage', () => {
  const lever = inferSrm({ plugin: { name: 'x' }, form: 'execution', calls: 2, tokens: 2000, totalCalls: 3000, totalTokens: 20000, config });
  assert.equal(lever.srm, 'leverage');
  assert.match(lever.evidence.join(' '), /遥测可证/);
  const busyHeavy = inferSrm({ plugin: { name: 'x' }, form: 'execution', calls: 80, tokens: 8000, totalCalls: 1000, totalTokens: 20000, config });
  assert.notEqual(busyHeavy.srm, 'leverage');
  const small = inferSrm({ plugin: { name: 'x' }, form: 'execution', calls: 0, tokens: 900, totalCalls: 3000, totalTokens: 20000, config });
  assert.equal(small.srm, 'routine');
});

test('SRM：调用占比高且量大才算 strategic', () => {
  const hot = inferSrm({ plugin: { name: 'x' }, form: 'execution', calls: 60, tokens: 100, totalCalls: 100, config });
  assert.equal(hot.srm, 'strategic');
  const cold = inferSrm({ plugin: { name: 'x' }, form: 'execution', calls: 40, tokens: 100, totalCalls: 100, config });
  assert.equal(cold.srm, 'routine');
});

test('网关不因常驻工具面大被自动标成 leverage', () => {
  const res = inferSrm({ plugin: { name: 'mcp-gateway' }, form: 'gateway', calls: 1, tokens: 5000, totalCalls: 100, totalTokens: 20000, config });
  assert.notEqual(res.srm, 'leverage');
});

test('命令：只注册 plugin-vitals', () => {
  const seen = [];
  const runtime = { disposers: [], logger: { warn() {} } };
  const sctx = {
    commands: {
      register(definition) {
        seen.push({ name: definition.name, description: definition.description });
        return () => {};
      },
    },
  };
  registerCommand(sctx, runtime);
  assert.deepEqual(seen.map((row) => row.name), ['plugin-vitals']);
  assert.doesNotMatch(seen[0].description, /旧名/);
  assert.equal(runtime.disposers.length, 1);
});
