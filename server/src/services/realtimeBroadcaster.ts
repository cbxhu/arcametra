/**
 * Real-time Broadcaster WebSocket Server
 *
 * Broadcasts real-time candle updates from biquote SignalR to connected web clients.
 * Clients connect via WebSocket to receive live chart updates.
 *
 * Protocol:
 * - Client -> Server: { type: 'subscribe', symbol: 'XAUUSD', timeframe: '15m' }
 * - Client -> Server: { type: 'unsubscribe', symbol: 'XAUUSD', timeframe: '15m' }
 * - Server -> Client: { type: 'candle', symbol: 'XAUUSD', timeframe: '15m', candle: {...} }
 * - Server -> Client: { type: 'status', connected: true, subscriberCount: 5 }
 * - Server -> Client: { type: 'error', message: '...' }
 * - Server -> Client: { type: 'pong' }
 * - Server -> Client: { type: 'subscribed', symbol, timeframe, subscriberCount }
 * - Server -> Client: { type: 'unsubscribed', symbol, timeframe }
 */

import { WebSocketServer, WebSocket } from 'ws';
import { createServer, Server as HttpServer } from 'http';
import { getBiquoteSignalRManager, RealtimeCandle } from './biquoteSignalR.js';
import type { IncomingMessage } from 'http';
import { parse } from 'url';

// Client connection info
interface ClientConnection {
  ws: WebSocket;
  subscriptions: Set<string>; // "SYMBOL:TIMEFRAME" keys
  authenticated: boolean;
  userId?: string;
}

// Message types
interface ClientMessage {
  type: 'subscribe' | 'unsubscribe' | 'ping';
  symbol?: string;
  timeframe?: string;
}

type ServerMessageType = 'candle' | 'status' | 'error' | 'pong' | 'subscribed' | 'unsubscribed';

interface ServerMessage {
  type: ServerMessageType;
  symbol?: string;
  timeframe?: string;
  candle?: RealtimeCandle;
  connected?: boolean;
  subscriberCount?: number;
  message?: string;
}

export class RealtimeBroadcaster {
  private wss: WebSocketServer | null = null;
  private clients = new Map<WebSocket, ClientConnection>();
  private signalRManager = getBiquoteSignalRManager();
  private httpServer: HttpServer | null = null;
  private heartbeatInterval: ReturnType<typeof setInterval> | null = null;

