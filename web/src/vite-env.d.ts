/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  readonly VITE_API_URL: string;
  readonly VITE_TELEGRAM_CHANNEL_URL: string;
  readonly VITE_TELEGRAM_FREE_BOT_URL: string;
  readonly VITE_TELEGRAM_PRO_BOT_URL: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}