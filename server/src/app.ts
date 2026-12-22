import compression from 'compression';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { checkSupabaseConnection, getSupabaseAdmin } from './lib/supabase.js';
import { TtlCache } from './lib/cache.js';
import {
  createRequireAuth,
  createRequireCronSecret,
  type TokenVerifier,
} from './middleware/auth.js';
import { createRequireNotBanned } from './middleware/adminAuth.js';
import { createAnalyzeRouter, type AnalyzeRouteDeps } from './routes/analyze.js';
import { createCalendarRouter } from './routes/calendar.js';
import { createCandlesRouter, type CandlesRouteDeps } from './routes/candles.js';
import { createCronRouter, handleTick, type CronRouteDeps } from './routes/cron.js';
import { fetchBiquoteOhlc } from './services/marketData.js';
import { refreshCalendar } from './services/calendar.js';
import { createMeRouter, type MeRouteDeps } from './routes/me.js';
import { createAdminRouter, type AdminRouteDeps } from './routes/admin.js';
import { createContactRouter, type ContactRouteDeps } from './routes/contact.js';
import { createChatRouter, type ChatRouteDeps } from './routes/chat.js';
import { createNewsRouter, type NewsRouteDeps } from './routes/news.js';
import { createLivePriceRouter } from './routes/livePrice.js';
import { createBacktestRouter, type BacktestRouteDeps } from './routes/backtest.js';
import { createSignalOutcomesRouter, type SignalOutcomesRouteDeps } from './routes/signalOutcomes.js';
import { createMarketOverviewRouter } from './routes/marketOverview.js';
import { createTelegramBotRouter, createTelegramUserRouter, cleanupExpiredTelegramLinkCodes } from './routes/telegram.js';
import { createPaymentsRouter, type PaymentsRouteDeps } from './routes/payments.js';
import { computeAllMarketOverviews } from './services/marketOverview.js';
import { recordEgress } from './routes/me.js';
import { takeSupabaseCalls } from './lib/supabaseCounter.js';

export interface AppOptions {
  verifyToken?: TokenVerifier;
  cronSecret?: string;
  cronDeps?: CronRouteDeps;
  newsDeps?: NewsRouteDeps;
  contactDeps?: ContactRouteDeps;
  chatDeps?: ChatRouteDeps;
  meDeps?: MeRouteDeps;
  analyzeDeps?: AnalyzeRouteDeps;
  backtestDeps?: BacktestRouteDeps;
  candlesDeps?: CandlesRouteDeps;
  adminDeps?: AdminRouteDeps;
  signalOutcomesDeps?: SignalOutcomesRouteDeps;
  paymentsDeps?: PaymentsRouteDeps;
  notBannedDeps?: {
    checkBanned?: (userId: string) => Promise<{ banned: boolean; reason: string | null }>;
  };
}

/**
 * /ready cache: 30 seconds TTL. Database readiness checks are explicit
 * diagnostics; the Render /health liveness probe never queries Supabase.
 */
const healthCache = new TtlCache<string, {
  ok: boolean;
  service: string;
  supabase: string;
  timestamp: string;
  error?: string;
}>(30 * 1000);

/** Only allow HTTPS preview hosts owned by this Arcametra Vercel project. */
export function isTrustedArcametraPreviewOrigin(origin: string): boolean {
  return /^https:\/\/arcametra(?:-[a-z0-9-]+)?-cbxhus-projects\.vercel\.app$/i.test(origin);
}

