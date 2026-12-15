import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRuntime } from '../bundle/lib/app/runtime.js';
import { registerRoutes } from '../bundle/lib/contract/routes.js';

function emptyState() {
  return {
    generatedAt: '2026-12-15T00:00:00.000Z',
    profile: { name: 'test' },
    windowDays: 30,
    totals: {
      plugins: 0,
      enabled: 0,
      tools: 0,
      latestTokens: 0,
      headerTokens: 0,
      calls: 0,
      staticTokens: 0,
      byHealth: {},
      bySrm: {},
    },
    forms: null,
    self: null,
    plugins: [],
    sources: {},
    warnings: [],
    admission: null,
    selfBudget: null,
    refused: null,
    persisted: true,
    degradation: null,
    cadence: null,
  };
}

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vitals-routes-'));
  const runtime = createRuntime({ logger: { warn() {} } }, { home, profile: 'test' });
  runtime.state = emptyState();
  runtime.disposers = [];
  const registrations = [];
  const webServer = {
    register(route) {
      registrations.push(route);
      return () => {};
    },
  };
  registerRoutes({ webServer }, runtime);
  return { home, runtime, registrations };
}

function request(method = 'GET', url = '/api/plugin-vitals/state') {
  return { method, url };
}

function response() {
  const headers = {};
  let body = '';
  return {
    statusCode: 0,
    headers,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    end(payload) {
      body += payload ?? '';
    },
    json() {
      return JSON.parse(body);
    },
  };
}

test('新路径与旧路径均显式要求宿主鉴权', () => {
  const { registrations } = setup();
  assert.equal(registrations.length, 2);
  assert.deepEqual(registrations.map((route) => route.path).sort(), [
    '/api/plugin-butler/state',
    '/api/plugin-vitals/state',
  ]);
  for (const route of registrations) {
    assert.equal(route.kind, 'exact');
    assert.equal(route.auth, 'required');
  }
});

test('POST 返回 405，旧路径带 deprecation，新路径不带', async () => {
  const { registrations } = setup();
  const legacy = registrations.find((route) => route.path === '/api/plugin-butler/state');
  const current = registrations.find((route) => route.path === '/api/plugin-vitals/state');

  const legacyRes = response();
  await legacy.handler(request('POST', '/api/plugin-butler/state'), legacyRes);
  assert.equal(legacyRes.statusCode, 405);
  assert.equal(legacyRes.headers.deprecation, 'true');

  const currentRes = response();
  await current.handler(request('POST', '/api/plugin-vitals/state'), currentRes);
  assert.equal(currentRes.statusCode, 405);
  assert.equal(currentRes.headers.deprecation, undefined);
});

test('GET 不再读取 connection 服务，返回只读快照', async () => {
  const { runtime, registrations } = setup();
  // 运行时不提供 connection 服务；若 handler 仍访问它会返回 503 或抛错。
  assert.equal(typeof runtime.ctx?.get, 'undefined');
  const current = registrations.find((route) => route.path === '/api/plugin-vitals/state');
  const res = response();
  await current.handler(request('GET', '/api/plugin-vitals/state'), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  const payload = res.json();
  assert.equal(payload.profile.name, 'test');
  assert.deepEqual(payload.plugins, []);
});
