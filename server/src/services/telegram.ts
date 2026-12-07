import { env } from '../config/env.js';

/**
 * Telegram Bot API integration for Max plan subscribers.
 *
 * When a user purchases the Max plan, they receive a private Telegram channel
 * invite link. Inside the channel they are handled by our service bot or a
 * specialized agent.
 *
 * Required Render environment variables:
 *   TELEGRAM_BOT_TOKEN   - bot token from @BotFather
 *   TELEGRAM_MAX_CHAT_ID - private channel (or supergroup) chat id the bot
 *                          administers; used to generate invite links
 *
 * The bot must be an administrator of the target chat with the
 * "Invite Users via Link" permission for createChatInviteLink to work.
 */

export interface TelegramConfig {
  botToken: string;
  maxChatId: string;
}

export function resolveTelegramConfig(): TelegramConfig | null {
  const botToken = env.telegramBotToken;
  const maxChatId = env.telegramMaxChatId;

  if (!botToken || !maxChatId) {
    return null;
  }

  return { botToken, maxChatId };
}

export interface CreateInviteLinkResult {
  inviteLink: string;
  name: string | null;
  expireDate: number | null;
  memberLimit: number | null;
  createsJoinRequest: boolean;
}

/**
 * Creates a single-use (or limited) invite link for the Max plan Telegram
 * channel. Returns null (and does not throw) when Telegram is not configured
 * so payment activation never fails because of a chat misconfiguration.
 */
export async function createChannelInviteLink({
  memberLimit = 1,
  expireInDays = 7,
}: { memberLimit?: number; expireInDays?: number } = {}): Promise<{
  ok: boolean;
  link?: CreateInviteLinkResult;
  error?: string;
}> {
  const cfg = resolveTelegramConfig();
  if (!cfg) {
    return { ok: false, error: 'Telegram not configured (TELEGRAM_BOT_TOKEN / TELEGRAM_MAX_CHAT_ID)' };
  }

  const expireDate = expireInDays > 0 ? Math.floor(Date.now() / 1000) + expireInDays * 86400 : null;

  const body: Record<string, unknown> = {
    chat_id: cfg.maxChatId,
    member_limit: memberLimit,
    creates_join_request: false,
  };
  if (expireDate) {
    body.expire_date = expireDate;
  }

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${cfg.botToken}/createChatInviteLink`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    );

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, error: `Telegram API ${res.status}: ${text}` };
    }

    const data = (await res.json()) as {
      ok?: boolean;
      result?: {
        invite_link?: string;
        name?: string;
        expire_date?: number;
        member_limit?: number;
        creates_join_request?: boolean;
      };
      description?: string;
      error_code?: number;
    };

    if (!data.ok || !data.result) {
      return {
        ok: false,
        error: data.description ?? `Telegram error (code ${data.error_code ?? 'unknown'})`,
      };
    }

    return {
      ok: true,
      link: {
        inviteLink: data.result.invite_link ?? '',
        name: data.result.name ?? null,
        expireDate: data.result.expire_date ?? null,
        memberLimit: data.result.member_limit ?? null,
        createsJoinRequest: data.result.creates_join_request ?? false,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'createChatInviteLink failed',
    };
  }
}

export interface SendMessageResult {
  ok: boolean;
  messageId?: number;
  error?: string;
}

/**
 * Sends a welcome/notification message to the Max plan Telegram channel.
 * Best-effort: never throws.
 */
export async function sendChannelMessage(text: string): Promise<SendMessageResult> {
  const cfg = resolveTelegramConfig();
  if (!cfg) {
    return { ok: false, error: 'Telegram not configured' };
  }

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${cfg.botToken}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: cfg.maxChatId,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
      },
    );

    if (!res.ok) {
      return { ok: false, error: `Telegram API ${res.status}` };
    }

    const data = (await res.json()) as { ok?: boolean; result?: { message_id?: number } };
    if (!data.ok) {
      return { ok: false, error: 'Telegram API returned ok=false' };
    }
    return { ok: true, messageId: data.result?.message_id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'sendMessage failed' };
  }
}

export function isTelegramConfigured(): boolean {
  return resolveTelegramConfig() !== null;
}
