/**
 * biquote.io SignalR tick stream: ONE shared connection for all symbols.
 * Hub: https://biquote.io/hubs/tick, Subscribe(symbols[]), event ReceiveTick.
 * Docs: https://biquote.io/docs/
 */
import { EventEmitter } from 'events';
import * as signalR from '@microsoft/signalr';
import { BIQUOTE_SYMBOL_MAP } from './biquote.js';

const HUB_URL = 'https://biquote.io/hubs/tick';

export interface RealtimeTick {
  symbol: string;
  price: number;
  time: number; // ms since epoch
}

export function parseTick(data: any): RealtimeTick | null {
  const symbol = Object.entries(BIQUOTE_SYMBOL_MAP).find(([, v]) => v === data?.symbol)?.[0];
  const price = Number(data?.mid ?? (Number(data?.bid) + Number(data?.ask)) / 2);
  if (!symbol || !Number.isFinite(price) || price <= 0) return null;
  const time = Date.parse(data.timestamp);
  return { symbol, price, time: Number.isFinite(time) ? time : Date.now() };
}

export class BiquoteTickStream extends EventEmitter {
  private hub: signalR.HubConnection | null = null;
  private stopped = false;

  start(): void {
    if (this.hub) return;
    this.stopped = false;
    const hub = new signalR.HubConnectionBuilder()
      .withUrl(HUB_URL)
      .configureLogging(signalR.LogLevel.Warning)
      .build();
    hub.on('ReceiveTick', (data: unknown) => {
      const tick = parseTick(data);
      if (tick) this.emit('tick', tick);
    });
    // The provider also invokes this callback after Subscribe(). Register it
    // explicitly so SignalR does not report an unhandled client method. Keep
    // the raw acknowledgement available to diagnostics without coupling the
    // tick pipeline to the provider's response shape.
    hub.on('ReceiveSubscriptionState', (state: unknown) => {
      this.emit('subscriptionState', state);
    });
    // Retry forever; subscriptions do not survive a reconnect, so connect() resubscribes.
    hub.onclose((err?: Error) => {
      console.warn('[biquote] stream closed:', err?.message);
      this.retry();
    });
    this.hub = hub;
    void this.connect();
  }

  private async connect(): Promise<void> {
    if (!this.hub || this.stopped) return;
    try {
      await this.hub.start();
      await this.hub.invoke('Subscribe', Object.values(BIQUOTE_SYMBOL_MAP));
      console.log('[biquote] stream connected');
    } catch (err) {
      console.error('[biquote] stream failed:', err instanceof Error ? err.message : err);
      // stop() fires onclose when the hub had started; otherwise retry here
      if (this.hub?.state === signalR.HubConnectionState.Connected) await this.hub.stop();
      else this.retry();
    }
  }

  private retry(): void {
    if (!this.stopped) setTimeout(() => void this.connect(), 3000);
  }

  stop(): void {
    this.stopped = true;
    void this.hub?.stop();
    this.hub = null;
  }
}

let stream: BiquoteTickStream | null = null;
export function getBiquoteTickStream(): BiquoteTickStream {
  stream ??= new BiquoteTickStream();
  return stream;
}
