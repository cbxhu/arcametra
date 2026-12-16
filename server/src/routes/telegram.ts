import { Router, type Response } from 'express';
import { createHash, timingSafeEqual } from 'crypto';
import { getSupabaseAdmin } from '../lib/supabase.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { clearMeCache } from './me.js';
import { env } from '../config/env.js';
import { resolveEffectivePlan, type PlanTier } from '../services/plans.js';

const router = Router();

/**
 * POST /api/me/telegram/link-code
 * Generate a single-use link code for the authenticated user to link their Telegram account.
 * Returns the plain code (not the hash) so the user can send it to the bot.
 * Code expires in 10 minutes.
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
    // Generate a random 8-character code (uppercase alphanumeric)
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Excludes confusing chars
    let code = '';
    for (let i = 0; i < 8; i += 1) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }

    // Hash the code for storage (SHA-256 hex)
    const codeHash = createHash('sha256').update(code).digest('hex');

    // Expiry: 10 minutes from now
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    // Upsert the code (one active code per user)
    const { error: upsertError } = await supabase
      .from('telegram_link_codes')
      .upsert({
        user_id: user.id,
        code_hash: codeHash,
        expires_at: expiresAt,
      }, { onConflict: 'user_id' });

    if (upsertError) {
      throw new Error(`Failed to store link code: ${upsertError.message}`);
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
 * POST /api/telegram/link
 * Called by the Telegram bot to link a code to a telegram_user_id.
 * Requires x-bot-secret header matching TELEGRAM_BOT_SECRET.
 * Body: { code: string, telegramUserId: number }
 * Verifies hash and expiry, sets profiles.telegram_user_id, deletes the code.
 */
router.post('/telegram/link', async (req: Response['req'], res: Response) => {
  const botSecret = req.headers['x-bot-secret'];
  if (!botSecret || typeof botSecret !== 'string') {
    res.status(401).json({ error: 'unauthorized', message: 'Missing bot secret' });
    return;
  }

  // Constant-time comparison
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
  if (!code || typeof code !== 'string' || code.length !== 8) {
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
    const codeHash = createHash('sha256').update(code).digest('hex');

    // Find the link code
    const { data: linkCode, error: findError } = await supabase
      .from('telegram_link_codes')
      .select('user_id, code_hash, expires_at')
      .eq('code_hash', codeHash)
      .maybeSingle<{ user_id: string; code_hash: string; expires_at: string }>();

    if (findError) {
      throw new Error(`Failed to find link code: ${findError.message}`);
    }

    if (!linkCode) {
      res.status(404).json({ error: 'not_found', message: 'Invalid or expired link code' });
      return;
    }

    // Check expiry
    if (new Date(linkCode.expires_at).getTime() < Date.now()) {
      // Delete expired code
      await supabase.from('telegram_link_codes').delete().eq('code_hash', codeHash);
      res.status(410).json({ error: 'expired', message: 'Link code has expired' });
      return;
    }

    // Check if telegramUserId is already linked to another user
    const { data: existingLink, error: existingError } = await supabase
      .from('profiles')
      .select('id')
      .eq('telegram_user_id', telegramUserId)
      .neq('id', linkCode.user_id)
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
      .eq('id', linkCode.user_id);

    if (updateError) {
      throw new Error(`Failed to update profile: ${updateError.message}`);
    }

    // Delete the used link code
    await supabase.from('telegram_link_codes').delete().eq('code_hash', codeHash);

    // Clear the /me cache for this user
    clearMeCache(linkCode.user_id);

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
 * Returns { plan: 'free'|'pro'|'max', active: boolean, banned: boolean }
 * Uses resolveEffectivePlan so expired subscriptions fall back to free.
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
      .select('id, plan, plan_expires_at, is_super_admin, is_banned')
      .eq('telegram_user_id', telegramUserId)
      .maybeSingle<{ id: string; plan: string; plan_expires_at: string | null; is_super_admin: boolean; is_banned: boolean }>();

    if (profileError) {
      throw new Error(`Failed to fetch profile: ${profileError.message}`);
    }

    if (!profile) {
      res.status(404).json({ error: 'not_found', message: 'Telegram user not linked' });
      return;
    }

    const planInfo = resolveEffectivePlan({
      plan: profile.plan as PlanTier,
      plan_expires_at: profile.plan_expires_at,
      is_super_admin: profile.is_super_admin,
    });

    res.json({
      plan: planInfo.effectivePlan,
      active: planInfo.effectivePlan !== 'free' || planInfo.isSuperAdmin,
      banned: profile.is_banned ?? false,
    });
  } catch (err) {
    res.status(500).json({
      error: 'entitlement_failed',
      message: err instanceof Error ? err.message : 'Unable to fetch entitlement',
    });
  }
});

export default router;