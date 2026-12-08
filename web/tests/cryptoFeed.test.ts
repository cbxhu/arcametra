import { test, describe } from 'node:test';
import assert from 'node:assert';
import {
  getCandles,
  getLiveFeed,
  CryptoLiveFeed,
  isValidCandle,
  sortAndDedupeCandles,
  type Candle,
  type FeedStatus,
} from '../src/lib/cryptoFeed.ts';

// ---------------------------------------------------------------------------
// Minimal DOM stub (Node test runner has no document/WebSocket by default)
// ---------------------------------------------------------------------------

const hiddenState = { value: false };
(globalThis as any).Event = class Event {
  type: string;
  constructor(type: string) {
    this.type = type;
  }
};
const listeners: Record<string, Array<(e: any) => void>> = {};
(globalThis as any).document = {
  hidden: false,
  addEventListener: (type: string, listener: any) => {
    (listeners[type] ??= []).push(listener);
  },
  removeEventListener: (type: string, listener: any) => {
    const idx = (listeners[type] ?? []).indexOf(listener);
    if (idx >= 0) (listeners[type] ?? []).splice(idx, 1);
  },
  dispatchEvent: (event: any) => {
    const ls = listeners[event.type] ?? [];
    for (const l of ls) l(event);
    return true;
  },
  get hidden() {
    return hiddenState.value;
  },
  set hidden(v: boolean) {
    hiddenState.value = v;
  },
};

function mockFetch(response: unknown, status = 200, delay = 0): void {
  (globalThis.fetch as unknown) = async (url: string, opts?: { signal?: AbortSignal }) => {
    // Honor abort signal so per-source timeout tests work.
    const signal = opts?.signal;
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => response,
    } as Response;
  };
}

// ---------------------------------------------------------------------------
// Mock WebSocket
// ---------------------------------------------------------------------------

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  readyState = MockWebSocket.CONNECTING;
  url: string;
  onopen: any = null;
  onmessage: any = null;
  onclose: any = null;
  onerror: any = null;
  private _closed = false;

  constructor(url: string) {
    this.url = url;
    setTimeout(() => {
      this.readyState = MockWebSocket.OPEN;
      if (this.onopen) this.onopen({ type: 'open' });
    }, 0);
  }

  send(_data: string): void {
    // no-op
  }

  close(): void {
    this._closed = true;
    this.readyState = MockWebSocket.CLOSED;
    if (this.onclose) this.onclose({ type: 'close', code: 1006 });
  }

  feedKline(symbol: string, interval: string, closed: boolean, closePrice: number): void {
    const now = Date.now();
    const msg: any = {
      e: 'kline',
      E: now,
      s: symbol,
      k: {
        t: now - 900000,
        T: now,
        s: symbol,
        i: interval,
        o: String(closePrice - 10),
        h: String(closePrice + 10),
        l: String(closePrice - 10),
        c: String(closePrice),
        v: '100',
        n: 10,
        x: closed,
        q: '1000',
        V: '50',
        Q: '500',
        B: 1,
      },
    };
    if (this.onmessage)
      this.onmessage({ type: 'message', data: JSON.stringify(msg) });
  }

  fail(): void {
    this.readyState = MockWebSocket.CLOSING;
    if (this.onerror) this.onerror({ type: 'error' });
    this.readyState = MockWebSocket.CLOSED;
    if (this.onclose)
      this.onclose({ type: 'close', code: 1006, reason: 'away' });
  }
}

function installMockWS(): void {
  (globalThis.WebSocket as any) = MockWebSocket;
}

function restoreWS(): void {
  delete (globalThis as any).WebSocket;
}

