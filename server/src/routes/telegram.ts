import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import type { AuthenticatedRequest, AuthenticatedUser } from '../middleware/auth.js';
import {
  ensureProfile,
  resolveEffectivePlan,
  type ProfileRow,
} from '../services/plans.js';
import {
  createChannelInviteLink,
  isTelegramConfigured,
} from '../services/telegram.js';

export interface TelegramRouteDeps {
  getProfile?: (user: AuthenticatedUser) => Promise<ProfileRow>;
  createInviteLink?: (
    opts: { memberLimit?: number; expireInDays?: number },
  ) => Promise<{
    ok: boolean;
    link?: { inviteLink: string };
    error?: string;
  }>;
}

const PROFILE_COLUMNS =
  'id, email, plan, plan_expires_at, telegram_user_id, telegram_channel_link, telegram_channel_link_created_at, telegram_channel_link_expires_at, is_super_admin, created_at';

export function createTelegramRouter(deps: TelegramRouteDeps = {}) {
  const router = Router();

  /**
   * GET /api/telegram/channel-link
   *
   * Returns the user's Max plan Telegram channel invite link.
   * - Requires an active Max plan (effective plan === 'max').
   * - If a link is already stored, returns it.
   * - Otherwise creates a new invite link via the Telegram Bot API, stores it,
   *   and returns it.
   */
  router.get('/telegram/channel-link', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    try {
      let profile: ProfileRow;
      const supabase = getSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'supabase_not_configured' });
        return;
      }

      if (deps.getProfile) {
        profile = await deps.getProfile(user);
      } else {
        profile = await ensureProfile(supabase, user);
      }

      const planInfo = resolveEffectivePlan(profile);
      if (planInfo.effectivePlan !== 'max') {
        res.status(403).json({
          error: 'max_plan_required',
          message: 'Telegram channel access is only available to Max plan subscribers.',
        });
        return;
      }

      // Return existing link if present and not expired.
      if (profile.telegram_channel_link) {
        const expiresRaw = profile.telegram_channel_link_expires_at ?? null;
        const expiresMs = expiresRaw ? Date.parse(expiresRaw) : null;
        const isExpired =
          expiresMs !== null && Number.isFinite(expiresMs) && expiresMs <= Date.now();
        if (!isExpired) {
          res.json({
            ok: true,
            link: profile.telegram_channel_link,
            createdAt: profile.telegram_channel_link_created_at,
            expiresAt: profile.telegram_channel_link_expires_at,
            source: 'stored',
          });
          return;
        }
      }

      // Create a fresh invite link.
      const created = await (deps.createInviteLink ?? createChannelInviteLink)({
        memberLimit: 1,
        expireInDays: 7,
      });

      if (!created.ok || !created.link) {
        res.status(503).json({
          error: 'telegram_link_failed',
          message: created.error ?? 'Unable to create Telegram channel invite link.',
        });
        return;
      }

      const link = created.link.inviteLink;
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();

      const { error: updateErr } = await supabase
        .from('profiles')
        .update({
          telegram_channel_link: link,
          telegram_channel_link_created_at: now.toISOString(),
          telegram_channel_link_expires_at: expiresAt,
        })
        .eq('id', user.id);

      if (updateErr) {
        res.status(500).json({
          error: 'telegram_link_save_failed',
          message: updateErr.message,
        });
        return;
      }

      res.json({
        ok: true,
        link,
        createdAt: now.toISOString(),
        expiresAt,
        source: 'created',
      });
    } catch (err) {
      res.status(500).json({
        error: 'channel_link_failed',
        message: err instanceof Error ? err.message : 'Unable to load channel link',
      });
    }
  });

  /**
   * POST /api/telegram/link-user
   *
   * Links the user's Telegram user id to their Arcametra account so the
   * service bot can identify them inside the private channel.
   * Body: { telegramUserId: number }
   */
  router.post('/telegram/link-user', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const rawId = req.body?.telegramUserId;
    const telegramUserId = typeof rawId === 'number' ? rawId : Number(rawId);
    if (!Number.isInteger(telegramUserId) || telegramUserId <= 0) {
      res.status(400).json({
        error: 'invalid_telegram_user_id',
        message: 'telegramUserId must be a positive integer',
      });
      return;
    }

    if (!isTelegramConfigured()) {
      res.status(503).json({ error: 'telegram_not_configured' });
      return;
    }

    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) {
        res.status(503).json({ error: 'supabase_not_configured' });
        return;
      }

      const { error } = await supabase
        .from('profiles')
        .update({ telegram_user_id: telegramUserId })
        .eq('id', user.id)
        .is('telegram_user_id', null) // only set once, avoid overwriting a different account
        .select('id, telegram_user_id');

      if (error) {
        res.status(500).json({
          error: 'link_user_failed',
          message: error.message,
        });
        return;
      }

      res.json({ ok: true, telegramUserId });
    } catch (err) {
      res.status(500).json({
        error: 'link_user_failed',
        message: err instanceof Error ? err.message : 'Unable to link Telegram user',
      });
    }
  });

  return router;
}
