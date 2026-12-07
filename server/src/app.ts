import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { checkSupabaseConnection } from './lib/supabase.js';
import {
  createRequireAuth,
  createRequireCronSecret,
  type TokenVerifier,
} from './middleware/auth.js';
import { createAnalyzeRouter, type AnalyzeRouteDeps } from './routes/analyze.js';
import { createCandlesRouter, type CandlesRouteDeps } from './routes/candles.js';
import { createCronRouter, handleTick, type CronRouteDeps } from './routes/cron.js';
import { createInvoicesRouter, type InvoicesRouteDeps } from './routes/invoices.js';
import { createMeRouter, type MeRouteDeps } from './routes/me.js';
import { createAnalyzeScreenshotRouter, type AnalyzeScreenshotRouteDeps } from './routes/analyzeScreenshot.js';

export interface AppOptions {
  verifyToken?: TokenVerifier;
  cronSecret?: string;
  cronDeps?: CronRouteDeps;
  meDeps?: MeRouteDeps;
  analyzeDeps?: AnalyzeRouteDeps;
  candlesDeps?: CandlesRouteDeps;
  invoicesDeps?: InvoicesRouteDeps;
  analyzeScreenshotDeps?: AnalyzeScreenshotRouteDeps;
}

export function createApp(options: AppOptions = {}) {
  const app = express();

  app.use(helmet());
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
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', async (_req, res) => {
    try {
      const db = await checkSupabaseConnection();
      const status = db.connected ? 200 : 503;

      res.status(status).json({
        ok: db.connected,
        service: 'arcametra-server',
        supabase: db.connected ? 'connected' : db.configured ? 'error' : 'not_configured',
        ...(db.error ? { error: db.error } : {}),
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(503).json({
        ok: false,
        service: 'arcametra-server',
        supabase: 'error',
        error: err instanceof Error ? err.message : 'Unknown error',
        timestamp: new Date().toISOString(),
      });
    }
  });

  const cronMiddleware = createRequireCronSecret(options.cronSecret);
  const cronRouter = createCronRouter(options.cronDeps);
  app.use('/api/cron', cronMiddleware, cronRouter);
  // The public cron contract names the market job /tick; mount only /tick here so
  // other routes are not intercepted by requireCronSecret.
  app.get('/tick', cronMiddleware, handleTick);

  const authMiddleware = createRequireAuth(options.verifyToken);
  app.use('/api', authMiddleware, createMeRouter(options.meDeps));
  app.use('/api', authMiddleware, createAnalyzeRouter(options.analyzeDeps));
  app.use('/api', authMiddleware, createCandlesRouter(options.candlesDeps));
  app.use('/api', authMiddleware, createInvoicesRouter(options.invoicesDeps));
  app.use(
    '/api',
    authMiddleware,
    createAnalyzeScreenshotRouter(options.analyzeScreenshotDeps),
  );

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}
