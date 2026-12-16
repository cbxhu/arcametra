import { Router, type Response } from 'express';
import { createHash, randomInt, timingSafeEqual } from 'crypto';
import { getSupabaseAdmin } from '../lib/supabase.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { clearMeCache } from './me.js';
import { env } from '../config/env.js';
import { resolveEffectivePlan, type PlanTier, buildQuotaSummary, getCurrentPeriodKey, type PlanQuotaConfig } from '../services/plans.js';

const LINK_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LINK_CODE_LENGTH = 8;
const LINK_CODE_TTL_MS = 10 * 60 * 1000;

/**
 * Generate a random link code using crypto.randomInt over the unambiguous alphabet.
 */
function generateLinkCode(): string {
  let code = '';
  for (let i = 0; i < LINK_CODE_LENGTH; i += 1) {
    code += LINK_CODE_ALPHABET[randomInt(0, LINK_CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * Hash a code with SHA-256 hex.
 */
function hashCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

/**
 * Bot-only router: /telegram/link (POST) and /telegram/entitlement (GET)
 * Protected only by x-bot-secret check (timing-safe).
 */
export function createTelegramBotRouter() {
  const router = Router();

  /**
   * POST /api/telegram/link
   * Called by the Telegram bot to link a code to a telegram_user_id.
   * Requires x-bot-secret header matching TELEGRAM_BOT_SECRET.
   * Body: { code: string, telegramUserId: number }
   * Redeems atomically by deleting the row where code_hash = <hash> and expires_at > now() returning user_id.
   * If no row comes back, returns a single generic 404 for unknown/expired/used.
   * Then checks that telegramUserId isn't linked to another user (409).
   * Updates profiles.telegram_user_id, clears the /me cache.
   */
  router.post('/telegram/link', async (req: Response['req'], res: Response) => {
    const botSecret = req.headers['x-bot-secret'];
    if (!botSecret || typeof botSecret !== 'string') {
      res.status(401).json({ error: 'unauthorized', message: 'Missing bot secret' });
      return;
    }

    const expectedSecret = env.telegramBotSecret;
    if (!expectedSecret) {
      res.status(500).json({ error: 'bot_secret_not_configured', message: 'Bot secret not configured on server' });
      return;
    }

    const providedBuffer = Buffer.from(botSecret);
    const expectedBuffer = Buffer.from(expectedSecret);
    if (providedBuffer.length !== expectedBuffer.length || !timingSafeEqual(providedBuffer, expectedBuffer)) {
      res.status(401).json({ error: 'unauthorized', message: 'Invalid bot secret' });
      return;
    }

    const { code, telegramUserId } = req.body ?? {};
    if (!code || typeof code !== 'string' || code.length !== LINK_CODE_LENGTH) {
      res.status(400).json({ error: 'bad_request', message: 'Invalid code format' });
      return;
    }
    if (!telegramUserId || typeof telegramUserId !== 'number' || !Number.isInteger(telegramUserId)) {
      res.status(400).json({ error: 'bad_request', message: 'Invalid telegramUserId' });
      return;
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'supabase_not_configured' });
      return;
    }

    try {
      const codeHash = hashCode(code);

      // Atomically redeem the code: delete row where code_hash = hash AND expires_at > now() returning user_id
      const { data: redeemed, error: redeemError } = await supabase
        .from('telegram_link_codes')
        .delete()
        .eq('code_hash', codeHash)
        .gt('expires_at', new Date().toISOString())
        .select('user_id');

      if (redeemError) {
        throw new Error(`Failed to redeem link code: ${redeemError.message}`);
      }

      // No row returned means code is unknown, expired, or already used
      if (!redeemed || redeemed.length === 0) {
        res.status(404).json({ error: 'not_found', message: 'Invalid or expired link code' });
        return;
      }

      const userId = redeemed[0].user_id;

      // Check if telegramUserId is already linked to another user
      const { data: existingLink, error: existingError } = await supabase
        .from('profiles')
        .select('id')
        .eq('telegram_user_id', telegramUserId)
        .neq('id', userId)
        .maybeSingle<{ id: string }>();

      if (existingError) {
        throw new Error(`Failed to check existing link: ${existingError.message}`);
      }

      if (existingLink) {
        res.status(409).json({ error: 'conflict', message: 'Telegram user ID already linked to another account' });
        return;
      }

      // Update the user's profile with telegram_user_id
      const { error: updateError } = await supabase
        .from('profiles')
        .update({ telegram_user_id: telegramUserId })
        .eq('id', userId);

      if (updateError) {
        throw new Error(`Failed to update profile: ${updateError.message}`);
      }

      // Clear the /me cache for this user
      clearMeCache(userId);

      res.json({ ok: true, telegramUserId });
    } catch (err) {
      res.status(500).json({
        error: 'link_failed',
        message: err instanceof Error ? err.message : 'Unable to link Telegram account',
      });
    }
  });

  /**
   * GET /api/telegram/entitlement?telegramUserId=...
   * Called by the Telegram bot to check a user's plan entitlement.
   * Requires x-bot-secret header matching TELEGRAM_BOT_SECRET.
   * Returns { plan, active, banned, email, createdAt, planExpiresAt, quota: { periodType, used, limit, remaining, unlimited } }
   * Uses resolveEffectivePlan so expired subscriptions fall back to free.
   * If not linked, returns 404 { error: 'not_found' }.
   */
  router.get('/telegram/entitlement', async (req: Response['req'], res: Response) => {
    const botSecret = req.headers['x-bot-secret'];
    if (!botSecret || typeof botSecret !== 'string') {
      res.status(401).json({ error: 'unauthorized', message: 'Missing bot secret' });
      return;
    }

    const expectedSecret = env.telegramBotSecret;
    if (!expectedSecret) {
      res.status(500).json({ error: 'bot_secret_not_configured', message: 'Bot secret not configured on server' });
      return;
    }

    const providedBuffer = Buffer.from(botSecret);
    const expectedBuffer = Buffer.from(expectedSecret);
    if (providedBuffer.length !== expectedBuffer.length || !timingSafeEqual(providedBuffer, expectedBuffer)) {
      res.status(401).json({ error: 'unauthorized', message: 'Invalid bot secret' });
      return;
    }

    const telegramUserIdParam = req.query.telegramUserId;
    if (!telegramUserIdParam || typeof telegramUserIdParam !== 'string') {
      res.status(400).json({ error: 'bad_request', message: 'Missing telegramUserId' });
      return;
    }

    const telegramUserId = Number.parseInt(telegramUserIdParam, 10);
    if (!Number.isInteger(telegramUserId)) {
      res.status(400).json({ error: 'bad_request', message: 'Invalid telegramUserId' });
      return;
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'supabase_not_configured' });
      return;
    }

    try {
      // Find the user by telegram_user_id
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('id, email, plan, plan_expires_at, is_super_admin, is_banned, created_at')
        .eq('telegram_user_id', telegramUserId)
        .maybeSingle<{
          id: string;
          email: string;
          plan: string;
          plan_expires_at: string | null;
          is_super_admin: boolean;
          is_banned: boolean;
          created_at: string;
        }>();

      if (profileError) {
        throw new Error(`Failed to fetch profile: ${profileError.message}`);
      }

      if (!profile) {
        res.status(404).json({ error: 'not_found' });
        return;
      }

      const planInfo = resolveEffectivePlan({
        plan: profile.plan as PlanTier,
        plan_expires_at: profile.plan_expires_at,
        is_super_admin: profile.is_super_admin,
      });

      const quotaConfig = planInfo.quotaConfig;
      let quotaResponse: {
        periodType: 'day' | 'month';
        used: number;
        limit: number | null;
        remaining: number | null;
        unlimited: boolean;
      };

      if (planInfo.effectivePlan === 'max' || planInfo.isSuperAdmin) {
        quotaResponse = {
          periodType: 'month',
          used: 0,
          limit: null,
          remaining: null,
          unlimited: true,
        };
      } else if (quotaConfig.period) {
        const now = new Date();
        const periodKey = getCurrentPeriodKey(now, quotaConfig.period);
        const { data: usageRow } = await supabase
          .from('analysis_usage')
          .select('count')
          .eq('user_id', profile.id)
          .eq('month', periodKey)
          .maybeSingle<{ count: number }>();

        const used = usageRow?.count ?? 0;
        quotaResponse = buildQuotaSummary(periodKey, quotaConfig.period, quotaConfig.limit, used);
      } else {
        quotaResponse = {
          periodType: 'month',
          used: 0,
          limit: null,
          remaining: null,
          unlimited: true,
        };
      }

      res.json({
        plan: planInfo.effectivePlan,
        active: !profile.is_banned,
        banned: profile.is_banned ?? false,
        email: profile.email,
        createdAt: profile.created_at,
        planExpiresAt: profile.plan_expires_at,
        quota: quotaResponse,
      });
    } catch (err) {
      res.status(500).json({
        error: 'entitlement_failed',
        message: err instanceof Error ? err.message : 'Unable to fetch entitlement',
      });
    }
  });

  return router;
}

