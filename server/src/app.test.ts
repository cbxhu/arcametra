import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import test from 'node:test';
import { createApp, type AppOptions } from './app.js';
import { clearCandlesCache } from './routes/candles.js';
import { buildQuotaSummary, type ProfileRow } from './services/plans.js';

async function startTestServer(options: AppOptions = {}) {
  const app = createApp(options);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server;
}

async function requestJson(
  server: http.Server,
  path: string,
  init: RequestInit = {},
) {
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const res = await fetch(`http://127.0.0.1:${address.port}${path}`, init);
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, body };
}

function makeProfile(overrides: Partial<ProfileRow> = {}): ProfileRow {
  return {
    id: 'user-1',
    email: 'trader@example.com',
    plan: 'free',
    plan_expires_at: null,
    trial_ends_at: '2020-01-01T00:00:00.000Z',
    telegram_user_id: null,
    created_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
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

test('GET /api/me rejects missing or invalid Bearer token with 401', async () => {
  const server = await startTestServer({
    verifyToken: async (token) => (token === 'valid-token' ? { id: 'user-1', email: 'a@b.com' } : null),
  });
  try {
    const missing = await requestJson(server, '/api/me');
    assert.equal(missing.status, 401);

    const invalid = await requestJson(server, '/api/me', {
      headers: { Authorization: 'Bearer bad-token' },
    });
    assert.equal(invalid.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('GET /api/me returns profile, plan, and remaining quota', async () => {
  const profile = makeProfile({
    trial_ends_at: new Date(Date.now() + 7 * 86400 * 1000).toISOString(),
  });
  const server = await startTestServer({
    verifyToken: async (token) =>
      token === 'valid-token' ? { id: profile.id, email: profile.email } : null,
    meDeps: {
      getProfile: async () => profile,
      getUsage: async () => 4,
    },
  });

  try {
    const { status, body } = await requestJson(server, '/api/me', {
      headers: { Authorization: 'Bearer valid-token' },
    });
    assert.equal(status, 200);
    assert.deepEqual(body.plan, {
      stored: 'free',
      effective: 'pro',
      onTrial: true,
      trialEndsAt: profile.trial_ends_at,
      planExpiresAt: null,
    });
    const quota = body.quota as Record<string, unknown>;
    assert.equal(quota.limit, 15);
    assert.equal(quota.used, 4);
    assert.equal(quota.remaining, 11);
    assert.equal(quota.unlimited, false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('POST /api/analyze enforces monthly quota and refuses at the limit', async () => {
  const freeProfile = makeProfile();
  let used = 4;

  const server = await startTestServer({
    verifyToken: async (token) =>
      token === 'valid-token' ? { id: freeProfile.id, email: freeProfile.email } : null,
    analyzeDeps: {
      getProfile: async () => freeProfile,
      getCandles: async () => [
        { ts: new Date('2024-01-01T00:00:00Z'), open: 2000, high: 2010, low: 1995, close: 2005, volume: 10 },
      ],
      consumeQuota: async (_userId, month, limit) => {
        if (limit !== null && used >= limit) {
          return { allowed: false, quota: buildQuotaSummary(month, limit, used) };
        }
        used += 1;
        return { allowed: true, quota: buildQuotaSummary(month, limit, used) };
      },
      saveAnalysis: async ({ symbol, timeframe, resultJson, explanation }) => ({
        id: 'analysis-1',
        symbol,
        timeframe,
        result_json: resultJson,
        explanation,
        created_at: new Date().toISOString(),
      }),
    },
  });

  try {
    // 5th analysis succeeds
    const okRes = await requestJson(server, '/api/analyze', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ symbol: 'XAUUSD', timeframe: '15m' }),
    });
    assert.equal(okRes.status, 201);
    assert.equal((okRes.body.quota as Record<string, unknown>).remaining, 0);

    // 6th analysis is refused with 403 upgrade message
    const blockedRes = await requestJson(server, '/api/analyze', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ symbol: 'BTCUSDT', timeframe: '1h' }),
    });
    assert.equal(blockedRes.status, 403);
    assert.equal(blockedRes.body.error, 'quota_exceeded');
    assert.match(String(blockedRes.body.message), /Upgrade/i);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('POST /api/analyze rejects unsupported symbols with 400', async () => {
  const server = await startTestServer({
    verifyToken: async () => ({ id: 'user-1', email: 'a@b.com' }),
  });

  try {
    const res = await requestJson(server, '/api/analyze', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ symbol: 'USOIL', timeframe: '15m' }),
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'invalid_symbol');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('GET /tick enforces x-cron-secret without blocking public/API routes', async () => {
  const server = await startTestServer({ cronSecret: 'test-cron-secret' });
  try {
    const missing = await requestJson(server, '/tick');
    assert.equal(missing.status, 401);

    const wrong = await requestJson(server, '/tick', {
      headers: { 'x-cron-secret': 'wrong-secret' },
    });
    assert.equal(wrong.status, 401);

    // /api/me must NOT be intercepted by requireCronSecret
    const meNoAuth = await requestJson(server, '/api/me');
    assert.equal(meNoAuth.status, 401);
    assert.notEqual(meNoAuth.body.message, 'Invalid cron secret');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('GET /api/candles returns engine output and serves subsequent requests from cache', async () => {
  clearCandlesCache();
  let fetchCalls = 0;

  const server = await startTestServer({
    verifyToken: async () => ({ id: 'user-1', email: 'a@b.com' }),
    candlesDeps: {
      getCandles: async (symbol, timeframe) => {
        fetchCalls += 1;
        return [
          {
            symbol,
            timeframe,
            ts: '2024-01-01T00:00:00.000Z',
            open: 100,
            high: 102,
            low: 99,
            close: 101,
            volume: 10,
          },
          {
            symbol,
            timeframe,
            ts: '2024-01-01T00:15:00.000Z',
            open: 101,
            high: 106,
            low: 101,
            close: 105,
            volume: 12,
          },
          {
            symbol,
            timeframe,
            ts: '2024-01-01T00:30:00.000Z',
            open: 105,
            high: 109,
            low: 104,
            close: 108,
            volume: 15,
          },
        ];
      },
    },
  });

  try {
    const first = await requestJson(server, '/api/candles?symbol=BTCUSDT&timeframe=15m', {
      headers: { Authorization: 'Bearer valid-token' },
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.cached, false);
    assert.equal(fetchCalls, 1);
    const engineOutput = first.body.engineOutput as Record<string, unknown>;
    assert.equal(engineOutput.symbol, 'BTCUSDT');
    assert.ok(Array.isArray(engineOutput.zones));

    const second = await requestJson(server, '/api/candles?symbol=BTCUSDT&timeframe=15m', {
      headers: { Authorization: 'Bearer valid-token' },
    });
    assert.equal(second.status, 200);
    assert.equal(second.body.cached, true);
    assert.equal(fetchCalls, 1);
  } finally {
    clearCandlesCache();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
