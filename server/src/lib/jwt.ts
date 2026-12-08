/**
 * Verifies a Supabase JWT locally using Supabase's published JWKS (JSON Web Key Set).
 *
 * Supabase signs access tokens asymmetrically (ES256 / P-256). The public keys are
 * published at https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json and
 * rotated infrequently. We fetch them once per process and cache in memory, avoiding
 * a network round-trip to Supabase Auth on every authenticated request.
 *
 * As a fallback, tokens signed with Supabase's legacy HMAC-SHA256 shared secret
 * (the "legacy JWT Key" that Supabase marks as "still used") are also accepted.
 *
 * Returns the decoded payload (sub = user id, email, role, aal) or null if invalid.
 * Verifies: signature (ES256 via JWKS, or HMAC-SHA256 via legacy JWT Secret),
 * issuer (iss='supabase'), audience (aud='authenticated'), and expiry (exp).
 */
import { createHmac, timingSafeEqual } from 'crypto';

const JWKS_PATH = '/auth/v1/.well-known/jwks.json';

const SUPPBASE_ISSUER = 'supabase';
const SUPPBASE_AUDIENCE = 'authenticated';

type JwtPayload = {
  sub?: string;
  email?: string;
  role?: string;
  aal?: string;
  exp?: number;
  iss?: string;
  aud?: string | string[];
};

/**
 * Verifies a JWT signature using the legacy HMAC-SHA256 shared secret
 * (Supabase's legacy symmetric JWT signing method).
 */
function verifyLegacyHmac(
  signingInput: string,
  sigBytes: Uint8Array,
  jwtSecret: string,
): boolean {
  if (!jwtSecret) {
    return false;
  }
  try {
    const expected = createHmac('sha256', jwtSecret).update(signingInput).digest();
    if (expected.length !== sigBytes.length) {
      return false;
    }
    return timingSafeEqual(expected, sigBytes);
  } catch {
    return false;
  }
}

// In-memory cache of the JWKS, refreshed on TTL expiry or signature failure.
type StoredJwk = {
  kty: string;
  kid: string;
  alg: string;
  crv: string;
  x: string;
  y: string;
};

let jwksCache: { keys: StoredJwk[]; fetchedAt: number } | null = null;
const JWKS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

