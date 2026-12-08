import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createChannelInviteLink,
  sendChannelMessage,
  isTelegramConfigured,
  resolveTelegramConfig,
} from './telegram.js';

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = globalThis.fetch;

function setEnv(vars: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(vars)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

function restoreEnv() {
  for (const key of Object.keys(ORIGINAL_ENV)) {
    process.env[key] = ORIGINAL_ENV[key];
  }
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) {
      delete process.env[key];
    }
  }
}

function mockFetch(handler: (url: string, init: RequestInit) => Promise<Response>) {
  globalThis.fetch = handler as unknown as typeof fetch;
}

function restoreFetch() {
  globalThis.fetch = ORIGINAL_FETCH;
}

test('resolveTelegramConfig returns null when env vars are missing', () => {
  restoreEnv();
  setEnv({ TELEGRAM_BOT_TOKEN: '', TELEGRAM_MAX_CHAT_ID: '' });
  // Re-read env requires re-import; instead test via isTelegramConfigured + resolve behavior indirectly.
  assert.equal(isTelegramConfigured(), false);
  restoreEnv();
});

test('isTelegramConfigured returns true when both env vars are set', () => {
  setEnv({ TELEGRAM_BOT_TOKEN: '123:ABC', TELEGRAM_MAX_CHAT_ID: '-100123456' });
  assert.equal(isTelegramConfigured(), true);
  restoreEnv();
});

test('isTelegramConfigured returns false when only token is set', () => {
  setEnv({ TELEGRAM_BOT_TOKEN: '123:ABC', TELEGRAM_MAX_CHAT_ID: '' });
  assert.equal(isTelegramConfigured(), false);
  restoreEnv();
});

test('createChannelInviteLink returns error when Telegram not configured', async () => {
  restoreEnv();
  setEnv({ TELEGRAM_BOT_TOKEN: '', TELEGRAM_MAX_CHAT_ID: '' });
  const result = await createChannelInviteLink();
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /Telegram not configured/);
  restoreEnv();
});

test('createChannelInviteLink parses a successful invite link', async () => {
  setEnv({ TELEGRAM_BOT_TOKEN: '123:ABC', TELEGRAM_MAX_CHAT_ID: '-100123456' });
  mockFetch(async (_url, init) => {
    assert.equal(init.method, 'POST');
    const body = JSON.parse(init.body as string);
    assert.equal(body.chat_id, '-100123456');
    assert.equal(body.member_limit, 1);
    assert.equal(body.creates_join_request, false);
    assert.ok(body.expire_date > 0);
    return new Response(
      JSON.stringify({
        ok: true,
        result: {
          invite_link: 'https://t.me/+abc123def',
          name: 'Arcametra Max',
          expire_date: body.expire_date,
          member_limit: 1,
          creates_join_request: false,
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  });

  const result = await createChannelInviteLink({ memberLimit: 1, expireInDays: 7 });
  restoreFetch();
  restoreEnv();

  assert.equal(result.ok, true);
  assert.equal(result.link?.inviteLink, 'https://t.me/+abc123def');
  assert.equal(result.link?.name, 'Arcametra Max');
  assert.equal(result.link?.memberLimit, 1);
  assert.equal(result.link?.createsJoinRequest, false);
});

test('createChannelInviteLink returns error on non-ok Telegram response', async () => {
  setEnv({ TELEGRAM_BOT_TOKEN: '123:ABC', TELEGRAM_MAX_CHAT_ID: '-100123456' });
  mockFetch(async () => {
    return new Response(
      JSON.stringify({ ok: false, error_code: 400, description: 'Chat not found' }),
      { status: 400, headers: { 'content-type': 'application/json' } },
    );
  });

  const result = await createChannelInviteLink();
  restoreFetch();
  restoreEnv();

  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /Chat not found/);
});

test('sendChannelMessage sends to the max chat id', async () => {
  setEnv({ TELEGRAM_BOT_TOKEN: '123:ABC', TELEGRAM_MAX_CHAT_ID: '-100123456' });
  let capturedBody: Record<string, unknown> = {};
  mockFetch(async (_url, init) => {
    assert.equal(init.method, 'POST');
    capturedBody = JSON.parse(init.body as string) as Record<string, unknown>;
    return new Response(
      JSON.stringify({ ok: true, result: { message_id: 42 } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  });

  const result = await sendChannelMessage('Hello <b>Max</b> subscriber!');
  restoreFetch();
  restoreEnv();

  assert.equal(result.ok, true);
  assert.equal(result.messageId, 42);
  assert.equal(capturedBody.chat_id, '-100123456');
  assert.equal(capturedBody.parse_mode, 'HTML');
  assert.equal(capturedBody.text, 'Hello <b>Max</b> subscriber!');
  assert.equal(capturedBody.disable_web_page_preview, true);
});

test('sendChannelMessage returns error when not configured', async () => {
  restoreEnv();
  setEnv({ TELEGRAM_BOT_TOKEN: '', TELEGRAM_MAX_CHAT_ID: '' });
  const result = await sendChannelMessage('hi');
  assert.equal(result.ok, false);
  restoreEnv();
});
