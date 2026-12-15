/**
 * biquote.io SignalR Client Manager
 *
 * Maintains a SINGLE SignalR connection per symbol/timeframe on the server side.
 * Broadcasts real-time candle updates to connected clients via internal event emitter.
 * This prevents 15,000 users from creating 15,000 connections to biquote (which would cause 429s).
 *
 * biquote.io SignalR Hub: https://biquote.io/hubs/quotes
 * Methods: Subscribe(symbol, interval), Unsubscribe(symbol, interval)
 * Events: onQuote(symbol, interval, data)
 */

import { EventEmitter } from 'events';
import { BIQUOTE_SYMBOL_MAP, BIQUOTE_INTERVAL_MAP } from './biquote.js';

// Re-export for convenience
export { BIQUOTE_SYMBOL_MAP, BIQUOTE_INTERVAL_MAP };

// SignalR connection states
export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';

// Subscriber info for tracking connected clients
interface Subscriber {
  id: string;
  symbol: string;
  timeframe: string;
  callback: (candle: RealtimeCandle) => void;
}

// Real-time candle data from biquote SignalR
export interface RealtimeCandle {
  symbol: string;           // Internal symbol (e.g., 'XAUUSD')
  timeframe: string;        // Internal timeframe (e.g., '15m')
  timestamp: number;        // Candle open time (ms since epoch)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  isOpen: boolean;          // True if this is the currently forming candle
  tickCount?: number;
  bid?: number;
  ask?: number;
}

// Connection status for monitoring
export interface ConnectionStatus {
  biquoteSymbol: string;
  interval: string;
  state: ConnectionState;
  subscriberCount: number;
  lastMessageTime: number | null;
  error: string | null;
}

/**
 * Manages biquote SignalR connections with automatic reconnection and subscriber multiplexing.
 * Uses @microsoft/signalr for the SignalR client.
 */
export class BiquoteSignalRManager extends EventEmitter {
  private connections = new Map<string, SignalRConnection>();
  private subscribers = new Map<string, Set<Subscriber>>();
  private signalRModule: any = null; // Lazy-loaded @microsoft/signalr
  private hubUrl = 'https://biquote.io/hubs/quotes';

  /**
   * Get or create a connection key
   */
  private getConnectionKey(symbol: string, timeframe: string): string {
    return `${symbol}:${timeframe}`;
  }

  /**
   * Get the biquote symbol and interval for a given internal symbol/timeframe
   */
  private getBiquoteParams(symbol: string, timeframe: string): { biquoteSymbol: string; interval: string } | null {
    const biquoteSymbol = BIQUOTE_SYMBOL_MAP[symbol];
    const interval = BIQUOTE_INTERVAL_MAP[timeframe];
    if (!biquoteSymbol || !interval) return null;
    return { biquoteSymbol, interval };
  }

  /**
   * Lazily load the SignalR module (to avoid bundling issues)
   */
  private async getSignalR(): Promise<any> {
    if (this.signalRModule) return this.signalRModule;
    try {
      // Dynamic import to avoid issues with ES modules
      const module = await import('@microsoft/signalr');
      this.signalRModule = module;
      return module;
    } catch (err) {
      console.error('[biquoteSignalR] Failed to load @microsoft/signalr:', err);
      throw new Error('SignalR client not available. Install @microsoft/signalr');
    }
  }

