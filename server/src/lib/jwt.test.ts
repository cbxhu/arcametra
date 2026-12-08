import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { createHmac } from 'node:crypto';
import { verifySupabaseJwt, clearJwksCache } from './jwt.js';

/**
 * Helpers to build and sign ES256 (P-256) JWTs for testing the JWKS verifier.
 * Supabase signs access tokens asymmetrically (ES256 / P-256); public keys come
 * from the JWKS endpoint. These tests mock fetch to return a test JWKS.
 */

type TestJwk = {
  kty: string;
  kid: string;
  alg: string;
  crv: string;
  x: string;
  y: string;
  key_ops?: string[];
};

let testPrivateKey: CryptoKey;
let testPublicJwk: TestJwk;
const TEST_KID = 'test-kid-123';
let originalFetch: typeof globalThis.fetch = globalThis.fetch;

async function buildKeyPair(): Promise<void> {
  const { privateKey, publicKey } = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign', 'verify'],
  );
  testPrivateKey = privateKey;
  const exported = (await crypto.subtle.exportKey('jwk', publicKey)) as JsonWebKey;
  testPublicJwk = {
    kty: exported.kty!,
    kid: TEST_KID,
    alg: exported.alg ?? 'ES256',
    crv: exported.crv!,
    x: exported.x!,
    y: exported.y!,
    key_ops: ['verify'],
  };
}

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function jsonB64(obj: unknown): string {
  return base64UrlEncodeBytes(new TextEncoder().encode(JSON.stringify(obj)));
}

async function signJwt(payload: Record<string, unknown>, opts?: { kid?: string; expired?: boolean }): Promise<string> {
  const header = {
    alg: 'ES256',
    typ: 'JWT',
    kid: opts?.kid ?? TEST_KID,
  };
  const now = Math.floor(Date.now() / 1000);
  const body = {
    sub: 'user-123',
    email: 'test@example.com',
    role: 'authenticated',
    aal: 'aal1',
    iss: 'supabase',
    aud: 'authenticated',
    exp: opts?.expired ? now - 100 : now + 3600,
    ...payload,
  };
  const signingInput = `${jsonB64(header)}.${jsonB64(body)}`;
  const sigBytes = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    testPrivateKey,
    new TextEncoder().encode(signingInput),
  );
  const signature = base64UrlEncodeBytes(new Uint8Array(sigBytes));
  return `${signingInput}.${signature}`;
}

describe('verifySupabaseJwt (JWKS / ES256)', () => {
  let originalFetch: typeof fetch;
  let jwksResponse: Response | null = null;
  let originalSupabaseUrl: string | undefined;

  beforeEach(async () => {
    clearJwksCache();
    await buildKeyPair();
    originalFetch = globalThis.fetch as typeof fetch;
    originalSupabaseUrl = process.env.SUPABASE_URL;
    process.env.SUPABASE_URL = 'https://test-project.supabase.co';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jwksResponse = null;
    if (originalSupabaseUrl !== undefined) {
      process.env.SUPABASE_URL = originalSupabaseUrl;
    } else {
      delete process.env.SUPABASE_URL;
    }
  });

  function mockJwks(keys: TestJwk[]): void {
    jwksResponse = new Response(JSON.stringify({ keys }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    globalThis.fetch = async () => jwksResponse! as Response;
  }

  it('accepts a valid ES256 token with correct iss/aud', async () => {
    mockJwks([testPublicJwk]);
    const token = await signJwt({});
    const result = await verifySupabaseJwt(token);
    assert.ok(result);
    assert.equal(result.sub, 'user-123');
    assert.equal(result.email, 'test@example.com');
    assert.equal(result.role, 'authenticated');
    assert.equal(result.aal, 'aal1');
  });

  it('rejects an expired token', async () => {
    mockJwks([testPublicJwk]);
    const token = await signJwt({}, { expired: true });
    const result = await verifySupabaseJwt(token);
    assert.equal(result, null);
  });

  it('rejects a token signed with a wrong key (different kid / key)', async () => {
    mockJwks([testPublicJwk]);
    const { privateKey: wrongPriv } = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign'],
    );
    const header = { alg: 'ES256', typ: 'JWT', kid: 'wrong-kid' };
    const now = Math.floor(Date.now() / 1000);
    const body = {
      sub: 'user-123', email: 'test@example.com', role: 'authenticated',
      iss: 'supabase', aud: 'authenticated', exp: now + 3600,
    };
    const signingInput = `${jsonB64(header)}.${jsonB64(body)}`;
    const sig = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      wrongPriv,
      new TextEncoder().encode(signingInput),
    );
    const wrongToken = `${signingInput}.${base64UrlEncodeBytes(new Uint8Array(sig))}`;
    const result = await verifySupabaseJwt(wrongToken);
    assert.equal(result, null);
  });

  it('rejects a token with wrong audience', async () => {
    mockJwks([testPublicJwk]);
    const token = await signJwt({ aud: 'other-audience' });
    const result = await verifySupabaseJwt(token);
    assert.equal(result, null);
  });

  it('rejects a token with wrong issuer', async () => {
    mockJwks([testPublicJwk]);
    const token = await signJwt({ iss: 'not-supabase' });
    const result = await verifySupabaseJwt(token);
    assert.equal(result, null);
  });

  it('rejects a malformed token', async () => {
    mockJwks([testPublicJwk]);
    assert.equal(await verifySupabaseJwt('not-a-jwt'), null);
    assert.equal(await verifySupabaseJwt('a.b'), null);
    assert.equal(await verifySupabaseJwt(''), null);
  });

  it('returns null when JWKS fetch fails', async () => {
    globalThis.fetch = async () => {
      throw new Error('network down');
    };
    const token = await signJwt({});
    const result = await verifySupabaseJwt(token);
    assert.equal(result, null);
  });

  it('reads aal from the token for MFA checks', async () => {
    mockJwks([testPublicJwk]);
    const token = await signJwt({ aal: 'aal2' });
    const result = await verifySupabaseJwt(token);
    assert.ok(result);
    assert.equal(result.aal, 'aal2');
  });
});

