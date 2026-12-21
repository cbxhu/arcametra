import { Router, type Response } from 'express';
import { createHash } from 'crypto';
import {
  isSupportedSymbol,
  isSupportedTimeframe,
  SUPPORTED_SYMBOLS,
  SUPPORTED_TIMEFRAMES,
} from '../config/markets.js';
import { getSupabaseAdmin } from '../lib/supabase.js';
import { getStoredCandles } from '../lib/storedCandleCache.js';
import { analyzeIctSmc, averageTrueRange, type EngineCandle, type EngineOutput } from '../engine/ictSmc.js';
import { scanProjectedEntries, type ProjectedEntryCandidate } from '../engine/projectedEntryScanner.js';
import { filterLiveSetups, isActionableTradeIdea, selectPrimaryEntryModelCandidate } from '../engine/liveSetupDiscovery.js';
import {
  getCachedEngineOutput,
  setCachedEngineOutput,
} from '../lib/engineCache.js';
import {
  runMultiTfAnalysis,
  getCachedMultiTfAnalysis,
  setCachedMultiTfAnalysis,
  type MultiTfResult,
  type EngineMarker,
  type LiquidityPool,
  type TopDownResult,
} from '../engine/multiTf.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import {
  buildQuotaSummary,
  consumeAnalysisQuota,
  releaseAnalysisQuota,
  ensureProfile,
  getCurrentPeriodKey,
  getPeriodUsage,
  resolveEffectivePlan,
  type ConsumeQuotaResult,
  type ProfileRow,
} from '../services/plans.js';
import { deterministicExplanation, generateDeepLlmExplanation, generateLlmExplanation } from '../services/explanations.js';
import { fetchBiquoteOhlc } from '../services/marketData.js';
import { fetchBiquoteLatest } from '../services/biquote.js';
import { assessMarketQuote, type MarketQuoteInput } from '../services/quoteValidation.js';
import { llmFriendlyError } from '../lib/llm.js';
import { getCalendarSnapshotWithSupabaseFallback, type CalendarEvent } from '../services/calendar.js';
import {
  consumeLiveSessionQuota,
  getLiveSessionQuota,
  releaseLiveSessionQuota,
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
  /** Explicit admin-table membership check; admins and super admins receive unlimited analysis. */
  isAdmin?: (userId: string) => Promise<boolean>;
  getCandles?: (symbol: string, timeframe: string, limit: number) => Promise<EngineCandle[]>;
  /** Injectable latest-quote source for deterministic route tests. */
  getLatestQuote?: (symbols: string[]) => Promise<Record<string, MarketQuoteInput>>;
  runEngine?: (symbol: string, timeframe: string, candles: EngineCandle[]) => EngineOutput;
  refundQuota?: (userId: string, period: string) => Promise<void>;
  consumeQuota?: (
    userId: string,
    period: string,
    periodType: 'day' | 'month',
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

interface AnalyzeResponse {
  analysis: SavedAnalysis;
  plan: string;
  quota: ReturnType<typeof buildQuotaSummary>;
  liveSessionQuota: LiveSessionQuotaInfo;
  disclaimer: string;
  // New multi-TF fields
  multiTf?: {
    timeframes: Record<string, EngineOutput>;
    markers: Record<string, EngineMarker[]>;
    projectedEntries: ProjectedEntryCandidate[];
    meta: MultiTfResult['meta'];
    // Top-down liquidity model
    fractal: MultiTfResult['fractal'];
    liquidity: {
      pools: LiquidityPool[];
      contexts: Record<string, {
        timeframe: string;
        bias: string;
        dealingRange: { high: number; low: number; equilibrium: number } | null;
        limitedData: boolean;
      }>;
      setupFlow: TopDownResult['setupFlow'];
    };
  };
  // NEWS layer (from in-memory calendar snapshot only)
  news?: {
    state: 'none' | 'upcoming' | 'active' | 'settling' | 'cleared' | 'unknown';
    eventTitle: string | null;
    eventTimeUtc: string | null;
    minutesUntil: number | null;
    blocked: boolean;
  };
}

function generateETag(payload: unknown): string {
  const str = JSON.stringify(payload);
  return createHash('sha256').update(str).digest('hex').slice(0, 32);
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

    // ETag/304 support: check If-None-Match header
    const ifNoneMatch = req.headers['if-none-match'];
    if (ifNoneMatch && typeof ifNoneMatch === 'string') {
      // We'll generate ETag after computing result, but we can early-exit
      // if we have a cached result and the ETag matches
    }

    try {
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
      // Admins are stored in the separate admins table; checking only
      // profiles.is_super_admin leaves ordinary admins subject to user limits.
      let hasUnlimitedAnalysis = planInfo.isSuperAdmin;
      if (!hasUnlimitedAnalysis) {
        if (deps.isAdmin) {
          hasUnlimitedAnalysis = await deps.isAdmin(user.id);
        } else if (supabase) {
          const { data, error } = await supabase
            .from('admins')
            .select('user_id')
            .eq('user_id', user.id)
            .maybeSingle<{ user_id: string }>();
          if (error) throw new Error(`Failed to verify admin analysis access: ${error.message}`);
          hasUnlimitedAnalysis = Boolean(data);
        }
      }

      // Analysis attempts are free unless this one-shot snapshot produces one
      // fully validated executable setup. Read usage now, but enforce/consume it
      // only after the engine has established that a billable idea exists.
      const quotaPeriod = getCurrentPeriodKey(new Date(), planInfo.quotaConfig.period);
      let quotaUsedBefore = 0;
      if (!hasUnlimitedAnalysis && !usingCustomDeps) {
        quotaUsedBefore = await getPeriodUsage(supabase!, user.id, quotaPeriod);
      }

      // Capture the live quote before candle loading and engine work so the
      // projected entry map is anchored to the price near the user's click.
      const requestSnapshotAt = new Date().toISOString();
      let liveQuote: MarketQuoteInput | undefined;
      try {
        const quoteSource = deps.getLatestQuote ?? fetchBiquoteLatest;
        liveQuote = (await quoteSource([rawSymbol]))[rawSymbol];
      } catch (quoteError) {
        console.warn('[analyze] early Biquote quote snapshot unavailable:', quoteError instanceof Error ? quoteError.message : quoteError);
      }

      // Fetch 15m source candles (500 bars max for free-tier compliance)
      let sourceCandles15m: EngineCandle[];
      if (deps.getCandles) {
        sourceCandles15m = await deps.getCandles(rawSymbol, '15m', 500);
      } else if (supabase) {
        sourceCandles15m = await getStoredCandles(supabase, rawSymbol, '15m', 500);
      } else {
        sourceCandles15m = [];
      }

      // 15m is required only when it is the selected execution timeframe.
      // Native 1m/1h/4h/1d analysis must not be blocked by a missing 15m context feed.
      if (rawTimeframe === '15m' && sourceCandles15m.length === 0) {
        res.status(404).json({ error: 'no_data', message: 'No completed 15m candle data available for this symbol' });
        return;
      }

      const lastCandleTime15m = sourceCandles15m.length > 0
        ? sourceCandles15m[sourceCandles15m.length - 1].ts.toISOString()
        : 'no-15m-context';
      let sourceCandles1m: EngineCandle[] | undefined;
      let sourceCandles1h: EngineCandle[] | undefined;
      let sourceCandles4h: EngineCandle[] | undefined;
      let sourceCandles1d: EngineCandle[] | undefined;
      if (rawTimeframe === '1m' || rawTimeframe === '1h' || rawTimeframe === '4h' || rawTimeframe === '1d') {
        let nativeCandles: EngineCandle[];
        let nativeFetchError: string | undefined;
        if (deps.getCandles) {
          nativeCandles = await deps.getCandles(rawSymbol, rawTimeframe, 500);
        } else {
          const nativeResult = await fetchBiquoteOhlc(rawSymbol, rawTimeframe, 500);
          nativeCandles = nativeResult.candles;
          nativeFetchError = nativeResult.error;
        }
        // Higher-timeframe candles are already maintained by the 15m tick
        // pipeline. Prefer that persisted series when the direct provider
        // endpoint is empty, so a transient OHLC endpoint failure does not
        // block 1h/4h/1d analysis.
        let candleSource = 'biquote-native';
        if (!nativeCandles?.length && supabase && ['1h', '4h', '1d'].includes(rawTimeframe)) {
          try {
            const storedRows = await getStoredCandles(supabase, rawSymbol, rawTimeframe, 500);
            if (storedRows.length) {
              nativeCandles = storedRows;
              candleSource = 'supabase-aggregated';
            }
          } catch (storedError) {
            console.error(`[analyze] stored candle fallback failed symbol=${rawSymbol} timeframe=${rawTimeframe}: ${storedError instanceof Error ? storedError.message : storedError}`);
          }
        }
        if (!nativeCandles?.length) {
          console.error(
            `[analyze] native candle fetch empty symbol=${rawSymbol} timeframe=${rawTimeframe} `
            + `providerError=${nativeFetchError ?? 'none'} fallback=unavailable`,
          );
          res.status(503).json({
            error: 'native_candles_unavailable',
            message: `No completed ${rawTimeframe} candles are currently available for ${rawSymbol}.`,
            detail: nativeFetchError ?? 'The candle store and upstream provider returned no completed bars.',
          });
          return;
        }
        console.info(`[analyze] candle source symbol=${rawSymbol} timeframe=${rawTimeframe} source=${candleSource} count=${nativeCandles.length}`);
        const normalized = nativeCandles.map((candle) => ({ ...candle, ts: candle.ts instanceof Date ? candle.ts : new Date(candle.ts) }));
        if (rawTimeframe === '1m') sourceCandles1m = normalized;
        if (rawTimeframe === '1h') sourceCandles1h = normalized;
        if (rawTimeframe === '4h') sourceCandles4h = normalized;
        if (rawTimeframe === '1d') sourceCandles1d = normalized;
      }
      const selectedNativeCandles = sourceCandles1m ?? sourceCandles1h ?? sourceCandles4h ?? sourceCandles1d;
      const lastCandleTimeSelected = selectedNativeCandles?.[selectedNativeCandles.length - 1].ts.toISOString();

      // Fetch calendar events from in-memory snapshot (no new fetch, no Supabase on warm reads).
      let calendarEvents: CalendarEvent[] = [];
      try {
        const snapshot = await getCalendarSnapshotWithSupabaseFallback();
        calendarEvents = snapshot.events;
      } catch (err) {
        // Calendar unavailable → engine will treat as 'none' state (no blocking).
        console.warn('[analyze] calendar snapshot unavailable:', err instanceof Error ? err.message : err);
      }

      // Cache separately by the selected timeframe's own latest closed candle.
      const cachedMultiTf = getCachedMultiTfAnalysis(rawSymbol, lastCandleTime15m, lastCandleTimeSelected, rawTimeframe);
      let multiTfResult: MultiTfResult;
      if (cachedMultiTf) {
        multiTfResult = cachedMultiTf;
      } else {
        multiTfResult = runMultiTfAnalysis(rawSymbol, sourceCandles15m, {
          newsEvents: calendarEvents,
          now: selectedNativeCandles?.[selectedNativeCandles.length - 1].ts ?? lastCandleTime15m,
          sourceCandles1m,
          sourceCandles1h,
          sourceCandles4h,
          sourceCandles1d,
          primaryTimeframe: rawTimeframe,
        });
        setCachedMultiTfAnalysis(rawSymbol, lastCandleTime15m, multiTfResult, rawTimeframe === '1m' ? 60_000 : undefined, lastCandleTimeSelected, rawTimeframe);
      }

      // Get the specific timeframe output for the requested analysis
      const cachedRequestedOutput = multiTfResult.timeframes.get(rawTimeframe);
      if (!cachedRequestedOutput) {
        res.status(500).json({ error: 'analysis_failed', message: `No analysis output for requested timeframe: ${rawTimeframe}` });
        return;
      }
      // Never mutate cached engine output: quote-based confidence adjustments
      // must be recalculated from the original setup score on every request.
      const requestedOutput: EngineOutput = {
        ...cachedRequestedOutput,
        setups: cachedRequestedOutput.setups.map((setup) => ({ ...setup })),
      };

      // Add a fresh top-of-book quote snapshot as execution-quality context.
      // Biquote currently provides bid/ask prices only, not multi-level DOM sizes.
      let expiredSetupCount = 0;
      try {
        const quote = liveQuote;
        const atr = averageTrueRange(selectedNativeCandles ?? sourceCandles15m, 14);
        const marketQuote = quote ? assessMarketQuote(quote, rawTimeframe, atr) : null;
        if (marketQuote && quote) {
          requestedOutput.marketQuote = marketQuote;
          // Reject entries that have already been crossed, invalidated, or
          // reached their first target. This uses side-aware bid/ask prices.
          const liveScan = filterLiveSetups(
            requestedOutput.setups,
            requestedOutput.entryModelCandidates ?? [],
            marketQuote,
            rawTimeframe,
            selectedNativeCandles ?? sourceCandles15m,
          );
          requestedOutput.setups = liveScan.setups;
          requestedOutput.entryModelCandidates = liveScan.candidates;
          expiredSetupCount += liveScan.rejectedSetups;

          // Widening spreads are an execution warning, not an ICT invalidation.
          if (marketQuote.status === 'wide') {
            for (const setup of requestedOutput.setups) {
              setup.confidence = Math.max(0, setup.confidence - 8);
            }
          }
        } else {
          // Keep candle-derived candidates visible as context, but never expose
          // setups as live when no fresh quote is available.
          requestedOutput.setups = [];
          requestedOutput.entryModelCandidates = selectPrimaryEntryModelCandidate(requestedOutput.entryModelCandidates ?? []);
        }
      } catch (quoteError) {
        // A quote outage must not erase the selected-timeframe candle scan.
        // The UI labels these candidates as unavailable for live validation.
        requestedOutput.setups = [];
        requestedOutput.entryModelCandidates = selectPrimaryEntryModelCandidate(requestedOutput.entryModelCandidates ?? []);
        console.warn('[analyze] Biquote quote context unavailable:', quoteError instanceof Error ? quoteError.message : quoteError);
      }

      // Project higher-timeframe POIs against the fresh quote captured for this
      // request. This is intentionally computed after the cached structure scan
      // so a warm structure cache never freezes the live entry snapshot.
      const freshQuote = requestedOutput.marketQuote &&
        (requestedOutput.marketQuote.status === 'normal' || requestedOutput.marketQuote.status === 'wide')
        ? requestedOutput.marketQuote
        : null;
      const lastClosedCandle = selectedNativeCandles?.at(-1) ?? sourceCandles15m.at(-1);
      const snapshotPrice = freshQuote?.mid ?? lastClosedCandle?.close ?? Number.NaN;
      const snapshotAt = freshQuote ? requestSnapshotAt : lastClosedCandle?.ts.toISOString() ?? requestSnapshotAt;
      const projectedEntries = scanProjectedEntries(
        multiTfResult.timeframes,
        snapshotPrice,
        rawTimeframe,
        snapshotAt,
        freshQuote ? 'live_quote' : 'last_closed_candle',
      );

      // Prepare markers for the requested timeframe (and optionally all)
      const requestedMarkers = multiTfResult.markers.get(rawTimeframe) ?? [];

      const deepAnalysisContext = {
        timeframes: Object.fromEntries(
          Array.from(multiTfResult.timeframes.entries()).map(([tf, output]) => [tf, {
            trend: output.trend,
            levels: output.levels.slice(0, 20),
            zones: output.zones.slice(0, 20),
            liquidity: output.liquidity.slice(0, 20),
            structure: output.structure.slice(-20),
            setups: (tf === rawTimeframe ? requestedOutput : output).setups.slice(0, 8),
            news: output.news,
          }]),
        ),
        markers: Object.fromEntries(
          Array.from(multiTfResult.markers.entries()).map(([tf, markers]) => [tf, markers.slice(-40)]),
        ),
        fractal: multiTfResult.fractal,
        marketQuote: requestedOutput.marketQuote ?? null,
        projectedEntries,
        volumeAnalysis: requestedOutput.volumeAnalysis ?? null,
        liquidity: {
          pools: multiTfResult.liquidity.liquidityPools.slice(0, 40),
          contexts: Object.fromEntries(
            Array.from(multiTfResult.liquidity.contexts.entries()).map(([tf, context]) => [tf, {
              timeframe: context.timeframe,
              bias: context.bias,
              dealingRange: context.dealingRange,
              limitedData: context.limitedData,
            }]),
          ),
          // The top-down setup flow is generated from 15m candles. Keep it
          // out of explanations for other selected execution timeframes.
          setupFlow: multiTfResult.liquidity.setupFlow?.timeframe === rawTimeframe
            ? multiTfResult.liquidity.setupFlow
            : null,
        },
      };
      const isDeepAnalysis = req.body?.analysisMode === 'deep';

      const resultJson = {
        ...requestedOutput,
        markers: requestedMarkers,
        projectedEntries,
        multiTfMeta: {
          lastCandleTime: Object.fromEntries(multiTfResult.meta.lastCandleTime),
          cpuTimeMs: multiTfResult.meta.cpuTimeMs,
          lookbackUsed: multiTfResult.meta.lookbackUsed,
        },
      } as unknown as Record<string, unknown>;

      const baseExplanation = isDeepAnalysis
        ? await generateDeepLlmExplanation(requestedOutput, rawSymbol, rawTimeframe, deepAnalysisContext)
        : (await generateLlmExplanation(requestedOutput, rawSymbol, rawTimeframe)) ??
          deterministicExplanation(requestedOutput, rawSymbol, rawTimeframe);
      const explanation = expiredSetupCount > 0
        ? `${baseExplanation} ${expiredSetupCount} previously detected setup(s) were excluded because their entry had passed or their risk/target boundary had already traded.`
        : baseExplanation;

      // A customer is charged only for one complete, live-validated setup.
      // Candle-only candidates, developing models, closed markets and empty
      // scans remain free and cannot consume the live-session allowance.
      const billableSetup = isActionableTradeIdea(requestedOutput.setups, requestedOutput.marketQuote);
      let quotaConsumed = false;
      let liveSessionConsumed = false;
      let quotaResult: ConsumeQuotaResult = {
        allowed: true,
        quota: buildQuotaSummary(
          hasUnlimitedAnalysis ? 'unlimited' : quotaPeriod,
          planInfo.quotaConfig.period ?? 'month',
          planInfo.quotaConfig.limit,
          hasUnlimitedAnalysis ? 0 : quotaUsedBefore,
        ),
      };
      let liveSessionResult = { allowed: true, quota: getLiveSessionQuota(user.id, hasUnlimitedAnalysis ? 'max' : planInfo.effectivePlan) };

      if (billableSetup) {
        if (!hasUnlimitedAnalysis && !usingCustomDeps) {
          const latestUsage = await getPeriodUsage(supabase!, user.id, quotaPeriod);
          if (planInfo.quotaConfig.limit !== null && latestUsage >= planInfo.quotaConfig.limit) {
            const periodLabel = planInfo.quotaConfig.period === 'day' ? 'Daily' : 'Monthly';
            res.status(403).json({
              error: 'quota_exceeded',
              message: `${periodLabel} analysis limit reached. Upgrade options coming soon.`,
              plan: planInfo.effectivePlan,
              quota: buildQuotaSummary(quotaPeriod, planInfo.quotaConfig.period!, planInfo.quotaConfig.limit, latestUsage),
            });
            return;
          }
        }

        if (hasUnlimitedAnalysis) {
          quotaResult = { allowed: true, quota: buildQuotaSummary('unlimited', 'month', null, 0) };
        } else if (usingCustomDeps) {
          quotaResult = await deps.consumeQuota!(user.id, quotaPeriod, planInfo.quotaConfig.period ?? 'month', planInfo.quotaConfig.limit);
        } else {
          quotaResult = await consumeAnalysisQuota(supabase!, user.id, quotaPeriod, planInfo.quotaConfig.period!, planInfo.quotaConfig.limit);
        }
        if (!quotaResult.allowed) {
          const periodLabel = planInfo.quotaConfig.period === 'day' ? 'Daily' : 'Monthly';
          res.status(403).json({
            error: 'quota_exceeded',
            message: `${periodLabel} analysis limit reached. Upgrade options coming soon.`,
            plan: planInfo.effectivePlan,
            quota: quotaResult.quota,
          });
          return;
        }
        quotaConsumed = !hasUnlimitedAnalysis;

        liveSessionResult = consumeLiveSessionQuota(user.id, hasUnlimitedAnalysis ? 'max' : planInfo.effectivePlan);
        if (!liveSessionResult.allowed) {
          if (quotaConsumed) {
            if (deps.refundQuota) await deps.refundQuota(user.id, quotaPeriod);
            else if (supabase) await releaseAnalysisQuota(supabase, user.id, quotaPeriod);
            quotaConsumed = false;
          }
          res.status(403).json({
            error: 'session_quota_exceeded',
            message: 'Live session analysis limit reached. Try again in an hour, or upgrade for more analyses.',
            plan: planInfo.effectivePlan,
            quota: liveSessionResult.quota,
          });
          return;
        }
        liveSessionConsumed = !liveSessionResult.quota.unlimited;
      }

      let analysis: SavedAnalysis;
      try {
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
      } catch (saveError) {
        // Saving can fail after both quotas were reserved. Always release the
        // in-memory reservation, even if the persistent rollback itself fails.
        if (liveSessionConsumed) releaseLiveSessionQuota(user.id);
        if (quotaConsumed) {
          if (deps.refundQuota) await deps.refundQuota(user.id, quotaPeriod);
          else if (supabase) await releaseAnalysisQuota(supabase, user.id, quotaPeriod);
        }
        throw saveError;
      }

      const responsePayload: AnalyzeResponse = {
        analysis,
        plan: planInfo.effectivePlan,
        quota: quotaResult.quota,
        liveSessionQuota: liveSessionResult.quota,
        disclaimer: 'Not financial advice.',
        multiTf: {
          timeframes: Object.fromEntries(
            Array.from(multiTfResult.timeframes.entries()).map(([tf, output]) => [
              tf,
              tf === rawTimeframe ? requestedOutput : { ...output, setups: [], entryModelCandidates: [] },
            ]),
          ),
          markers: Object.fromEntries(multiTfResult.markers),
          projectedEntries,
          meta: multiTfResult.meta,
          fractal: multiTfResult.fractal,
          liquidity: {
            pools: multiTfResult.liquidity.liquidityPools,
            contexts: Object.fromEntries(
              Array.from(multiTfResult.liquidity.contexts.entries()).map(([tf, ctx]) => [
                tf,
                {
                  timeframe: ctx.timeframe,
                  bias: ctx.bias,
                  dealingRange: ctx.dealingRange,
                  limitedData: ctx.limitedData,
                },
              ]),
            ),
            setupFlow: multiTfResult.liquidity.setupFlow,
          },
        },
      };

      // NEWS layer from the engine output (requested timeframe)
      if (requestedOutput?.news) {
        responsePayload.news = requestedOutput.news;
      }

      // ETag/304 support
      const etag = generateETag(responsePayload);
      res.set('ETag', etag);

      if (ifNoneMatch && ifNoneMatch === etag) {
        return res.status(304).end();
      }

      // Gzip handled by compression middleware
      res.status(201).json(responsePayload);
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


  // Lightweight on-screen monitor refresh. This endpoint deliberately does
  // not save an analysis or consume analysis/session quota; it only refreshes
  // the selected timeframe's latest closed candles and live quote.
  router.post('/analyze/refresh', async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
      return;
    }
    const symbol = typeof req.body?.symbol === 'string' ? req.body.symbol.trim().toUpperCase() : '';
    const timeframe = typeof req.body?.timeframe === 'string' ? req.body.timeframe.trim().toLowerCase() : '';
    if (!isSupportedSymbol(symbol) || !isSupportedTimeframe(timeframe)) {
      res.status(400).json({ error: 'invalid_market', message: 'A supported symbol and timeframe are required.' });
      return;
    }

    try {
      let candleResult: EngineCandle[] = [];
      try {
        candleResult = deps.getCandles
          ? await deps.getCandles(symbol, timeframe, 500)
          : (await fetchBiquoteOhlc(symbol, timeframe, 500)).candles;
      } catch (candleError) {
        console.warn('[analyze/refresh] live candle source unavailable:', candleError instanceof Error ? candleError.message : candleError);
      }
      // A closed-market provider may stop returning OHLC even though the last
      // completed session is already stored. Use those candles for context only.
      if (candleResult.length < 30 && !deps.getCandles) {
        const supabase = getSupabaseAdmin();
        if (supabase) {
          try {
            candleResult = await getStoredCandles(supabase, symbol, timeframe, 500);
          } catch (storedError) {
            console.warn('[analyze/refresh] stored candle fallback unavailable:', storedError instanceof Error ? storedError.message : storedError);
          }
        }
      }
      const candles = candleResult
        .map((candle) => ({ ...candle, ts: candle.ts instanceof Date ? candle.ts : new Date(candle.ts) }))
        .filter((candle) => Number.isFinite(candle.ts.getTime()))
        .sort((a, b) => a.ts.getTime() - b.ts.getTime());
      let quoteResult: Record<string, MarketQuoteInput> = {};
      try {
        quoteResult = await (deps.getLatestQuote ?? fetchBiquoteLatest)([symbol]);
      } catch (quoteError) {
        console.warn('[analyze/refresh] live quote unavailable:', quoteError instanceof Error ? quoteError.message : quoteError);
      }
      if (candles.length < 30) {
        res.status(503).json({
          error: 'insufficient_candles',
          message: `Not enough fresh ${timeframe} candles to refresh setup discovery.`,
          scannedAt: new Date().toISOString(),
          setups: [],
          entryModelCandidates: [],
        });
        return;
      }

      const output = deps.runEngine
        ? deps.runEngine(symbol, timeframe, candles)
        : analyzeIctSmc(symbol, timeframe, candles);
      const rawQuote = quoteResult[symbol];
      const quote = rawQuote
        ? assessMarketQuote(rawQuote, timeframe, averageTrueRange(candles, 14))
        : null;
      const scan = quote
        ? filterLiveSetups(output.setups, output.entryModelCandidates ?? [], quote, timeframe, candles)
        : {
            // Keep candle-derived candidates visible, but do not treat them as
            // live entries or infer invalidation without a fresh quote.
            setups: [],
            candidates: selectPrimaryEntryModelCandidate(output.entryModelCandidates ?? []),
            rejectedSetups: output.setups.length,
            rejectedCandidates: Math.max(0, (output.entryModelCandidates ?? []).length - 1),
            lifecycle: output.setups.map((setup, setupIndex) => ({
              setupIndex,
              direction: setup.direction,
              status: 'unavailable' as const,
              terminal: false,
            })),
          };
      res.set('Cache-Control', 'no-store');
      res.status(200).json({
        symbol,
        timeframe,
        scannedAt: new Date().toISOString(),
        sourceCandleAt: candles.at(-1)?.ts.toISOString() ?? null,
        ...(quote ? { marketQuote: quote } : {}),
        setups: scan.setups,
        entryModelCandidates: scan.candidates,
        confluence: output.confluence,
        chartPatterns: output.chartPatterns,
        rejectedSetups: scan.rejectedSetups,
        rejectedCandidates: scan.rejectedCandidates,
        setupLifecycle: scan.lifecycle,
      });
    } catch (err) {
      console.error('[analyze/refresh] live setup scan failed:', err instanceof Error ? err.message : err);
      res.status(503).json({
        error: 'live_scan_unavailable',
        message: 'Live setup refresh is temporarily unavailable. The previous snapshot is not being treated as current.',
        scannedAt: new Date().toISOString(),
        setups: [],
        entryModelCandidates: [],
      });
    }
  });

  return router;
}