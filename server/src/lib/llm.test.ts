import assert from 'node:assert/strict';
import test from 'node:test';
import {
  generateContent,
  getLlmProviderOrder,
  generateStrictJson,
  isVisionAvailable,
  checkUserCooldown,
  llmFriendlyError,
  LLMProviderError,
  clearDailyCapForTests,
  clearUserCooldowns,
  dailyCapRemaining,
  setDailyCapOverride,
} from './llm.js';

const originalFetch = globalThis.fetch as typeof globalThis.fetch;

function setFetch(mock: typeof globalThis.fetch): void {
  globalThis.fetch = mock;
}

function restoreFetch(): void {
  globalThis.fetch = originalFetch;
}

test.beforeEach(() => {
  clearDailyCapForTests();
  clearUserCooldowns();
});

test.afterEach(() => {
  restoreFetch();
});

test('generateContent returns text on HTTP 200', async () => {
  setFetch(async () => {
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'Hello from NIM' } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  });
  try {
    const result = await generateContent({ contents: [{ parts: [{ text: 'hi' }] }] });
    assert.strictEqual(result.text, 'Hello from NIM');
    assert.ok(typeof result.model === 'string' && result.model.length > 0);
  } finally {
    restoreFetch();
  }
});

test('generateContent throws friendly error on HTTP 500 (no raw details leaked)', async () => {
  setFetch(async () => new Response('internal server error', { status: 500 }));
  try {
    await assert.rejects(
      generateContent({ contents: [{ parts: [{ text: 'hi' }] }] }),
      /Analysis is temporarily unavailable/,
    );
  } finally {
    restoreFetch();
  }
});

test('generateContent throws friendly busy message on HTTP 429', async () => {
  setFetch(async () => new Response('rate limited', { status: 429 }));
  try {
    await assert.rejects(
      generateContent({ contents: [{ parts: [{ text: 'hi' }] }] }),
      /Analysis is busy/,
    );
  } finally {
    restoreFetch();
  }
});

test('generateContent auto-recovers on 404 via models list (called once per process)', async () => {
  let calls = 0;
  setFetch(async (input: RequestInfo | URL) => {
    const url = String(input);
    calls += 1;
    if (url.includes('/chat/completions')) {
      // First call: 404 (model not found), second call: 200
      if (calls === 1) {
        return new Response(
          JSON.stringify({ error: { message: 'model not found', code: 404 } }),
          { status: 404, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'recovered text' } }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.endsWith('/models')) {
      return new Response(
        JSON.stringify({
          data: [{ id: 'meta/llama-3.2-90b-vision-instruct' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response('not found', { status: 404 });
  });
  try {
    const result = await generateContent({
      contents: [{ parts: [{ text: 'hi' }] }],
      requireVision: true,
    });
    assert.strictEqual(result.text, 'recovered text');
    // generateContent (404) + models + generateContent retry (200)
    assert.strictEqual(calls, 3);
  } finally {
    restoreFetch();
  }
});

test('generateContent does not auto-recover on non-404 errors', async () => {
  setFetch(async () => new Response('bad request', { status: 400 }));
  try {
    await assert.rejects(
      generateContent({ contents: [{ parts: [{ text: 'hi' }] }] }),
      /Analysis could not be completed/,
    );
  } finally {
    restoreFetch();
  }
});

test('generateStrictJson validates and repairs invalid JSON', async () => {
  let calls = 0;
  setFetch(async () => {
    calls += 1;
    if (calls === 1) {
      // First call: invalid JSON
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'not json at all' } }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    // Second call (repair): valid JSON
    return new Response(
      JSON.stringify({ choices: [{ message: { content: '{"key":"value"}' } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  });
  try {
    const result = await generateStrictJson({
      contents: [{ parts: [{ text: 'give me json' }] }],
      jsonSchema: { type: 'object', required: ['key'], properties: { key: { type: 'string' } } },
    });
    assert.deepStrictEqual(result.parsed, { key: 'value' });
    assert.strictEqual(calls, 2);
  } finally {
    restoreFetch();
  }
});

test('generateStrictJson throws friendly error when JSON stays invalid after repair', async () => {
  setFetch(async () => {
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'still not json' } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  });
  try {
    await assert.rejects(
      generateStrictJson({
        contents: [{ parts: [{ text: 'give me json' }] }],
        jsonSchema: { type: 'object', required: ['key'], properties: { key: { type: 'string' } } },
      }),
      /invalid JSON/,
    );
  } finally {
    restoreFetch();
  }
});

test('checkUserCooldown enforces per-user cooldown', () => {
  assert.ok(checkUserCooldown('user1', 10000).ok);
  const second = checkUserCooldown('user1', 10000);
  assert.ok(!second.ok);
  assert.ok(second.retryAfterMs > 0 && second.retryAfterMs <= 10000);
  assert.ok(checkUserCooldown('user2', 10000).ok);
});

test('llmFriendlyError does not leak raw provider JSON', () => {
  const raw = { error: { code: 400, message: 'internal secret detail', status: 'INVALID' } };
  const err = new Error(JSON.stringify(raw));
  const { message } = llmFriendlyError(err);
  assert.ok(!message.includes('internal secret'));
  assert.ok(!message.includes('INVALID'));
  assert.ok(message.length < 120);
});

test('llmFriendlyError preserves friendly LLMProviderError message', () => {
  const err = new LLMProviderError('Analysis is busy, try again in a minute.', {
    statusCode: 429,
    isRetryable: true,
    friendly: true,
  });
  const { statusCode, message } = llmFriendlyError(err);
  assert.strictEqual(statusCode, 429);
  assert.strictEqual(message, 'Analysis is busy, try again in a minute.');
});

test('daily cap blocks requests after limit', async () => {
  setDailyCapOverride(1);
  setFetch(async () => {
    return new Response(
      JSON.stringify({ choices: [{ message: { content: 'ok' } }] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  });
  try {
    assert.strictEqual(dailyCapRemaining(), 1);
    await generateContent({ contents: [{ parts: [{ text: 'hi' }] }] });
    assert.strictEqual(dailyCapRemaining(), 0);
    await assert.rejects(
      generateContent({ contents: [{ parts: [{ text: 'hi' }] }] }),
      /daily cap/,
    );
  } finally {
    restoreFetch();
  }
});

test('isVisionAvailable returns false when no vision credentials configured', () => {
  assert.strictEqual(isVisionAvailable(), false);
});

test('isVisionAvailable returns true when Groq vision configured', () => {
  process.env.GROQ_API_KEY = 'test-groq-key';
  process.env.GROQ_VISION_MODEL = 'qwen-2.5-vl';
  assert.strictEqual(isVisionAvailable(), true);
  delete process.env.GROQ_API_KEY;
  delete process.env.GROQ_VISION_MODEL;
});

test('provider fallback order prefers the configured primary and uses the other configured key', () => {
  assert.deepStrictEqual(
    getLlmProviderOrder({ preferred: 'groq', groqAvailable: true, nvidiaAvailable: true }),
    ['groq', 'nvidia'],
  );
  assert.deepStrictEqual(
    getLlmProviderOrder({ preferred: 'nvidia', groqAvailable: true, nvidiaAvailable: true }),
    ['nvidia', 'groq'],
  );
  assert.deepStrictEqual(
    getLlmProviderOrder({ preferred: 'groq', groqAvailable: false, nvidiaAvailable: true }),
    ['nvidia'],
  );
  assert.deepStrictEqual(
    getLlmProviderOrder({ groqAvailable: false, nvidiaAvailable: false }),
    [],
  );
});
