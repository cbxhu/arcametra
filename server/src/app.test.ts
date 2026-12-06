import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import test from 'node:test';
import { createApp } from './app.js';

async function startTestServer() {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

async function requestJson(server: http.Server, path: string) {
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const res = await fetch(`http://127.0.0.1:${address.port}${path}`);
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

test('GET /health reports not_configured when Supabase env vars are absent', async () => {
  const server = await startTestServer();
  try {
    const { status, body } = await requestJson(server, '/health');
    assert.equal(status, 503);
    assert.equal(body.ok, false);
    assert.equal(body.service, 'arcametra-server');
    assert.equal(body.supabase, 'not_configured');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('unknown routes return 404 JSON', async () => {
  const server = await startTestServer();
  try {
    const { status, body } = await requestJson(server, '/does-not-exist');
    assert.equal(status, 404);
    assert.equal(body.error, 'Not found');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