export function createApp(options: AppOptions = {}) {
  const app = express();

  app.use(helmet());
  // Gzip compression for all responses (keeps payloads small for mobile clients).
  app.use(compression());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          return callback(null, true);
        }
        if (env.allowedOrigins.length === 0 && env.nodeEnv !== 'production') {
          return callback(null, true);
        }
        if (env.allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        if (isTrustedArcametraPreviewOrigin(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  // Liveness probe: must not query Supabase. Render calls this endpoint
  // repeatedly; probing the database here generated hundreds of needless
  // HEAD requests against profiles without improving process health checks.
  app.get('/health', (_req, res) => {
    res.set('Cache-Control', 'no-store').status(200).json({
      ok: true,
      service: 'arcametra-server',
      supabase: env.supabaseUrl && env.supabaseServiceRoleKey ? 'configured' : 'not_configured',
      timestamp: new Date().toISOString(),
    });
  });

  // Readiness probe: explicitly checks Supabase, cached briefly so manual
  // diagnostics do not hammer the database. Render should use /health.
  app.get('/ready', async (_req, res) => {
    const cached = healthCache.get('health');
    if (cached) {
      res.set('Cache-Control', 'no-store').status(cached.ok ? 200 : 503).json(cached);
      return;
    }

    try {
      const db = await checkSupabaseConnection();
      const payload = {
        ok: db.connected,
        service: 'arcametra-server',
        supabase: db.connected ? 'connected' : db.configured ? 'error' : 'not_configured',
        ...(db.error ? { error: db.error } : {}),
        timestamp: new Date().toISOString(),
      };
      healthCache.set('health', payload);
      res.set('Cache-Control', 'no-store').status(db.connected ? 200 : 503).json(payload);
    } catch (err) {
      const payload = {
        ok: false,
        service: 'arcametra-server',
        supabase: 'error',
        error: err instanceof Error ? err.message : 'Unknown error',
        timestamp: new Date().toISOString(),
      };
      healthCache.set('health', payload);
      res.set('Cache-Control', 'no-store').status(503).json(payload);
    }
  });

  const cronMiddleware = createRequireCronSecret(options.cronSecret);
  const cronRouter = createCronRouter({
    ...options.cronDeps,
    runCalendarRefresh: async () => {
      await refreshCalendar();
    },
    runMarketOverviewCompute: async () => {
      return computeAllMarketOverviews();
    },
  });
  app.use('/api/cron', cronMiddleware, cronRouter);
  // The public cron contract names the market job /tick; mount only /tick here so
  // other routes are not intercepted by requireCronSecret.
  app.get(
    '/tick',
    cronMiddleware,
    (_req, res) =>
      void handleTick(_req, res, {
        ...options.cronDeps,
        runCalendarRefresh: async () => { await refreshCalendar(); },
        runMarketOverviewCompute: async () => { return computeAllMarketOverviews(); },
      }),
  );

  // Public contact form route (no auth required) — mounted before auth middleware.
  app.use('/api', createContactRouter(options.contactDeps));

  const authMiddleware = createRequireAuth(options.verifyToken);
  const notBannedMiddleware = createRequireNotBanned(options.notBannedDeps);
   // Ban check applies to every authenticated API route.
  app.use('/api', authMiddleware, notBannedMiddleware);
  app.use('/api', authMiddleware, createCalendarRouter());
  app.use('/api', authMiddleware, createMeRouter(options.meDeps));
  app.use('/api', authMiddleware, createPaymentsRouter(options.paymentsDeps));
  app.use(
    '/api',
    authMiddleware,
    createAnalyzeRouter({
      ...options.analyzeDeps,
      getCandles: options.analyzeDeps?.getCandles
        ? options.analyzeDeps.getCandles
        : async (symbol: string, timeframe: string, limit: number) => {
            const result = await fetchBiquoteOhlc(symbol, timeframe, limit);
            return result.candles;
          },
    }),
  );
  app.use('/api', authMiddleware, createBacktestRouter(options.backtestDeps));
  app.use('/api', authMiddleware, createCandlesRouter(options.candlesDeps));

  // Admin endpoints enforce their own permissions, allowing explicitly assigned admins.
  app.use('/api/admin', authMiddleware, createAdminRouter(options.adminDeps));

  app.use('/api', authMiddleware, createNewsRouter(options.newsDeps));

  app.use('/api', authMiddleware, createLivePriceRouter());

  // Bot router: mounted BEFORE authMiddleware (like contact router), protected only by x-bot-secret
  app.use('/api', createTelegramBotRouter());

  // Auth middleware for user routes
  app.use('/api', authMiddleware, notBannedMiddleware);

  // User router: mounted AFTER authMiddleware
  app.use('/api', createTelegramUserRouter());

  app.use('/api', authMiddleware, createSignalOutcomesRouter(options.signalOutcomesDeps ?? { supabase: getSupabaseAdmin() ?? undefined }));

  app.use('/api', authMiddleware, createChatRouter(options.chatDeps));

  app.use('/api', authMiddleware, createMarketOverviewRouter());

  // Egress tracking: record approximate outbound bytes for /api responses so
  // operators can monitor Supabase-bound data volume without calling Supabase.
  app.use((_req, res, next) => {
    const originalSend = res.send;
    res.send = function (body) {
      const endpoint = (_req as any).route?.path ?? 'unknown';
      const bytes = body ? Buffer.byteLength(body) : 0;
      if (endpoint) recordEgress(endpoint, bytes);
      return originalSend.call(this, body);
    };
    next();
  });

  // Log Supabase calls per request for egress monitoring.
  app.use((req, res, next) => {
    const originalJson = res.json;
    res.json = function (body: any) {
      const calls = takeSupabaseCalls();
      const total = Object.values(calls).reduce((a, b) => a + b, 0);
      const endpoint = (req as any).route?.path ?? 'unknown';
      if (total > 0) {
        // eslint-disable-next-line no-console
        console.log(`[supabase-calls] ${req.method} ${endpoint} ${total} calls ${JSON.stringify(calls)}`);
      }
      return originalJson.call(this, body);
    };
    next();
  });

  // CORS error handler: return JSON 403 instead of 500 HTML when origin is rejected.
  // Logs only the origin (no secrets, no message content).
  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err.message && err.message.includes('Origin not allowed by CORS')) {
      console.warn('[cors] Rejected origin:', _req.headers.origin ?? '(none)');
      res.status(403).set('Content-Type', 'application/json').json({
        error: 'cors_forbidden',
        message: 'Origin not allowed by CORS.',
      });
      return;
    }
    // Fall through to default error handling for other errors.
    res.status(500).json({ error: 'internal_server_error', message: 'An unexpected error occurred.' });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}
