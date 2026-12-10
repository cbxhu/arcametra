import { Router, type Response } from 'express';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { analyzeIctSmc, type EngineCandle, type EngineOutput } from '../engine/ictSmc.js';
import {
  getCachedEngineOutput,
  setCachedEngineOutput,
} from '../lib/engineCache.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { analyzeScreenshot, type ScreenshotAnalysisResult } from '../services/screenshotAnalysis.js';
import {
  buildQuotaSummary,
  consumeAnalysisQuota,
  ensureProfile,
  getCurrentMonthUtc,
  getMonthlyUsage,
  resolveEffectivePlan,
  type ConsumeQuotaResult,
  type ProfileRow,
} from '../services/plans.js';
import { deterministicExplanation, generateLlmExplanation } from '../services/explanations.js';
import { checkUserCooldown, llmFriendlyError } from '../lib/llm.js';
import { getCalendarSnapshotWithSupabaseFallback, type CalendarEvent } from '../services/calendar.js';

export interface SavedAnalysis {
  id: string;
  symbol: string;
  timeframe: string;
  result_json: Record<string, unknown>;
  explanation: string | null;
  created_at: string;
}

export interface AnalyzeScreenshotRouteDeps {
  getProfile?: (user: { id: string; email: string }) => Promise<ProfileRow>;
  consumeQuota?: (
    userId: string,
    month: string,
    limit: number | null,
  ) => Promise<ConsumeQuotaResult>;
  saveAnalysis?: (input: {
    userId: string;
    symbol: string;
    timeframe: string;
    resultJson: Record<string, unknown>;
    explanation: string;
  }) => Promise<SavedAnalysis>;
  analyzeScreenshot?: (imageBase64: string, mimeType: string) => Promise<ScreenshotAnalysisResult>;
}

export interface ScreenshotAnalysisRequest {
  image: string; // base64-encoded image data (without data: URL prefix)
  mimeType: string;
}

