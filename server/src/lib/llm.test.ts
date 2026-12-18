import assert from 'node:assert/strict';
import test from 'node:test';
import {
  generateContent,
  getNvidiaKeyCandidates,
  shouldRotateNvidiaKey,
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
      /NVIDIA NIM is temporarily unavailable/,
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
      /NVIDIA NIM is rate limited/,
    );
  } finally {
    restoreFetch();
  }
});

test('NVIDIA model/endpoint 404 is not treated as a key-rotation event', () => {
  assert.strictEqual(shouldRotateNvidiaKey(404, 'model not found'), false);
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
  const previous = {
    key1: process.env.NVIDIA_API_KEY,
    key2: process.env.NVIDIA_API_KEY_2,
    key3: process.env.NVIDIA_API_KEY_3,
    vision: process.env.NVIDIA_VISION_MODEL,
  };
  delete process.env.NVIDIA_API_KEY;
  delete process.env.NVIDIA_API_KEY_2;
  delete process.env.NVIDIA_API_KEY_3;
  delete process.env.NVIDIA_VISION_MODEL;
  assert.strictEqual(isVisionAvailable(), false);
  if (previous.key1 !== undefined) process.env.NVIDIA_API_KEY = previous.key1;
  if (previous.key2 !== undefined) process.env.NVIDIA_API_KEY_2 = previous.key2;
  if (previous.key3 !== undefined) process.env.NVIDIA_API_KEY_3 = previous.key3;
  if (previous.vision !== undefined) process.env.NVIDIA_VISION_MODEL = previous.vision;
});

test('isVisionAvailable returns true when NVIDIA vision is configured', () => {
  const previousKey = process.env.NVIDIA_API_KEY_2;
  const previousVision = process.env.NVIDIA_VISION_MODEL;
  process.env.NVIDIA_API_KEY_2 = 'test-nvidia-key';
  process.env.NVIDIA_VISION_MODEL = 'meta/llama-3.2-90b-vision-instruct';
  assert.strictEqual(isVisionAvailable(), true);
  if (previousKey === undefined) delete process.env.NVIDIA_API_KEY_2;
  else process.env.NVIDIA_API_KEY_2 = previousKey;
  if (previousVision === undefined) delete process.env.NVIDIA_VISION_MODEL;
  else process.env.NVIDIA_VISION_MODEL = previousVision;
});

test('NVIDIA key candidates preserve slot positions and skip blank or rejected slots', () => {
  assert.deepStrictEqual(
    getNvidiaKeyCandidates(['key-one', 'key-two', 'key-three'], [1]),
    [{ slot: 2, apiKey: 'key-two' }, { slot: 3, apiKey: 'key-three' }],
  );
  assert.deepStrictEqual(
    getNvidiaKeyCandidates(['', 'key-two', 'key-three']),
    [{ slot: 2, apiKey: 'key-two' }, { slot: 3, apiKey: 'key-three' }],
  );
});

test('NVIDIA rotates only for authentication failures, not rate limits or missing models', () => {
  assert.strictEqual(shouldRotateNvidiaKey(401), true);
  assert.strictEqual(shouldRotateNvidiaKey(403, 'invalid API key'), true);
  assert.strictEqual(shouldRotateNvidiaKey(403, 'model access forbidden'), false);
  assert.strictEqual(shouldRotateNvidiaKey(429, 'rate limit exceeded'), false);
  assert.strictEqual(shouldRotateNvidiaKey(404, 'model not found'), false);
});


test('generateContent returns final content without exposing reasoning_content', async () => {
  let sentBody: Record<string, unknown> | undefined;
  setFetch(async (_input, init) => {
    sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(
      JSON.stringify({
        choices: [{
          finish_reason: 'stop',
          message: {
            reasoning_content: 'private reasoning trace',
            content: 'User-facing final answer',
          },
        }],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  });
  try {
    const result = await generateContent({
      model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      chatTemplateKwargs: { enable_thinking: false },
      contents: [{ parts: [{ text: 'Explain this engine evidence.' }] }],
      generationConfig: { maxOutputTokens: 4096 },
    });
    assert.strictEqual(result.text, 'User-facing final answer');
    assert.deepStrictEqual(sentBody?.chat_template_kwargs, { enable_thinking: false });
    assert.strictEqual(sentBody?.max_tokens, 4096);
    assert.ok(!result.text.includes('private reasoning'));
  } finally {
    restoreFetch();
  }
});

test('generateContent reports when Nemotron spends the full token budget without a final answer', async () => {
  setFetch(async () => new Response(
    JSON.stringify({
      choices: [{
        finish_reason: 'length',
        message: { content: '', reasoning_content: 'private reasoning trace' },
      }],
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  ));
  try {
    await assert.rejects(
      generateContent({ contents: [{ parts: [{ text: 'Explain this.' }] }] }),
      /empty final answer.*exhausted its output-token budget/i,
    );
  } finally {
    restoreFetch();
  }
});