describe('verifySupabaseJwt (legacy HMAC-SHA256 fallback)', () => {
  const legacySecret = 'supabase-legacy-jwt-secret-test';

  function signLegacyHmac(payload: Record<string, unknown>): string {
    const header = { alg: 'HS256', typ: 'JWT' };
    const body = {
      sub: 'user-123',
      email: 'test@example.com',
      role: 'authenticated',
      iss: 'supabase',
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...payload,
    };
    const signingInput = `${jsonB64(header)}.${jsonB64(body)}`;
    const sig = createHmac('sha256', legacySecret)
      .update(signingInput)
      .digest();
    return `${signingInput}.${base64UrlEncodeBytes(sig)}`;
  }

  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://test-project.supabase.co';
    process.env.JWT_SECRET = legacySecret;
    // Ensure JWKS fetch fails so we exercise the HMAC fallback path.
    globalThis.fetch = async () => {
      throw new Error('jwks down');
    };
    clearJwksCache();
  });

  afterEach(() => {
    delete process.env.JWT_SECRET;
    delete process.env.SUPABASE_URL;
    globalThis.fetch = originalFetch;
    clearJwksCache();
  });

  it('accepts a valid HMAC-SHA256 token signed with the legacy secret', async () => {
    const token = signLegacyHmac({});
    const result = await verifySupabaseJwt(token);
    assert.ok(result);
    assert.equal(result.sub, 'user-123');
    assert.equal(result.role, 'authenticated');
  });

  it('rejects an HMAC-SHA256 token signed with a wrong secret', async () => {
    const token = signLegacyHmac({});
    const wrongSig = createHmac('sha256', 'wrong-secret')
      .update(token.split('.').slice(0, 2).join('.'))
      .digest();
    const badToken = `${token.split('.').slice(0, 2).join('.')}.${base64UrlEncodeBytes(wrongSig)}`;
    const result = await verifySupabaseJwt(badToken);
    assert.equal(result, null);
  });

  it('rejects an expired HMAC-SHA256 token', async () => {
    const expired = signLegacyHmac({ exp: Math.floor(Date.now() / 1000) - 3600 });
    const result = await verifySupabaseJwt(expired);
    assert.equal(result, null);
  });

  it('rejects an HMAC-SHA256 token with wrong audience', async () => {
    const token = signLegacyHmac({ aud: 'other-audience' });
    const result = await verifySupabaseJwt(token);
    assert.equal(result, null);
  });

  it('rejects an HMAC-SHA256 token with wrong issuer', async () => {
    const token = signLegacyHmac({ iss: 'not-supabase' });
    const result = await verifySupabaseJwt(token);
    assert.equal(result, null);
  });

  it('returns null when JWT_SECRET is not configured', async () => {
    delete process.env.JWT_SECRET;
    const token = signLegacyHmac({});
    const result = await verifySupabaseJwt(token);
    assert.equal(result, null);
    process.env.JWT_SECRET = legacySecret;
  });

  it('accepts an HMAC-SHA256 token signed with JWT_SECRET_PREVIOUS', async () => {
    const previousSecret = 'supabase-previous-jwt-secret-test';
    process.env.JWT_SECRET_PREVIOUS = previousSecret;

    const header = { alg: 'HS256', typ: 'JWT' };
    const body = {
      sub: 'user-456',
      email: 'prev@example.com',
      role: 'authenticated',
      iss: 'supabase',
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600,
    };
    const signingInput = `${jsonB64(header)}.${jsonB64(body)}`;
    const sig = createHmac('sha256', previousSecret)
      .update(signingInput)
      .digest();
    const token = `${signingInput}.${base64UrlEncodeBytes(sig)}`;

    const result = await verifySupabaseJwt(token);
    assert.ok(result);
    assert.equal(result.sub, 'user-456');

    delete process.env.JWT_SECRET_PREVIOUS;
  });

  it('accepts an HMAC-SHA256 token signed with JWT_SECRET_PREVIOUS when JWT_SECRET is wrong', async () => {
    const previousSecret = 'supabase-previous-jwt-secret-test';
    process.env.JWT_SECRET_PREVIOUS = previousSecret;
    delete process.env.JWT_SECRET;

    const header = { alg: 'HS256', typ: 'JWT' };
    const body = {
      sub: 'user-789',
      email: 'prev2@example.com',
      role: 'authenticated',
      iss: 'supabase',
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 3600,
    };
    const signingInput = `${jsonB64(header)}.${jsonB64(body)}`;
    const sig = createHmac('sha256', previousSecret)
      .update(signingInput)
      .digest();
    const token = `${signingInput}.${base64UrlEncodeBytes(sig)}`;

    const result = await verifySupabaseJwt(token);
    assert.ok(result);
    assert.equal(result.sub, 'user-789');

    delete process.env.JWT_SECRET_PREVIOUS;
  });
});
