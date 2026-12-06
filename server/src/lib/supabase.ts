import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

let cachedClient: SupabaseClient | null = null;

/**
 * Returns a server-side Supabase client authenticated with the service role key.
 * Returns null if SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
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
