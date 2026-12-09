import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

let cachedClient: SupabaseClient | null = null;
let testClient: SupabaseClient | null = null;

/**
 * Sets a mock Supabase admin client for testing.
 * Only works in test environment (when NODE_ENV=test or vitest/jest is running).
 */
export function setTestSupabaseAdmin(client: SupabaseClient | null): void {
  if (process.env.NODE_ENV === 'test' || process.env.VITEST || process.env.JEST_WORKER_ID) {
    testClient = client;
    cachedClient = null; // Clear cached client so test client is used
  }
}

/**
 * Resets the test Supabase admin client.
 */
export function resetTestSupabaseAdmin(): void {
  testClient = null;
}

export interface KeyInspection {
  valid: boolean;
  reason?: string;
}

/**
 * Checks whether a configured Supabase server key appears to be a service_role/secret key
 * rather than an anon/publishable browser key.
 */
export function inspectServiceRoleKey(key: string): KeyInspection {
  const trimmed = key.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Missing SUPABASE_SERVICE_ROLE_KEY' };
  }

  if (trimmed.startsWith('sb_publishable_')) {
    return {
      valid: false,
      reason: 'SUPABASE_SERVICE_ROLE_KEY is a publishable key; use the service_role / sb_secret key instead',
    };
  }

  const parts = trimmed.split('.');
  if (parts.length === 3) {
    try {
      const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
      const payload = JSON.parse(payloadJson) as { role?: unknown };
      if (typeof payload.role === 'string' && payload.role !== 'service_role') {
        return {
          valid: false,
          reason: `SUPABASE_SERVICE_ROLE_KEY has JWT role "${payload.role}" instead of "service_role"`,
        };
      }
    } catch {
      // Non-JSON or opaque token; let Supabase validate it.
    }
  }

  return { valid: true };
}

/**
 * Returns a server-side Supabase client authenticated with the service role key.
 * Returns null if SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing.
 * In test environment, returns the test client if set via setTestSupabaseAdmin().
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  // In tests, return the test client if set
  if (testClient) {
    return testClient;
  }
  if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return cachedClient;
}

export interface SupabaseHealthResult {
  connected: boolean;
  configured: boolean;
  error?: string;
}

/**
 * Performs a minimal read against Postgres to verify Supabase connectivity with negligible egress.
 */
export async function checkSupabaseConnection(): Promise<SupabaseHealthResult> {
  const client = getSupabaseAdmin();
  if (!client) {
    return {
      connected: false,
      configured: false,
      error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY',
    };
  }

  const keyCheck = inspectServiceRoleKey(env.supabaseServiceRoleKey);
  if (!keyCheck.valid) {
    return {
      connected: false,
      configured: true,
      error: keyCheck.reason,
    };
  }

  const { error } = await client
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .limit(1);

  if (error) {
    return {
      connected: false,
      configured: true,
      error: error.message,
    };
  }

  return {
    connected: true,
    configured: true,
  };
}
