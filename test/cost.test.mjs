import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ownerOf } from '../bundle/lib/ingest/collectors/cost.js';

const ownership = {
  rules: [
    { prefix: 'ops_', owner: 'dsh-ops' },
    { prefix: 'mcp__github__', owner: 'mcp:github' },
  ],
  hostTools: ['read', 'write', 'web_search'],
  unknownOwner: 'unattributed',
};

test('ownerOf：规则前缀优先于宿主清单', () => {
  assert.equal(ownerOf('ops_bash', ownership), 'dsh-ops');
  assert.equal(ownerOf('mcp__github__get_me', ownership), 'mcp:github');
});

test('ownerOf：宿主内置工具归 dsh，不算未归属', () => {
  assert.equal(ownerOf('read', ownership), 'dsh');
  assert.equal(ownerOf('web_search', ownership), 'dsh');
});

test('ownerOf：既无规则也不在宿主清单 → unattributed', () => {
  assert.equal(ownerOf('claudian_read_session', ownership), 'unattributed');
});

test('ownerOf：缺配置时安全退化', () => {
  assert.equal(ownerOf('anything', undefined), 'unattributed');
  assert.equal(ownerOf('anything', { rules: [], hostTools: [] }), 'unattributed');
});