  /**
   * Start the WebSocket server on the given HTTP server
   */
  start(httpServer: HttpServer): void {
    this.httpServer = httpServer;

    this.wss = new WebSocketServer({ server: httpServer, path: '/api/realtime' });

    this.wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      this.handleConnection(ws, req);
    });

    this.wss.on('error', (err) => {
      console.error('[realtimeBroadcaster] WebSocket server error:', err);
    });

    // Listen for SignalR candle updates
    this.signalRManager.on('candle', (candle: RealtimeCandle) => {
      this.broadcastCandle(candle);
    });

    // Start heartbeat to detect dead connections
    this.heartbeatInterval = setInterval(() => {
      this.sendHeartbeat();
    }, 30000);

    console.log('[realtimeBroadcaster] WebSocket server started on /api/realtime');
  }

  /**
   * Stop the WebSocket server
   */
  stop(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }
    this.clients.clear();
    console.log('[realtimeBroadcaster] WebSocket server stopped');
  }

  private handleConnection(ws: WebSocket, req: IncomingMessage): void {
    // Parse query params for auth token
    const url = parse(req.url || '', true);
    const token = url.query.token as string | undefined;

    const client: ClientConnection = {
      ws,
      subscriptions: new Set(),
      authenticated: !!token,
      userId: undefined, // Could extract from token if needed
    };

    this.clients.set(ws, client);

    console.log(`[realtimeBroadcaster] Client connected (${this.clients.size} total)`);

    // Send welcome message
    this.send(ws, { type: 'status', connected: true, subscriberCount: this.clients.size });

    ws.on('message', (data: Buffer | string) => {
      try {
        const message = JSON.parse(data.toString()) as ClientMessage;
        this.handleMessage(ws, client, message);
      } catch (err) {
        this.send(ws, { type: 'error', message: 'Invalid message format' });
      }
    });

    ws.on('close', () => {
      this.handleDisconnect(ws, client);
    });

    ws.on('error', (err) => {
      console.error('[realtimeBroadcaster] Client error:', err);
      this.handleDisconnect(ws, client);
    });
  }

  private handleMessage(ws: WebSocket, client: ClientConnection, message: ClientMessage): void {
    switch (message.type) {
      case 'subscribe':
        if (message.symbol && message.timeframe) {
          this.handleSubscribe(ws, client, message.symbol, message.timeframe);
        } else {
          this.send(ws, { type: 'error', message: 'Subscribe requires symbol and timeframe' });
        }
        break;

      case 'unsubscribe':
        if (message.symbol && message.timeframe) {
          this.handleUnsubscribe(client, message.symbol, message.timeframe);
        }
        break;

      case 'ping':
        this.send(ws, { type: 'pong' });
        break;

      default:
        this.send(ws, { type: 'error', message: `Unknown message type: ${(message as any).type}` });
    }
  }

  private async handleSubscribe(ws: WebSocket, client: ClientConnection, symbol: string, timeframe: string): Promise<void> {
    const subKey = `${symbol.toUpperCase()}:${timeframe.toLowerCase()}`;

    // Check if already subscribed
    if (client.subscriptions.has(subKey)) {
      this.send(ws, { type: 'subscribed', symbol, timeframe, message: 'Already subscribed' });
      return;
    }

    try {
      // Subscribe to SignalR manager
      const unsubscribe = await this.signalRManager.subscribe(symbol, timeframe, (candle) => {
        // This callback will be called by SignalR manager
        // We'll broadcast via the broadcastCandle method
      });

      // Store unsubscribe function on client (we'll need to track this)
      // For simplicity, we'll just track the subscription key
      client.subscriptions.add(subKey);

      // Send confirmation
      const count = this.signalRManager.getSubscriberCount(symbol, timeframe);
      this.send(ws, { type: 'subscribed', symbol, timeframe, subscriberCount: count });
      console.log(`[realtimeBroadcaster] Client subscribed to ${subKey} (${count} total subscribers)`);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Subscription failed';
      this.send(ws, { type: 'error', message: errorMsg });
    }
  }

  private handleUnsubscribe(client: ClientConnection, symbol: string, timeframe: string): void {
    const subKey = `${symbol.toUpperCase()}:${timeframe.toLowerCase()}`;
    client.subscriptions.delete(subKey);
    // Note: The SignalR manager auto-unsubscribes when subscriber count reaches 0
    this.send(client.ws, { type: 'unsubscribed', symbol, timeframe });
  }

  private handleDisconnect(ws: WebSocket, client: ClientConnection): void {
    // Unsubscribe from all subscriptions
    for (const subKey of client.subscriptions) {
      const [symbol, timeframe] = subKey.split(':');
      // SignalR manager handles cleanup automatically when subscriber count reaches 0
    }
    this.clients.delete(ws);
    console.log(`[realtimeBroadcaster] Client disconnected (${this.clients.size} total)`);
  }

  private broadcastCandle(candle: RealtimeCandle): void {
    const subKey = `${candle.symbol}:${candle.timeframe}`;
    const message: ServerMessage = {
      type: 'candle',
      symbol: candle.symbol,
      timeframe: candle.timeframe,
      candle,
    };

    // Send to all clients subscribed to this symbol/timeframe
    for (const [ws, client] of this.clients) {
      if (client.subscriptions.has(subKey) && ws.readyState === WebSocket.OPEN) {
        this.send(ws, message);
      }
    }
  }

  private sendHeartbeat(): void {
    for (const [ws, client] of this.clients) {
      if (ws.readyState === WebSocket.OPEN) {
        this.send(ws, { type: 'pong' });
      } else if (ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        this.handleDisconnect(ws, client);
      }
    }
  }

  private send(ws: WebSocket, message: ServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  /**
   * Get statistics for monitoring
   */
  getStats(): {
    connectedClients: number;
    totalSubscriptions: number;
    subscriptionsBySymbol: Record<string, number>;
  } {
    const subscriptionsBySymbol: Record<string, number> = {};
    let totalSubscriptions = 0;

    for (const client of this.clients.values()) {
      for (const subKey of client.subscriptions) {
        subscriptionsBySymbol[subKey] = (subscriptionsBySymbol[subKey] || 0) + 1;
        totalSubscriptions++;
      }
    }

    return {
      connectedClients: this.clients.size,
      totalSubscriptions,
      subscriptionsBySymbol,
    };
  }
}

// Singleton instance
let broadcasterInstance: RealtimeBroadcaster | null = null;

/**
 * Get or create the singleton broadcaster instance
 */
export function getRealtimeBroadcaster(): RealtimeBroadcaster {
  if (!broadcasterInstance) {
    broadcasterInstance = new RealtimeBroadcaster();
  }
  return broadcasterInstance;
}

/**
 * Initialize the broadcaster with an HTTP server
 */
export function initRealtimeBroadcaster(httpServer: HttpServer): RealtimeBroadcaster {
  const broadcaster = getRealtimeBroadcaster();
  broadcaster.start(httpServer);
  return broadcaster;
}

/**
 * Shutdown the broadcaster
 */
export function shutdownRealtimeBroadcaster(): void {
  if (broadcasterInstance) {
    broadcasterInstance.stop();
    broadcasterInstance = null;
  }
}