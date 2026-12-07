import { env } from '../config/env.js';

/**
 * Verifies a Supabase JWT locally using the configured JWT_SECRET.
 * Avoids a network round-trip to Supabase Auth on every authenticated request.
 *
 * Returns the decoded payload (sub = user id, email, role, aal) or null if invalid.
 * Supabase access tokens are HS256-signed JWTs; the JWT_SECRET is shared between
 * the app and Supabase so we can verify the signature ourselves.
 */
export async function verifySupabaseJwt(
  token: string,
): Promise<{ sub: string; email: string; role: string; aal: string } | null> {
  const secret = env.jwtSecret;
  if (!secret) {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }

  try {
    const [headerB64, payloadB64, signatureB64] = parts;

    // Recreate the signing input.
    const signingInput = `${headerB64}.${payloadB64}`;

    // Decode the provided signature (base64url -> bytes).
    const sigBytes = base64UrlToBytes(signatureB64);

    // Compute HMAC-SHA256 over the signing input using JWT_SECRET.
    const keyData = new TextEncoder().encode(secret);
    const cryptoKey = await crypto.subtle.importKey(
      'raw',
      keyData,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const valid = await crypto.subtle.verify(
      'HMAC',
      cryptoKey,
      sigBytes as BufferSource,
      new TextEncoder().encode(signingInput),
    );
    if (!valid) {
      return null;
    }

    const payloadJson = new TextDecoder().decode(base64UrlToBytes(payloadB64));
    const payload = JSON.parse(payloadJson) as {
      sub?: string;
      email?: string;
      role?: string;
      aal?: string;
      exp?: number;
    };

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