export async function verifySupabaseJwt(
  token: string,
): Promise<{ sub: string; email: string; role: string; aal: string } | null> {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  if (!supabaseUrl) {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigBytes = base64UrlToBytes(signatureB64);

  // Decode the JWT header to find the algorithm and key id (kid).
  let header: { alg?: string; kid?: string; typ?: string };
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(headerB64)));
  } catch {
    return null;
  }

  let valid = false;

  // Path 1: ES256 via JWKS (modern Supabase signing). Only relevant when the
  // token has a kid we can look up in the JWKS.
  if (header.kid) {
    let jwk: StoredJwk | undefined;
    const now = Date.now();
    if (!jwksCache || now - jwksCache.fetchedAt > JWKS_CACHE_TTL_MS) {
      const refreshed = await fetchJwks();
      if (refreshed) {
        jwksCache = refreshed;
      }
    }
    jwk = jwksCache?.keys.find((k) => k.kid === header.kid);

    // If the key isn't in the cache (key rotation), force a refresh once and retry.
    if (!jwk) {
      const refreshed = await fetchJwks(true);
      if (refreshed) {
        jwksCache = refreshed;
        jwk = jwksCache.keys.find((k) => k.kid === header.kid);
      }
    }

    if (jwk) {
      try {
        // Node's @types/node doesn't list 'jwk' for importKey, but it works at runtime in Node 24.
        const key = await (crypto.subtle as unknown as { importKey: (fmt: string, jwk: unknown, alg: unknown, ext: boolean, usages: string[]) => Promise<CryptoKey> }).importKey(
          'jwk',
          {
            kty: jwk.kty,
            crv: jwk.crv,
            x: jwk.x,
            y: jwk.y,
          },
          { name: 'ECDSA', namedCurve: 'P-256' },
          false,
          ['verify'],
        );
        valid = await crypto.subtle.verify(
          { name: 'ECDSA', hash: 'SHA-256' },
          key,
          sigBytes as BufferSource,
          new TextEncoder().encode(signingInput),
        );
      } catch {
        valid = false;
      }
    }
  }

  // Path 2: HMAC-SHA256 via one or more legacy JWT Secrets (Supabase's "still
  // used" and "previously used" symmetric signing methods). Supabase may list
  // several keys; add each as JWT_SECRET / JWT_SECRET_PREVIOUS in Render env
  // vars. Tried as a fallback when ES256/JWKS is not applicable.
  if (!valid) {
    const hmacSecrets: string[] = [
      process.env.JWT_SECRET,
      process.env.JWT_SECRET_PREVIOUS,
    ]
      .map((s) => s?.trim())
      .filter((s): s is string => Boolean(s));
    for (const jwtSecret of hmacSecrets) {
      if (verifyLegacyHmac(signingInput, sigBytes, jwtSecret)) {
        valid = true;
        break;
      }
    }
  }

  if (!valid) {
    return null;
  }

  // Decode and validate the payload claims.
  let payload: JwtPayload;
  try {
    payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadB64)));
  } catch {
    return null;
  }

  // Verify issuer (Supabase tokens always use iss='supabase').
  if (payload.iss !== SUPPBASE_ISSUER) {
    return null;
  }

  // Verify audience (Supabase access tokens use aud='authenticated').
  const aud = payload.aud;
  const audOk =
    aud === SUPPBASE_AUDIENCE ||
    (Array.isArray(aud) && aud.includes(SUPPBASE_AUDIENCE));
  if (!audOk) {
    return null;
  }

  // Check expiry if present.
  if (payload.exp && Date.now() >= payload.exp * 1000) {
    return null;
  }

  if (!payload.sub || !payload.role) {
    return null;
  }

  return {
    sub: payload.sub,
    email: payload.email ?? '',
    role: payload.role,
    aal: payload.aal ?? 'aal1',
  };
}

/**
 * Fetches the JWKS from Supabase's well-known endpoint.
 * If forceRefresh is true, ignores the cache TTL.
 */
async function fetchJwks(forceRefresh = false): Promise<{ keys: StoredJwk[]; fetchedAt: number } | null> {
  const now = Date.now();
  if (!forceRefresh && jwksCache && now - jwksCache.fetchedAt <= JWKS_CACHE_TTL_MS) {
    return jwksCache;
  }

  try {
    const supabaseUrl = process.env.SUPABASE_URL?.trim();
    if (!supabaseUrl) {
      return null;
    }
    const jwksUrl = `${supabaseUrl}${JWKS_PATH}`;
    const response = await fetch(jwksUrl, { headers: { Accept: 'application/json' } });
    if (!response.ok) {
      return null;
    }
    const json = await response.json() as {
      keys?: Array<Record<string, unknown>>;
    };
    const keys = (json.keys ?? [])
      .filter(
        (k): k is StoredJwk =>
          k.kty === 'EC' &&
          k.crv === 'P-256' &&
          typeof k.kid === 'string' &&
          typeof k.x === 'string' &&
          typeof k.y === 'string',
      )
      .map((k) => ({
        kty: k.kty,
        kid: k.kid,
        alg: typeof k.alg === 'string' ? k.alg : 'ES256',
        crv: k.crv,
        x: k.x,
        y: k.y,
      }));

    if (keys.length === 0) {
      return null;
    }

    return { keys, fetchedAt: now };
  } catch {
    return null;
  }
}

/**
 * Decodes a base64url string to raw bytes.
 */
function base64UrlToBytes(input: string): Uint8Array {
  // base64url -> base64: replace - with +, _ with /, pad with =.
  let base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4 !== 0) {
    base64 += '=';
  }
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Clears the JWKS cache so the next verification fetches fresh keys.
 * Exported for tests.
 */
export function clearJwksCache(): void {
  jwksCache = null;
}