function wait(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('cryptoFeed live feed', () => {
  test('connects to Binance websocket host', async () => {
    installMockWS();
    try {
      let connectedUrl = '';
      const origCtor = MockWebSocket;
      (globalThis.WebSocket as any) = class extends origCtor {
        constructor(url: string) {
          connectedUrl = url;
          super(url);
        }
      };

      const feed = new CryptoLiveFeed();
      feed.subscribe('BTCUSDT', '15m', () => {});
      await wait(50);
      assert.ok(
        connectedUrl.includes('data-stream.binance.vision') ||
          connectedUrl.includes('stream.binance.com'),
        `expected Binance WS host, got: ${connectedUrl}`,
      );
      feed.unsubscribe();
    } finally {
      restoreWS();
    }
  });

  test('emits LIVE status when websocket opens', async () => {
    installMockWS();
    try {
      const feed = new CryptoLiveFeed();
      let lastStatus: FeedStatus | null = null;
      feed.subscribe('BTCUSDT', '15m', (_c, s) => (lastStatus = s));
      await wait(100);
      assert.strictEqual(lastStatus, 'live');
      feed.unsubscribe();
    } finally {
      restoreWS();
    }
  });

  test('reconnects after websocket close', async () => {
    installMockWS();
    try {
      let closeCount = 0;
      const origCtor = MockWebSocket;
      (globalThis.WebSocket as any) = class extends origCtor {
        constructor(url: string) {
          super(url);
          setTimeout(() => {
            closeCount++;
            this.close();
          }, 30);
        }
      };

      const feed = new CryptoLiveFeed();
      const statuses: FeedStatus[] = [];
      feed.subscribe('BTCUSDT', '15m', (_c, s) => statuses.push(s));
      await wait(1500); // close at 30ms, reconnect after 1000ms

      assert.ok(closeCount >= 1, `expected at least 1 close, got ${closeCount}`);
      assert.ok(statuses.includes('live'), `expected live status, got: ${statuses}`);
      feed.unsubscribe();
    } finally {
      restoreWS();
    }
  });

  test('symbol switch unsubscribes old and subscribes new', async () => {
    installMockWS();
    try {
      const urls: string[] = [];
      const origCtor = MockWebSocket;
      (globalThis.WebSocket as any) = class extends origCtor {
        constructor(url: string) {
          urls.push(url);
          super(url);
        }
      };

      const feed = new CryptoLiveFeed();
      feed.subscribe('BTCUSDT', '15m', () => {});
      await wait(100);
      const btcUrls = [...urls];

      feed.subscribe('ETHUSDT', '1h', () => {});
      await wait(100);

      const ethUrls = urls.filter((u) => u.includes('ethusdt@kline_1h'));
      assert.ok(ethUrls.length > 0, `expected ETHUSDT stream URL, got: ${urls}`);
      const btcUrlsAfter = urls.slice(btcUrls.length).filter((u) => u.includes('btcusdt'));
      assert.strictEqual(
        btcUrlsAfter.length,
        0,
        `unexpected BTC URLs after switch: ${btcUrlsAfter}`,
      );
      feed.unsubscribe();
    } finally {
      restoreWS();
    }
  });

  test('falls back to delayed status when no WebSocket available', async () => {
    const originalWS = (globalThis as any).WebSocket;
    delete (globalThis as any).WebSocket;

    try {
      mockFetch(
        [
          [Date.now() - 900000, '100000', '100100', '99900', '100050', '100', 10, 0, 0, '0', '0', '0'],
        ],
        200,
        10,
      );

      const feed = new CryptoLiveFeed();
      const statuses: FeedStatus[] = [];
      feed.subscribe('BTCUSDT', '15m', (_c, s) => statuses.push(s));
      await wait(200);

      assert.ok(
        statuses.includes('delayed'),
        `expected delayed status, got: ${statuses}`,
      );
      feed.unsubscribe();
    } finally {
      (globalThis as any).WebSocket = originalWS;
    }
  });

  test('pauses when tab hidden, reconnects when visible', async () => {
    installMockWS();
    try {
      const feed = new CryptoLiveFeed();
      const statuses: FeedStatus[] = [];
      feed.subscribe('BTCUSDT', '15m', (_c, s) => statuses.push(s));
      await wait(100);
      assert.ok(statuses.includes('live'));

      hiddenState.value = true;
      (document as any).dispatchEvent(new Event('visibilitychange'));
      await wait(100);
      assert.strictEqual(feed.getStatus(), 'delayed');

      hiddenState.value = false;
      (document as any).dispatchEvent(new Event('visibilitychange'));
      await wait(200);
      assert.strictEqual(feed.getStatus(), 'live');
      feed.unsubscribe();
    } finally {
      restoreWS();
    }
  });

});

// ---------------------------------------------------------------------------
// getCandles still works (REST)
// ---------------------------------------------------------------------------

describe('cryptoFeed getCandles', () => {
  test('returns candles from first working source', async () => {
    mockFetch(
      [
        [Date.now() - 900000, '100000', '100100', '99900', '100050', '100', 10, 0, 0, '0', '0', '0'],
      ],
      200,
    );
    const result = await getCandles('BTCUSDT', '15m', 10);
    assert.ok(result.candles.length > 0);
    assert.strictEqual(result.source, 'binance-data-api');
  });
});

// ---------------------------------------------------------------------------
// getCandles timeouts and validation
// ---------------------------------------------------------------------------

describe('cryptoFeed timeouts and validation', () => {
  const validKline = [
    [Date.now() - 900000, '100000', '100100', '99900', '100050', '100', 10, 0, 0, '0', '0', '0'],
  ];

  test('per-source timeout: slow first source falls back to second', async () => {
    let callCount = 0;
    (globalThis.fetch as unknown) = async (url: string, opts?: { signal?: AbortSignal }) => {
      callCount++;
      const u = String(url);
      const signal = opts?.signal;
      // Honor abort: if already aborted, throw immediately.
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      // First source (binance-data-api) hangs beyond the 4s timeout.
      if (u.includes('data-api.binance.vision')) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, 8000);
          const onAbort = () => {
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          };
          if (signal) {
            if (signal.aborted) { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); }
            else signal.addEventListener('abort', onAbort, { once: true });
          }
        });
        return { ok: true, status: 200, json: async () => validKline } as Response;
      }
      // Second source (binance main) responds quickly.
      return { ok: true, status: 200, json: async () => validKline } as Response;
    };

    const start = Date.now();
    const result = await getCandles('BTCUSDT', '15m', 10);
    const elapsed = Date.now() - start;

    assert.ok(result.candles.length > 0, 'should get candles from fallback source');
    assert.ok(elapsed < 8000, `should not wait for the slow source, took ${elapsed}ms`);
    assert.strictEqual(result.source, 'binance', 'should fall back to binance main');
  });

  test('all sources failing throws a clear error', async () => {
    (globalThis.fetch as unknown) = async () => {
      await new Promise((r) => setTimeout(r, 100));
      return { ok: false, status: 500, json: async () => ({}) } as Response;
    };

    await assert.rejects(
      getCandles('BTCUSDT', '15m', 10),
      /No crypto market-data source available|Server candles HTTP/,
    );
  });

  test('isValidCandle rejects zero-price candles', () => {
    assert.strictEqual(
      isValidCandle({ ts: 1, open: 0, high: 100, low: 90, close: 95, volume: 10 }),
      false,
      'open = 0 should be invalid',
    );
    assert.strictEqual(
      isValidCandle({ ts: 1, open: 100, high: 0, low: 90, close: 95, volume: 10 }),
      false,
      'high = 0 should be invalid',
    );
    assert.strictEqual(
      isValidCandle({ ts: 1, open: 100, high: 100, low: 0, close: 95, volume: 10 }),
      false,
      'low = 0 should be invalid',
    );
    assert.strictEqual(
      isValidCandle({ ts: 1, open: 100, high: 100, low: 90, close: 0, volume: 10 }),
      false,
      'close = 0 should be invalid',
    );
  });

  test('isValidCandle rejects high < low and zero-range', () => {
    assert.strictEqual(
      isValidCandle({ ts: 1, open: 100, high: 90, low: 95, close: 92, volume: 10 }),
      false,
      'high < low should be invalid',
    );
    assert.strictEqual(
      isValidCandle({ ts: 1, open: 100, high: 100, low: 100, close: 100, volume: 10 }),
      false,
      'zero-range should be invalid',
    );
  });

  test('isValidCandle accepts valid candles', () => {
    assert.strictEqual(
      isValidCandle({ ts: 1, open: 100, high: 110, low: 90, close: 105, volume: 10 }),
      true,
      'valid candle should pass',
    );
  });

  test('sortAndDedupeCandles drops invalid and sorts by ts', () => {
    const now = Date.now();
    const result = sortAndDedupeCandles([
      { ts: now, open: 100, high: 110, low: 90, close: 105, volume: 10 },
      { ts: now - 1000, open: 0, high: 110, low: 90, close: 105, volume: 10 }, // invalid: open=0
      { ts: now - 2000, open: 100, high: 110, low: 90, close: 105, volume: 10 },
      { ts: now, open: 101, high: 111, low: 91, close: 106, volume: 10 }, // dup ts, keep last
    ]);
    assert.strictEqual(result.length, 2);
    assert.strictEqual(result[0].ts, now - 2000);
    assert.strictEqual(result[1].ts, now);
    assert.strictEqual(result[1].open, 101);
  });
});
