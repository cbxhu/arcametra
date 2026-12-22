import dotenv from 'dotenv';

dotenv.config();

function parsePort(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
    return fallback;
  }
  return parsed;
}

function parsePositiveNumber(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

/**
 * Normalizes copied secret values by removing zero-width characters, outer whitespace,
 * matching surrounding quotes, and an accidental `KEY=` prefix.
 */
export function normalizeSecret(raw: string | undefined, envKey?: string): string {
  if (!raw) return '';
  let value = raw.replace(/[\u200B-\u200D\uFEFF\r\n]/g, '').trim();

  const stripQuotes = (input: string): string => {
    if (
      input.length >= 2 &&
      ((input.startsWith('"') && input.endsWith('"')) ||
        (input.startsWith("'") && input.endsWith("'")))
    ) {
      return input.slice(1, -1).trim();
    }
    return input;
  };

  value = stripQuotes(value);
  if (envKey && value.startsWith(`${envKey}=`)) {
    value = stripQuotes(value.slice(envKey.length + 1).trim());
  }
  return value;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parsePort(process.env.PORT, 3000),
  allowedOrigins: parseOrigins(process.env.ALLOWED_ORIGIN),

  supabaseUrl: process.env.SUPABASE_URL?.trim() ?? '',
  supabaseServiceRoleKey: normalizeSecret(
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    'SUPABASE_SERVICE_ROLE_KEY',
  ),

  cronSecret: normalizeSecret(process.env.CRON_SECRET, 'CRON_SECRET'),

  priceProUsd: parsePositiveNumber(process.env.PRICE_PRO_USD, 10),
  priceMaxUsd: parsePositiveNumber(process.env.PRICE_MAX_USD, 50),

  // Direct USDT subscriptions. Wallets are public receiving addresses; RPC/API
  // credentials remain server-side and must never use a VITE_ prefix.
  usdtBep20Wallet: process.env.USDT_BEP20_WALLET?.trim() ?? '',
  usdtErc20Wallet: process.env.USDT_ERC20_WALLET?.trim() ?? '',
  usdtTrc20Wallet: process.env.USDT_TRC20_WALLET?.trim() ?? '',
  bscRpcUrl: process.env.BSC_RPC_URL?.trim() || 'https://bsc-dataseed.binance.org',
  ethereumRpcUrl: process.env.ETHEREUM_RPC_URL?.trim() || 'https://cloudflare-eth.com',
  tronGridApiKey: normalizeSecret(process.env.TRONGRID_API_KEY, 'TRONGRID_API_KEY'),

  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN?.trim() ?? '',
  telegramContactChatId: process.env.TELEGRAM_CONTACT_CHAT_ID?.trim() ?? '',
  telegramBotSecret: normalizeSecret(process.env.TELEGRAM_BOT_SECRET, 'TELEGRAM_BOT_SECRET'),

  superAdminEmail: process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase() ?? '',
  newsApiKey: process.env.NEWS_API_KEY?.trim() ?? '',
  fredApiKey: normalizeSecret(process.env.FRED_API_KEY, 'FRED_API_KEY'),
  twelveDataApiKey: normalizeSecret(process.env.TWELVE_DATA_API_KEY, 'TWELVE_DATA_API_KEY'),

  // NVIDIA NIM only. Keys stay server-side and are never exposed to the browser.
  nvidiaApiKey: normalizeSecret(process.env.NVIDIA_API_KEY, 'NVIDIA_API_KEY'),
  nvidiaApiKey2: normalizeSecret(process.env.NVIDIA_API_KEY_2, 'NVIDIA_API_KEY_2'),
  nvidiaApiKey3: normalizeSecret(process.env.NVIDIA_API_KEY_3, 'NVIDIA_API_KEY_3'),
  nvidiaApiKeys: [
    normalizeSecret(process.env.NVIDIA_API_KEY, 'NVIDIA_API_KEY'),
    normalizeSecret(process.env.NVIDIA_API_KEY_2, 'NVIDIA_API_KEY_2'),
    normalizeSecret(process.env.NVIDIA_API_KEY_3, 'NVIDIA_API_KEY_3'),
  ],
  nvidiaBaseUrl: process.env.NVIDIA_BASE_URL?.trim() || 'https://integrate.api.nvidia.com/v1',
  nvidiaVisionModel: process.env.NVIDIA_VISION_MODEL?.trim() || '',
  nvidiaTextModel: process.env.NVIDIA_TEXT_MODEL?.trim() || '',
  llmDailyCap: parsePositiveNumber(process.env.LLM_DAILY_CAP, 300),
} as const;
