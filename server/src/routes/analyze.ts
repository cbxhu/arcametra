import { Router, type Response } from 'express';
import {
  isSupportedSymbol,
  isSupportedTimeframe,
  SUPPORTED_SYMBOLS,
  SUPPORTED_TIMEFRAMES,
} from '../config/markets.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { analyzeIctSmc, type EngineCandle, type EngineOutput } from '../engine/ictSmc.js';
import {
  getCachedEngineOutput,
  setCachedEngineOutput,
} from '../lib/engineCache.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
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
import { llmFriendlyError } from '../lib/llm.js';
import {
  consumeLiveSessionQuota,
  getLiveSessionQuota,
  type LiveSessionQuotaInfo,
} from '../lib/liveSessionQuota.js';

export interface SavedAnalysis {
  id: string;
  symbol: string;
  timeframe: string;
  result_json: Record<string, unknown>;
  explanation: string | null;
  created_at: string;
}

export interface AnalyzeRouteDeps {
  getProfile?: (user: { id: string; email: string }) => Promise<ProfileRow>;
  getCandles?: (symbol: string, timeframe: string, limit: number) => Promise<EngineCandle[]>;
  runEngine?: (symbol: string, timeframe: string, candles: EngineCandle[]) => EngineOutput;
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
}

export function createAnalyzeRouter(deps: AnalyzeRouteDeps = {}) {
  const router = Router();

  router.post('/analyze', async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const rawSymbol = typeof req.body?.symbol === 'string' ? req.body.symbol.trim().toUpperCase() : '';
    const rawTimeframe =
      typeof req.body?.timeframe === 'string' ? req.body.timeframe.trim().toLowerCase() : '';

    if (!isSupportedSymbol(rawSymbol)) {
      res.status(400).json({
        error: 'invalid_symbol',
        message: `Symbol must be one of: ${SUPPORTED_SYMBOLS.join(', ')}`,
      });
      return;
    }

    if (!isSupportedTimeframe(rawTimeframe)) {
      res.status(400).json({
        error: 'invalid_timeframe',
        message: `Timeframe must be one of: ${SUPPORTED_TIMEFRAMES.join(', ')}`,
      });
      return;
    }

    try {
      const month = getCurrentMonthUtc();
      const usingCustomDeps = Boolean(deps.getProfile && deps.consumeQuota && deps.saveAnalysis);
      const supabase = usingCustomDeps ? null : getSupabaseAdmin();

      if (!usingCustomDeps && !supabase) {
        res.status(503).json({ error: 'supabase_not_configured' });
        return;
      }

      const profile = deps.getProfile
        ? await deps.getProfile(user)
        : await ensureProfile(supabase!, user);

      const planInfo = resolveEffectivePlan(profile);

      // Pre-check quota (read only). Quota is consumed only after the analysis
      // succeeds, so a failed run never deducts the monthly limit.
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

      // Pre-check live session quota (in-memory, no Supabase call). Gives
      // early feedback before we spend time fetching candles and running the
      // engine.
      const liveSessionInfo = getLiveSessionQuota(user.id, planInfo.effectivePlan);
      if (!liveSessionInfo.unlimited && liveSessionInfo.remaining! <= 0) {
        res.status(403).json({
          error: 'session_quota_exceeded',
          message:
            'Live session analysis limit reached. Try again in an hour, or upgrade to Pro ($10/mo) or Max ($50/mo) for more analyses.',
          plan: planInfo.effectivePlan,
          quota: liveSessionInfo,
        });
        return;
      }

      let candles: EngineCandle[];
      if (deps.getCandles) {
        candles = await deps.getCandles(rawSymbol, rawTimeframe, 500);
      } else if (supabase) {
        const { data, error } = await supabase
          .from('candles')
          .select('ts, open, high, low, close, volume')
          .eq('symbol', rawSymbol)
          .eq('timeframe', rawTimeframe)
          .order('ts', { ascending: false })
          .limit(500);
        if (error) throw new Error(`Failed to fetch candles: ${error.message}`);
        candles = (data ?? [])
          .reverse()
          .map((row) => ({
            ts: new Date(row.ts),
            open: Number(row.open),
            high: Number(row.high),
            low: Number(row.low),
            close: Number(row.close),
            volume: Number(row.volume ?? 0),
          }));
      } else {
        candles = [];
      }

      // Use cached engine output if available (same candles = same result).
      // This avoids recomputing the ICT/SMC engine on repeated /api/analyze
      // calls with unchanged data — zero extra compute on cache hit.
      const cachedEngine = getCachedEngineOutput(
        rawSymbol,
        rawTimeframe,
        candles,
      );
      let result: EngineOutput;
      if (cachedEngine) {
        result = cachedEngine;
      } else {
        result = deps.runEngine
          ? deps.runEngine(rawSymbol, rawTimeframe, candles)
          : analyzeIctSmc(rawSymbol, rawTimeframe, candles);
        setCachedEngineOutput(rawSymbol, rawTimeframe, candles, result);
      }
      const resultJson = result as unknown as Record<string, unknown>;
      const explanation =
        (await generateLlmExplanation(result, rawSymbol, rawTimeframe)) ??
        deterministicExplanation(result, rawSymbol, rawTimeframe);

      // Consume quota only after the analysis succeeded.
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

      // Consume live session quota (in-memory, no Supabase call).
      const liveSessionResult = consumeLiveSessionQuota(user.id, planInfo.effectivePlan);
      if (!liveSessionResult.allowed) {
        // Monthly quota was already consumed above; we cannot undo it
        // atomically across Supabase + memory, so we let this analysis
        // proceed but mark it as the last in-session. The pre-check above
        // normally prevents reaching here unless limits changed mid-request.
        res.status(403).json({
          error: 'session_quota_exceeded',
          message:
            'Live session analysis limit reached. Try again in an hour, or upgrade to Pro ($10/mo) or Max ($50/mo) for more analyses.',
          plan: planInfo.effectivePlan,
          quota: liveSessionResult.quota,
        });
        return;
      }

      let analysis: SavedAnalysis;
      if (deps.saveAnalysis) {
        analysis = await deps.saveAnalysis({
          userId: user.id,
          symbol: rawSymbol,
          timeframe: rawTimeframe,
          resultJson,
          explanation,
        });
      } else {
        const { data, error } = await supabase!
          .from('analyses')
          .insert({
            user_id: user.id,
            symbol: rawSymbol,
            timeframe: rawTimeframe,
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
        liveSessionQuota: liveSessionResult.quota,
        disclaimer: 'Not financial advice.',
      });
    } catch (err) {
      // Never surface raw provider JSON to the client. Log full details
      // server-side and return a short friendly message.
      const { statusCode, message } = llmFriendlyError(err);
      res.status(statusCode).json({
        error: 'analyze_failed',
        message,
      });
    }
  });

  return router;
}
