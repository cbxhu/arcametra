import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { webEnv } from '../config/env';

export const isSupabaseConfigured = Boolean(webEnv.supabaseUrl && webEnv.supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(webEnv.supabaseUrl, webEnv.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