  /**
   * Subscribe to real-time candles for a symbol/timeframe.
   * Returns an unsubscribe function.
   */
  async subscribe(
    symbol: string,
    timeframe: string,
    callback: (candle: RealtimeCandle) => void
  ): Promise<() => void> {
    const params = this.getBiquoteParams(symbol, timeframe);
    if (!params) {
      throw new Error(`Unsupported symbol/timeframe: ${symbol}/${timeframe}`);
    }

    const connKey = this.getConnectionKey(symbol, timeframe);
    const subscriberId = `${connKey}:${Date.now()}:${Math.random().toString(36).slice(2, 9)}`;

    // Add subscriber
    if (!this.subscribers.has(connKey)) {
      this.subscribers.set(connKey, new Set());
    }
    const subscriber: Subscriber = { id: subscriberId, symbol, timeframe, callback };
    this.subscribers.get(connKey)!.add(subscriber);

    // Get or create connection
    let conn = this.connections.get(connKey);
    if (!conn) {
      conn = new SignalRConnection(connKey, params.biquoteSymbol, params.interval, this.hubUrl, await this.getSignalR(), this);
      this.connections.set(connKey, conn);
      conn.connect().catch((err) => {
        console.error(`[biquoteSignalR] Connection failed for ${connKey}:`, err);
      });
    }

    // Notify subscriber of current state if connected
    if (conn.state === 'connected' && conn.lastCandle) {
      callback(conn.lastCandle);
    }

    // Return unsubscribe function
    return () => {
      const subs = this.subscribers.get(connKey);
      if (subs) {
        subs.delete(subscriber);
        if (subs.size === 0) {
          this.subscribers.delete(connKey);
          // Disconnect if no more subscribers
          conn?.disconnect();
          this.connections.delete(connKey);
        }
      }
    };
  }

  /**
   * Broadcast a candle update to all subscribers of a symbol/timeframe
   */
  broadcast(symbol: string, timeframe: string, candle: RealtimeCandle): void {
    const connKey = this.getConnectionKey(symbol, timeframe);
    const subs = this.subscribers.get(connKey);
    if (subs) {
      for (const sub of subs) {
        try {
          sub.callback(candle);
        } catch (err) {
          console.error('[biquoteSignalR] Subscriber callback error:', err);
        }
      }
    }
    // Also emit on the manager for monitoring
    this.emit('candle', candle);
  }

  /**
   * Get status of all connections
   */
  getStatus(): ConnectionStatus[] {
    const statuses: ConnectionStatus[] = [];
    for (const [connKey, conn] of this.connections) {
      const subs = this.subscribers.get(connKey);
      statuses.push({
        biquoteSymbol: conn.biquoteSymbol,
        interval: conn.interval,
        state: conn.state,
        subscriberCount: subs?.size ?? 0,
        lastMessageTime: conn.lastMessageTime,
        error: conn.error,
      });
    }
    return statuses;
  }

  /**
   * Get subscriber count for a specific symbol/timeframe
   */
  getSubscriberCount(symbol: string, timeframe: string): number {
    const connKey = this.getConnectionKey(symbol, timeframe);
    return this.subscribers.get(connKey)?.size ?? 0;
  }

  /**
   * Shutdown all connections
   */
  shutdown(): void {
    for (const conn of this.connections.values()) {
      conn.disconnect();
    }
    this.connections.clear();
    this.subscribers.clear();
  }
}

/**
 * Internal SignalR connection wrapper
 */
class SignalRConnection {
  public state: ConnectionState = 'disconnected';
  public lastCandle: RealtimeCandle | null = null;
  public lastMessageTime: number | null = null;
  public error: string | null = null;

  private hubConnection: any = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private readonly maxReconnectAttempts = 10;
  private readonly baseReconnectDelay = 1000; // 1 second

  constructor(
    public readonly key: string,
    public readonly biquoteSymbol: string,
    public readonly interval: string,
    private readonly hubUrl: string,
    private readonly signalR: any,
    private readonly manager: BiquoteSignalRManager
  ) {}

