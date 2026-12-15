/**
 * Real-time Broadcaster WebSocket Server
 *
 * Broadcasts live biquote ticks to connected web clients.
 * Clients connect via WebSocket to receive live chart updates.
 *
 * Protocol:
 * - Client -> Server: { type: 'subscribe', symbol: 'XAUUSD', timeframe: '15m' }
 * - Client -> Server: { type: 'unsubscribe', symbol: 'XAUUSD', timeframe: '15m' }
 * - Server -> Client: { type: 'tick', symbol: 'XAUUSD', price, time }
 * - Server -> Client: { type: 'status', connected: true, subscriberCount: 5 }
 * - Server -> Client: { type: 'error', message: '...' }
 * - Server -> Client: { type: 'pong' }
 * - Server -> Client: { type: 'subscribed', symbol, timeframe, subscriberCount }
 * - Server -> Client: { type: 'unsubscribed', symbol, timeframe }
 */

import { WebSocketServer, WebSocket } from 'ws';
import { createServer, Server as HttpServer } from 'http';
import { getBiquoteTickStream, RealtimeTick } from './biquoteSignalR.js';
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

type ServerMessageType = 'tick' | 'status' | 'error' | 'pong' | 'subscribed' | 'unsubscribed';

interface ServerMessage {
  type: ServerMessageType;
  symbol?: string;
  timeframe?: string;
  price?: number;
  time?: number;
  connected?: boolean;
  subscriberCount?: number;
  message?: string;
}

export class RealtimeBroadcaster {
  private wss: WebSocketServer | null = null;
  private clients = new Map<WebSocket, ClientConnection>();
  private stream = getBiquoteTickStream();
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

    this.stream.on('tick', (tick: RealtimeTick) => this.broadcastTick(tick));
    this.stream.start();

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

  private handleSubscribe(ws: WebSocket, client: ClientConnection, symbol: string, timeframe: string): void {
    client.subscriptions.add(`${symbol.toUpperCase()}:${timeframe.toLowerCase()}`);
    this.send(ws, { type: 'subscribed', symbol, timeframe });
  }

  private handleUnsubscribe(client: ClientConnection, symbol: string, timeframe: string): void {
    const subKey = `${symbol.toUpperCase()}:${timeframe.toLowerCase()}`;
    client.subscriptions.delete(subKey);
    this.send(client.ws, { type: 'unsubscribed', symbol, timeframe });
  }

  private handleDisconnect(ws: WebSocket, client: ClientConnection): void {
    this.clients.delete(ws);
    console.log(`[realtimeBroadcaster] Client disconnected (${this.clients.size} total)`);
  }

  private broadcastTick(tick: RealtimeTick): void {
    const prefix = `${tick.symbol}:`;
    for (const [ws, client] of this.clients) {
      if ([...client.subscriptions].some((k) => k.startsWith(prefix))) {
        this.send(ws, { type: 'tick', ...tick });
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