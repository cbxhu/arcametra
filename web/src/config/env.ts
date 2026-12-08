function normalizeApiUrl(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return 'http://localhost:3000';
  const withScheme =
    /^https?:\/\//i.test(trimmed)
      ? trimmed
      : trimmed.startsWith('localhost') || trimmed.startsWith('127.0.0.1')
        ? `http://${trimmed}`
        : `https://${trimmed}`;
  return withScheme.replace(/\/+$/, '');
}

type ViteEnv = Record<string, string | undefined>;
const _env: ViteEnv =
  typeof import.meta !== 'undefined' && (import.meta as { env?: ViteEnv }).env
    ? (import.meta as { env: ViteEnv }).env
    : {};
export const webEnv = {
  supabaseUrl: _env.VITE_SUPABASE_URL?.trim() ?? '',
  supabaseAnonKey: _env.VITE_SUPABASE_ANON_KEY?.trim() ?? '',
  apiUrl: normalizeApiUrl(_env.VITE_API_URL),
} as const;
