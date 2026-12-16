function validateTelegramUrl(value: string | undefined): string | null {
  if (!value || !value.trim()) return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith('https://t.me/')) return null;
  return trimmed;
}

type ViteEnv = Record<string, string | undefined>;
const _env: ViteEnv =
  typeof import.meta !== 'undefined' && (import.meta as { env?: ViteEnv }).env
    ? (import.meta as { env: ViteEnv }).env
    : {};

export const telegramConfig = {
  channelUrl: validateTelegramUrl(_env.VITE_TELEGRAM_CHANNEL_URL) ?? null,
  freeBotUrl: validateTelegramUrl(_env.VITE_TELEGRAM_FREE_BOT_URL) ?? null,
  proBotUrl: validateTelegramUrl(_env.VITE_TELEGRAM_PRO_BOT_URL) ?? null,
} as const;

export type PlanTier = 'free' | 'pro' | 'max';

export function getBotUrlForPlan(plan: PlanTier): string | null {
  if (plan === 'free') return telegramConfig.freeBotUrl;
  return telegramConfig.proBotUrl; // pro and max both use pro bot
}

export function getChannelUrl(): string | null {
  return telegramConfig.channelUrl;
}

export function hasChannelUrl(): boolean {
  return !!telegramConfig.channelUrl;
}

export function hasFreeBotUrl(): boolean {
  return !!telegramConfig.freeBotUrl;
}

export function hasProBotUrl(): boolean {
  return !!telegramConfig.proBotUrl;
}