export function createAnalyzeScreenshotRouter(deps: AnalyzeScreenshotRouteDeps = {}) {
  const router = Router();

  router.post('/analyze-screenshot', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const { image, mimeType } = req.body as ScreenshotAnalysisRequest;

    if (typeof image !== 'string' || image.length === 0) {
      res.status(400).json({
        error: 'invalid_image',
        message: 'Image data is required (base64-encoded)',
      });
      return;
    }

    // Strip data: URL prefix if present
    const imageBase64 = image.replace(/^data:image\/[a-zA-Z]+;base64,/, '');

    if (!mimeType || !mimeType.startsWith('image/')) {
      res.status(400).json({
        error: 'invalid_mime_type',
        message: 'mimeType must be a valid image MIME type (e.g., image/png, image/jpeg)',
      });
      return;
    }

    try {
      const month = getCurrentMonthUtc();
      const usingCustomDeps =
        Boolean(deps.getProfile && deps.consumeQuota && deps.saveAnalysis && deps.analyzeScreenshot);
      const supabase = usingCustomDeps ? null : getSupabaseAdmin();

      if (!usingCustomDeps && !supabase) {
        res.status(503).json({ error: 'supabase_not_configured' });
        return;
      }

      const profile = deps.getProfile
        ? await deps.getProfile(user)
        : await ensureProfile(supabase!, user);

      const planInfo = resolveEffectivePlan(profile);

      // Per-user cooldown (10s) on screenshot analysis to stay inside free-tier
      // rate limits. Super admins bypass.
      if (!planInfo.isSuperAdmin) {
        const cooldown = checkUserCooldown(user.id, 10_000);
        if (!cooldown.ok) {
          res.status(429).json({
            error: 'screenshot_cooldown',
            message: 'Please wait a moment before analyzing another screenshot.',
            retryAfterMs: cooldown.retryAfterMs,
          });
          return;
        }
      }

      // Pre-check quota (read only). Quota is consumed only after the provider
      // call succeeds, so a failed analysis never deducts the monthly limit.
      if (!planInfo.isSuperAdmin && !usingCustomDeps) {
        const used = await getMonthlyUsage(supabase!, user.id, month);
        if (planInfo.monthlyLimit !== null && used >= planInfo.monthlyLimit) {
          res.status(403).json({
            error: 'quota_exceeded',
            message:
              'Monthly analysis limit reached. Upgrade to Pro ($10/mo) or Max ($50/mo) for more analyses.',
            plan: planInfo.effectivePlan,
            quota: buildQuotaSummary(month, planInfo.monthlyLimit, used),
          });
          return;
        }
      }

      // Step 1: Analyze the screenshot with the configured vision model to extract price levels.
      // If this fails, no quota is consumed (see consume step below).
      const screenshotResult = deps.analyzeScreenshot
        ? await deps.analyzeScreenshot(imageBase64, mimeType)
        : await analyzeScreenshot(imageBase64, mimeType);

      const { candles, symbol, timeframe, extractedLevels } = screenshotResult;

      // Symbol and timeframe are labels only — accepted as-is from the vision model.
      // No allowlist: the screenshot page supports any symbol (crypto, gold, forex, stocks, indices).
      const normalizedSymbol = (symbol ?? 'unknown').trim() || 'unknown';
      const normalizedTimeframe = (timeframe ?? '15m').trim() || '15m';

      // Fetch calendar events from in-memory snapshot for the NEWS layer.
      let calendarEvents: CalendarEvent[] = [];
      try {
        const snapshot = await getCalendarSnapshotWithSupabaseFallback();
        calendarEvents = snapshot.events;
      } catch (err) {
        console.warn('[screenshot] calendar snapshot unavailable:', err instanceof Error ? err.message : err);
      }

      // Step 3: Run ICT/SMC engine on the extracted candles
      // Use cached output if available (same extracted candles = same result).
      const cachedEngine = getCachedEngineOutput(normalizedSymbol, normalizedTimeframe, candles);
      const result: EngineOutput = cachedEngine
        ? cachedEngine
        : (() => {
            const r = analyzeIctSmc(
              normalizedSymbol,
              normalizedTimeframe,
              candles,
              3,
              calendarEvents,
              new Date().toISOString(),
            );
            setCachedEngineOutput(normalizedSymbol, normalizedTimeframe, candles, r);
            return r;
          })();

      // Validate engine output zones/levels for sanity
      const engineValidationErrors: string[] = [];
      result.zones?.forEach((z, idx) => {
        if (z.top != null && z.bottom != null && z.top <= z.bottom) {
          engineValidationErrors.push(`Zone ${idx}: top (${z.top}) must be > bottom (${z.bottom})`);
        }
        if (z.top != null && (!Number.isFinite(z.top) || z.top < 0.01 || z.top > 1_000_000)) {
          engineValidationErrors.push(`Zone ${idx}: top (${z.top}) outside sane range`);
        }
        if (z.bottom != null && (!Number.isFinite(z.bottom) || z.bottom < 0.01 || z.bottom > 1_000_000)) {
          engineValidationErrors.push(`Zone ${idx}: bottom (${z.bottom}) outside sane range`);
        }
      });
      result.levels?.forEach((l, idx) => {
        if (l.price != null && (!Number.isFinite(l.price) || l.price < 0.01 || l.price > 1_000_000)) {
          engineValidationErrors.push(`Level ${idx}: price (${l.price}) outside sane range`);
        }
      });
      result.liquidity?.forEach((l, idx) => {
        if (l.price != null && (!Number.isFinite(l.price) || l.price < 0.01 || l.price > 1_000_000)) {
          engineValidationErrors.push(`Liquidity ${idx}: price (${l.price}) outside sane range`);
        }
      });
      result.structure?.forEach((s, idx) => {
        if (s.price != null && (!Number.isFinite(s.price) || s.price < 0.01 || s.price > 1_000_000)) {
          engineValidationErrors.push(`Structure ${idx}: price (${s.price}) outside sane range`);
        }
      });
      result.setups?.forEach((s, idx) => {
        if (s.entry != null && (!Number.isFinite(s.entry) || s.entry < 0.01 || s.entry > 1_000_000)) {
          engineValidationErrors.push(`Setup ${idx}: entry (${s.entry}) outside sane range`);
        }
        if (s.stop != null && (!Number.isFinite(s.stop) || s.stop < 0.01 || s.stop > 1_000_000)) {
          engineValidationErrors.push(`Setup ${idx}: stop (${s.stop}) outside sane range`);
        }
        s.targets.forEach((t, ti) => {
          if (!Number.isFinite(t) || t < 0.01 || t > 1_000_000) {
            engineValidationErrors.push(`Setup ${idx} TP${ti}: price (${t}) outside sane range`);
          }
        });
      });

      if (engineValidationErrors.length > 0) {
        console.warn(`[screenshot] Engine output validation warnings: ${engineValidationErrors.join('; ')}`);
        // Don't fail - just log warnings. The chart will handle invalid data gracefully.
      }

      const resultJson = result as unknown as Record<string, unknown>;

      // Step 4: Generate explanation (LLM or deterministic fallback).
      // LLM failure is covered by the deterministic fallback, so analysis
      // still counts as successful and consumes quota.
      const explanation =
        (await generateLlmExplanation(result, normalizedSymbol, normalizedTimeframe)) ??
        deterministicExplanation(result, normalizedSymbol, normalizedTimeframe);

      // Step 5: Consume quota only after the provider call succeeded.
      let quotaResult: ConsumeQuotaResult;
      if (planInfo.isSuperAdmin) {
        quotaResult = { allowed: true, quota: buildQuotaSummary(month, null, 0) };
      } else if (usingCustomDeps) {
        quotaResult = await deps.consumeQuota!(user.id, month, planInfo.monthlyLimit);
      } else {
        quotaResult = await consumeAnalysisQuota(supabase!, user.id, month, planInfo.monthlyLimit);
      }

      if (!quotaResult.allowed) {
        res.status(403).json({
          error: 'quota_exceeded',
          message:
            'Monthly analysis limit reached. Upgrade to Pro ($10/mo) or Max ($50/mo) for more analyses.',
          plan: planInfo.effectivePlan,
          quota: quotaResult.quota,
        });
        return;
      }

      // Step 6: Save analysis record
      let analysis: SavedAnalysis;
      if (deps.saveAnalysis) {
        analysis = await deps.saveAnalysis({
          userId: user.id,
          symbol: normalizedSymbol,
          timeframe: normalizedTimeframe,
          resultJson,
          explanation,
        });
      } else {
        const { data, error } = await supabase!
          .from('analyses')
          .insert({
            user_id: user.id,
            symbol: normalizedSymbol,
            timeframe: normalizedTimeframe,
            result_json: resultJson,
            explanation,
          })
          .select('id, symbol, timeframe, result_json, explanation, created_at')
          .single<SavedAnalysis>();

        if (error || !data) {
          throw new Error(`Failed to save analysis: ${error?.message ?? 'unknown error'}`);
        }
        analysis = data;
      }

      res.status(201).json({
        analysis,
        plan: planInfo.effectivePlan,
        quota: quotaResult.quota,
        extractedLevels,
        source: 'screenshot',
        disclaimer: 'Not financial advice. Screenshot-extracted prices are approximate.',
        news: result.news,
      });
    } catch (err) {
      // Never surface raw provider JSON to the client. Log full details
      // server-side and return a short friendly message.
      const { statusCode, message } = llmFriendlyError(err);
      res.status(statusCode).json({
        error: 'analyze_screenshot_failed',
        message,
      });
    }
  });

  return router;
}
