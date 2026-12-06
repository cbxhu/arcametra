import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { checkSupabaseConnection } from './lib/supabase.js';

export function createApp() {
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

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  return app;
}