/**
 * User router: /me/telegram/link-code (POST) and /me/telegram (DELETE)
 * Requires authentication (req.user).
 */
export function createTelegramUserRouter() {
  const router = Router();

  /**
   * POST /api/me/telegram/link-code
   * Generate a single-use link code for the authenticated user to link their Telegram account.
   * Returns the plain code (not the hash) so the user can send it to the bot.
   * Code expires in 10 minutes.
   * Before inserting, deletes any existing code for that user and expired rows.
   * Stores only the SHA-256 hash. Never logs the code or the hash.
   */
  router.post('/me/telegram/link-code', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'supabase_not_configured' });
      return;
    }

    try {
      // Delete any existing code for this user (unique constraint on user_id allows only one)
      await supabase.from('telegram_link_codes').delete().eq('user_id', user.id);

      // Delete expired rows
      await supabase.from('telegram_link_codes').delete().lt('expires_at', new Date().toISOString());

      // Generate a random link code
      const code = generateLinkCode();
      const codeHash = hashCode(code);
      const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS).toISOString();

      // Insert the new code
      const { error: insertError } = await supabase.from('telegram_link_codes').insert({
        user_id: user.id,
        code_hash: codeHash,
        expires_at: expiresAt,
      });

      if (insertError) {
        throw new Error(`Failed to store link code: ${insertError.message}`);
      }

      res.json({ code, expiresAt });
    } catch (err) {
      res.status(500).json({
        error: 'link_code_failed',
        message: err instanceof Error ? err.message : 'Unable to generate link code',
      });
    }
  });

  /**
   * DELETE /api/me/telegram
   * Unlink the user's Telegram account.
   * Sets profiles.telegram_user_id to null, clears the /me cache.
   */
  router.delete('/me/telegram', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      res.status(503).json({ error: 'supabase_not_configured' });
      return;
    }

    try {
      const { error: updateError } = await supabase
        .from('profiles')
        .update({ telegram_user_id: null })
        .eq('id', user.id);

      if (updateError) {
        throw new Error(`Failed to unlink Telegram: ${updateError.message}`);
      }

      clearMeCache(user.id);

      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: 'unlink_failed',
        message: err instanceof Error ? err.message : 'Unable to unlink Telegram account',
      });
    }
  });

  return router;
}

/**
 * Cleanup expired link codes. Called from cron.
 */
export async function cleanupExpiredTelegramLinkCodes(): Promise<number> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return 0;
  }

  try {
    const { data, error } = await supabase
      .from('telegram_link_codes')
      .delete()
      .lt('expires_at', new Date().toISOString())
      .select('id');

    if (error) {
      throw new Error(`Failed to cleanup expired telegram link codes: ${error.message}`);
    }

    return data?.length ?? 0;
  } catch {
    return 0;
  }
}

export type { PlanTier, PlanQuotaConfig };