  async connect(): Promise<void> {
    if (this.state === 'connected' || this.state === 'connecting') return;

    this.state = 'connecting';
    this.error = null;

    try {
      this.hubConnection = new this.signalR.HubConnectionBuilder()
        .withUrl(this.hubUrl, {
          transport: this.signalR.HttpTransportType.WebSockets,
          skipNegotiation: true,
        })
        .withAutomaticReconnect({
          nextRetryDelayInMilliseconds: (retryContext: any) => {
            const delay = Math.min(this.baseReconnectDelay * Math.pow(2, retryContext.previousRetryCount), 30000);
            return delay;
          },
        })
        .configureLogging(this.signalR.LogLevel.Warning)
        .build();

      // Handle incoming quotes
      this.hubConnection.on('ReceiveQuote', (data: any) => {
        this.handleQuote(data);
      });

      // Handle connection events
      this.hubConnection.onclose((err: any) => {
        this.state = 'reconnecting';
        this.error = err?.message ?? 'Connection closed';
        console.warn(`[biquoteSignalR] ${this.key} connection closed:`, this.error);
      });

      this.hubConnection.onreconnecting((err: any) => {
        this.state = 'reconnecting';
        this.error = err?.message ?? 'Reconnecting...';
        console.log(`[biquoteSignalR] ${this.key} reconnecting...`);
      });

      this.hubConnection.onreconnected(() => {
        this.state = 'connected';
        this.error = null;
        this.reconnectAttempts = 0;
        console.log(`[biquoteSignalR] ${this.key} reconnected`);
        // Resubscribe after reconnection
        this.subscribe();
      });

      await this.hubConnection.start();
      this.state = 'connected';
      this.error = null;
      this.reconnectAttempts = 0;
      console.log(`[biquoteSignalR] ${this.key} connected`);

      // Subscribe to the symbol/interval
      this.subscribe();
    } catch (err) {
      this.state = 'error';
      this.error = err instanceof Error ? err.message : 'Connection failed';
      console.error(`[biquoteSignalR] ${this.key} connection error:`, this.error);
      this.scheduleReconnect();
    }
  }

  private subscribe(): void {
    if (this.hubConnection?.state === this.signalR.HubConnectionState.Connected) {
      this.hubConnection.invoke('Subscribe', this.biquoteSymbol, this.interval).catch((err: any) => {
        console.error(`[biquoteSignalR] ${this.key} subscribe error:`, err);
      });
    }
  }

  private handleQuote(data: any): void {
    // biquote SignalR data format:
    // { symbol: "XAUUSD", interval: "15m", timestamp: 1234567890000, open: 123.45, high: 124.00, low: 123.00, close: 123.80, volume: 1000, isOpen: true }
    try {
      const candle: RealtimeCandle = {
        symbol: Object.entries(BIQUOTE_SYMBOL_MAP).find(([, v]) => v === data.symbol)?.[0] ?? data.symbol,
        timeframe: Object.entries(BIQUOTE_INTERVAL_MAP).find(([, v]) => v === data.interval)?.[0] ?? data.interval,
        timestamp: data.timestamp,
        open: data.open,
        high: data.high,
        low: data.low,
        close: data.close,
        volume: data.volume ?? 0,
        isOpen: data.isOpen ?? false,
        tickCount: data.tickCount,
        bid: data.bid,
        ask: data.ask,
      };

      this.lastCandle = candle;
      this.lastMessageTime = Date.now();

      // Broadcast to all subscribers via manager
      this.manager.broadcast(candle.symbol, candle.timeframe, candle);
    } catch (err) {
      console.error(`[biquoteSignalR] ${this.key} quote parse error:`, err);
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error(`[biquoteSignalR] ${this.key} max reconnect attempts reached`);
      this.state = 'error';
      return;
    }

    const delay = Math.min(this.baseReconnectDelay * Math.pow(2, this.reconnectAttempts), 30000);
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect().catch(() => {});
    }, delay);
  }

  disconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.hubConnection) {
      this.hubConnection.stop().catch(() => {});
      this.hubConnection = null;
    }
    this.state = 'disconnected';
    console.log(`[biquoteSignalR] ${this.key} disconnected`);
  }
}

// Singleton instance
let signalRManagerInstance: BiquoteSignalRManager | null = null;

/**
 * Get the singleton SignalR manager instance
 */
export function getBiquoteSignalRManager(): BiquoteSignalRManager {
  if (!signalRManagerInstance) {
    signalRManagerInstance = new BiquoteSignalRManager();
  }
  return signalRManagerInstance;
}

/**
 * Shutdown the SignalR manager (for testing or graceful shutdown)
 */
export function shutdownBiquoteSignalR(): void {
  if (signalRManagerInstance) {
    signalRManagerInstance.shutdown();
    signalRManagerInstance = null;
  }
}