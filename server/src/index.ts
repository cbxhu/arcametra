import { createApp } from './app.js';
import { env } from './config/env.js';
import { createServer } from 'http';
import { initRealtimeBroadcaster } from './services/realtimeBroadcaster.js';
import { getBiquoteSignalRManager } from './services/biquoteSignalR.js';

const app = createApp();
const httpServer = createServer(app);

// Initialize real-time broadcaster (WebSocket + SignalR)
initRealtimeBroadcaster(httpServer);

// Start SignalR manager (it will connect on first subscribe)
getBiquoteSignalRManager();

httpServer.listen(env.port, '0.0.0.0', () => {
  console.log(`Arcametra server listening on http://0.0.0.0:${env.port} (${env.nodeEnv})`);
  console.log(`Real-time WebSocket available at ws://0.0.0.0:${env.port}/api/realtime`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('[server] SIGTERM received, shutting down gracefully...');
  httpServer.close(() => {
    console.log('[server] HTTP server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('[server] SIGINT received, shutting down gracefully...');
  httpServer.close(() => {
    console.log('[server] HTTP server closed');
    process.exit(0);
  });
});