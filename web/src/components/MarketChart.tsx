import { applyTick, TF_SECONDS, type Bar } from '../lib/liveBar';
import { useEffect, useRef, useState, useCallback } from 'react';
import {
  createChart,
  IChartApi,
  ISeriesApi,
  CandlestickSeries,
  ChartOptions,
  UTCTimestamp,
  CreatePriceLineOptions,
} from 'lightweight-charts';
import type { EngineMarker, EngineLevel, EngineZone, LiquidityPool } from '../types/engine.js';
import { MARKETS, DEFAULT_MARKET, type MarketConfig } from '../config/markets.js';
import { fetchCandles, type CandlesResponse } from '../lib/api.js';
import { useAuthContext } from '../App';
import { webEnv } from '../config/env';

interface CandleData {
  time: UTCTimestamp;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

interface MarketChartProps {
  symbol?: string;
  timeframe?: string;
  height?: number;
  onTimeframeChange?: (tf: string) => void;
  markers?: EngineMarker[];
  levels?: EngineLevel[];
  zones?: EngineZone[];
  liquidityPools?: LiquidityPool[];
  tradeSetup?: {
    direction: 'buy' | 'sell';
    entry: number;
    stop: number;
    targets: number[];
  } | null;
  className?: string;
  showSymbolSelect?: boolean;
}

const TIMEFRAMES = ['1m', '15m', '1h', '4h', '1d'] as const;
type Timeframe = (typeof TIMEFRAMES)[number];

const TIMEFRAME_LABELS: Record<Timeframe, string> = {
  '1m': '1m',
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
};

const CANDLE_LIMIT = 500;

export function MarketChart({
  symbol: initialSymbol = DEFAULT_MARKET,
  timeframe: initialTimeframe = '15m',
  height = 500,
  onTimeframeChange,
  markers = [],
  levels = [],
  zones = [],
  liquidityPools = [],
  tradeSetup = null,
  className = '',
  showSymbolSelect = true,
}: MarketChartProps) {
  const { session } = useAuthContext();
  const accessToken = session?.access_token ?? '';

  const chartRef = useRef<HTMLDivElement>(null);
  const chartInstanceRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);

  const [currentSymbol, setCurrentSymbol] = useState<string>(initialSymbol);
  const [currentTimeframe, setCurrentTimeframe] = useState<Timeframe>(initialTimeframe as Timeframe);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<Date | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'disconnected' | 'error'>('disconnected');

  const wsRef = useRef<WebSocket | null>(null);
  const keyRef = useRef('');
  const reloadRef = useRef<(silent?: boolean) => void>(() => {});
  const lastTickRef = useRef(0);
  const [isLive, setIsLive] = useState(false);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const subscribedKeyRef = useRef<string | null>(null);
  const hasDataRef = useRef(false);
  const lastBarRef = useRef<(Bar & { prevClose: number | null; key: string }) | null>(null);
  const [livePrice, setLivePrice] = useState<{ price: number; prevClose: number | null; dir: 'up' | 'down' | null } | null>(null);
  const linesRef = useRef<any[]>([]);
  const [dataVersion, setDataVersion] = useState(0);

  useEffect(() => { setCurrentSymbol(initialSymbol); }, [initialSymbol]);

  // Fetch initial candles
  const fetchInitialCandles = useCallback(async (silent = false) => {
    if (!accessToken) return;
    const key = `${currentSymbol}:${currentTimeframe}`;
    if (!silent) {
      setLoading(true);
      setError(null);
      hasDataRef.current = false;
      lastBarRef.current = null;
      setLivePrice(null);
      setIsLive(false);
      try { candleSeriesRef.current?.setData([]); } catch { /* ignore */ }
    }
    try {
      const response = await fetchCandles(accessToken, currentSymbol, currentTimeframe, { forceFresh: silent });
      if (keyRef.current !== key) return; // symbol changed while loading
      if (response.candles && response.candles.length > 0) {
        const byTime = new Map<number, CandleData>();
        for (const c of response.candles as any[]) {
          const t = Math.floor(new Date(c.ts).getTime() / 1000);
          const o = Number(c.open), h = Number(c.high), l = Number(c.low), cl = Number(c.close);
          if (![t, o, h, l, cl].every(Number.isFinite)) continue;
          byTime.set(t, { time: t as UTCTimestamp, open: o, high: h, low: l, close: cl, volume: Number(c.volume) || 0 });
        }
        const candleData = [...byTime.values()].sort((a, b) => (a.time as number) - (b.time as number));
        if (candleData.length > 0) {
          try {
            // Keep the forming bar built from ticks; history holds closed bars only
            const forming = silent && lastBarRef.current?.key === key ? lastBarRef.current : null;
            if (forming && forming.time > (candleData[candleData.length - 1].time as number)) {
              candleData.push({ ...candleData[candleData.length - 1], time: forming.time as UTCTimestamp, open: forming.open, high: forming.high, low: forming.low, close: forming.close });
            }
            candleSeriesRef.current?.setData(candleData);
            hasDataRef.current = true;
            const n = candleData.length;
            const last = candleData[n - 1];
            const prev = n > 1 ? candleData[n - 2].close : null;
            lastBarRef.current = { time: last.time as number, open: last.open, high: last.high, low: last.low, close: last.close, prevClose: prev, key };
            setLivePrice({ price: last.close, prevClose: prev, dir: null });
            setDataVersion((v) => v + 1);
            if (!silent) chartInstanceRef.current?.timeScale().fitContent();
          } catch (e) {
            console.warn('[MarketChart] setData failed:', e);
          }
          setLastUpdate(new Date());
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load candles');
    } finally {
      setLoading(false);
    }
  }, [accessToken, currentSymbol, currentTimeframe]);

  // Initialize chart
  useEffect(() => {
    if (!chartRef.current) return;

    const chartOptions = {
      layout: {
        background: { type: 'solid', color: '#0f172a' },
        textColor: '#e2e8f0',
        fontSize: 11,
        fontFamily: 'system-ui, -apple-system, sans-serif',
      },
      grid: {
        vertLines: { color: '#1e293b', style: 0, visible: true },
        horzLines: { color: '#1e293b', style: 0, visible: true },
      },
      crosshair: {
        mode: 1, // CrosshairMode.Magnet
        vertLine: { color: '#64748b', style: 2, width: 1, visible: true, labelVisible: true, labelBackgroundColor: '#1e293b' },
        horzLine: { color: '#64748b', style: 2, width: 1, visible: true, labelVisible: true, labelBackgroundColor: '#1e293b' },
      },
      rightPriceScale: {
        borderColor: '#334155',
        scaleMargins: { top: 0.1, bottom: 0.1 },
        autoScale: true,
        mode: 0, // PriceScaleMode.Normal
        borderVisible: true,
        alignLabels: true,
        entireTextOnly: false,
        visible: true,
      },
      timeScale: {
        borderColor: '#334155',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 10,
        barSpacing: 6,
        minBarSpacing: 4,
        fixLeftEdge: false,
        fixRightEdge: false,
        borderVisible: true,
        visible: true,
        rightBarStaysOnScroll: false,
        lockVisibleTimeRangeOnResize: false,
        maxBarSpacing: 20,
        shiftVisibleRangeOnNewBar: true,
        allowShiftVisibleRangeOnWhitespaceReplacement: true,
        ticksVisible: true,
        uniformDistribution: false,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        mouseWheel: true,
        pinch: true,
        axisPressedMouseMove: { time: true, price: true },
        axisDoubleClickReset: true,
      },
      localization: {
        locale: 'en-US',
        dateFormat: 'dd MMM yyyy',
        timeFormatter: (time: UTCTimestamp) => {
          const date = new Date((time as number) * 1000);
          return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
        },
      },
    } as ChartOptions;

    const chart = createChart(chartRef.current, chartOptions);
    chart.applyOptions({ height });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#22c55e',
      downColor: '#ef4444',
      borderUpColor: '#22c55e',
      borderDownColor: '#ef4444',
      wickUpColor: '#22c55e',
      wickDownColor: '#ef4444',
      priceLineVisible: true,
      lastValueVisible: true,
      priceFormat: { type: 'price', precision: 5, minMove: 0.00001 },
    });

    chartInstanceRef.current = chart;
    candleSeriesRef.current = candleSeries;

    // Load initial data
    fetchInitialCandles();

    // Connect WebSocket for real-time updates
    connectWebSocket();

    // Cleanup
    return () => {
      hasDataRef.current = false;
      chart.remove();
      chartInstanceRef.current = null;
      candleSeriesRef.current = null;
      disconnectWebSocket();
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
    };
  }, []); // Only run once on mount

  // WebSocket connection for real-time updates
  const connectWebSocket = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const wsUrl = `${webEnv.apiUrl.replace(/^http/, 'ws')}/api/realtime?token=${encodeURIComponent(accessToken)}`;

    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnectionStatus('connected');
        // Subscribe to current symbol/timeframe
        const [symbol, timeframe] = keyRef.current.split(':');
        subscribedKeyRef.current = keyRef.current;
        ws.send(JSON.stringify({ type: 'subscribe', symbol, timeframe }));
        reloadRef.current(true); // backfill anything missed while disconnected
      };

      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          handleWebSocketMessage(message);
        } catch (err) {
          console.error('[MarketChart] WebSocket message parse error:', err);
        }
      };

      ws.onclose = () => {
        setConnectionStatus('disconnected');
        // Attempt reconnection after 5 seconds
        reconnectTimeoutRef.current = setTimeout(() => {
          connectWebSocket();
        }, 5000);
      };

      ws.onerror = () => {
        setConnectionStatus('error');
      };
    } catch (err) {
      console.error('[MarketChart] WebSocket connection error:', err);
      setConnectionStatus('error');
    }
  }, [currentSymbol, currentTimeframe]);

  const disconnectWebSocket = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      wsRef.current.onmessage = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
  }, []);

  const handleWebSocketMessage = useCallback((message: any) => {
    switch (message.type) {
      case 'tick': {
        const lb = lastBarRef.current;
        const [symbol, timeframe] = keyRef.current.split(':');
        if (message.symbol !== symbol || !lb || lb.key !== keyRef.current || !hasDataRef.current) break;
        const bar = applyTick(lb, Number(message.price), Math.floor(Number(message.time) / 1000), TF_SECONDS[timeframe]);
        if (!bar) break;
        try {
          candleSeriesRef.current?.update({ ...bar, time: bar.time as UTCTimestamp });
        } catch (e) {
          console.warn('[MarketChart] update skipped:', e);
          break;
        }
        const rolled = bar.time > lb.time;
        const prevClose = rolled ? lb.close : lb.prevClose;
        lastBarRef.current = { ...bar, prevClose, key: lb.key };
        setLivePrice({ price: bar.close, prevClose, dir: bar.close > lb.close ? 'up' : bar.close < lb.close ? 'down' : null });
        lastTickRef.current = Date.now();
        setIsLive(true);
        setLastUpdate(new Date());
        // New bar: reload history so the closed bar matches biquote exactly
        if (rolled) reloadRef.current(true);
        break;
      }
      case 'subscribed':
        console.log('[MarketChart] Subscribed to', message.symbol, message.timeframe);
        break;
      case 'status':
        if (message.connected) {
          setConnectionStatus('connected');
        }
        break;
      case 'error':
        console.error('[MarketChart] Server error:', message.message);
        break;
    }
  }, []);

  // Resubscribe when symbol/timeframe changes
  useEffect(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN && subscribedKeyRef.current) {
      // Unsubscribe from old
      const [oldSymbol, oldTimeframe] = subscribedKeyRef.current.split(':');
      wsRef.current.send(JSON.stringify({ type: 'unsubscribe', symbol: oldSymbol, timeframe: oldTimeframe }));
    }
    // Subscribe to new
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      const subKey = `${currentSymbol}:${currentTimeframe}`;
      subscribedKeyRef.current = subKey;
      wsRef.current.send(JSON.stringify({ type: 'subscribe', symbol: currentSymbol, timeframe: currentTimeframe }));
    }
    // Fetch initial candles for new symbol/timeframe
    fetchInitialCandles();
  }, [currentSymbol, currentTimeframe, fetchInitialCandles]);

  keyRef.current = `${currentSymbol}:${currentTimeframe}`;
  reloadRef.current = fetchInitialCandles;

  // "Live" only while ticks are arriving; refill gaps when the tab comes back
  useEffect(() => {
    const timer = setInterval(() => {
      if (Date.now() - lastTickRef.current > 30_000) setIsLive(false);
    }, 5000);
    const onVisible = () => { if (document.visibilityState === 'visible') reloadRef.current(true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // Render overlays (markers, levels, zones, liquidity pools, trade setup)
  useEffect(() => {
    if (!candleSeriesRef.current || !hasDataRef.current) return;
    const series = candleSeriesRef.current;
    for (const l of linesRef.current) {
      try { series.removePriceLine(l); } catch { /* ignore */ }
    }
    linesRef.current = [];

    // Draw trade setup (entry, stop, targets)
    if (tradeSetup) {
      drawTradeSetup(series, tradeSetup);
    }

    // Draw levels
    drawLevels(series, levels);

    // Draw zones (FVG, OB)
    drawZones(series, zones);

    // Draw liquidity pools
    drawLiquidityPools(series, liquidityPools);

    // Draw markers
    drawMarkers(series, markers);
  }, [tradeSetup, levels, zones, liquidityPools, markers, dataVersion]);

  const drawTradeSetup = (series: ISeriesApi<'Candlestick'>, setup: { direction: 'buy' | 'sell'; entry: number; stop: number; targets: number[] } | null) => {
    if (!setup || setup.entry == null || setup.stop == null || !Number.isFinite(setup.entry) || !Number.isFinite(setup.stop)) return;

    const isLong = setup.direction === 'buy';
    const entryColor = isLong ? '#22c55e' : '#ef4444';
    const stopColor = '#ef4444';
    const targetColor = '#3b82f6';

    const safeCreatePriceLine = (options: CreatePriceLineOptions) => {
      try {
        if (options.price == null || !Number.isFinite(options.price)) return;
        linesRef.current.push(series.createPriceLine(options));
      } catch (err) {
        console.warn('[MarketChart] Failed to create price line:', err);
      }
    };

    safeCreatePriceLine({
      price: setup.entry,
      color: entryColor,
      lineWidth: 2,
      lineStyle: 0,
      axisLabelVisible: true,
      title: `${isLong ? 'Long' : 'Short'} Entry`,
    });

    safeCreatePriceLine({
      price: setup.stop,
      color: stopColor,
      lineWidth: 1,
      lineStyle: 2,
      axisLabelVisible: true,
      title: 'Stop Loss',
    });

    (setup.targets ?? []).forEach((target, i) => {
      if (target == null || !Number.isFinite(target)) return;
      safeCreatePriceLine({
        price: target,
        color: targetColor,
        lineWidth: 1,
        lineStyle: i === 0 ? 0 : 2,
        axisLabelVisible: true,
        title: `TP${i + 1}`,
      });
    });
  };

  const drawLevels = (series: ISeriesApi<'Candlestick'>, levels: EngineLevel[]) => {
    if (levels.length === 0) return;

    const safeCreatePriceLine = (options: CreatePriceLineOptions) => {
      try {
        if (options.price == null || !Number.isFinite(options.price)) return;
        linesRef.current.push(series.createPriceLine(options));
      } catch (err) {
        console.warn('[MarketChart] Failed to create price line (levels):', err);
      }
    };

    levels.forEach((level) => {
      if (level.price == null || !Number.isFinite(level.price)) return;
      const isResistance = level.type.includes('high') || level.type.includes('resistance');
      const color = isResistance ? '#f87171' : '#4ade80';
      const lineStyle = level.type.includes('equal') ? 2 : 0;

      safeCreatePriceLine({
        price: level.price,
        color: color,
        lineWidth: 1,
        lineStyle,
        axisLabelVisible: true,
        title: level.type.replace('_', ' ').toUpperCase(),
      });
    });
  };

  const drawZones = (series: ISeriesApi<'Candlestick'>, zones: EngineZone[]) => {
    if (zones.length === 0) return;

    const safeCreatePriceLine = (options: CreatePriceLineOptions) => {
      try {
        if (options.price == null || !Number.isFinite(options.price)) return;
        linesRef.current.push(series.createPriceLine(options));
      } catch (err) {
        console.warn('[MarketChart] Failed to create price line (zones):', err);
      }
    };

    zones.forEach((zone) => {
      if (zone.top == null || zone.bottom == null || !Number.isFinite(zone.top) || !Number.isFinite(zone.bottom)) return;
      const isOB = zone.type === 'ob';
      const color = isOB ? '#f59e0b' : '#8b5cf6';

      safeCreatePriceLine({
        price: zone.top,
        color: color,
        lineWidth: 1,
        lineStyle: 0,
        axisLabelVisible: false,
      });
      safeCreatePriceLine({
        price: zone.bottom,
        color: color,
        lineWidth: 1,
        lineStyle: 0,
        axisLabelVisible: true,
        title: `${zone.type.toUpperCase()} ${zone.top.toFixed(2)}–${zone.bottom.toFixed(2)}`,
      });
    });
  };

  const drawLiquidityPools = (series: ISeriesApi<'Candlestick'>, pools: LiquidityPool[]) => {
    if (pools.length === 0) return;

    const safeCreatePriceLine = (options: CreatePriceLineOptions) => {
      try {
        if (options.price == null || !Number.isFinite(options.price)) return;
        linesRef.current.push(series.createPriceLine(options));
      } catch (err) {
        console.warn('[MarketChart] Failed to create price line (pools):', err);
      }
    };

    pools.forEach((pool) => {
      if (pool.price == null || !Number.isFinite(pool.price)) return;
      const statusColor = pool.status === 'untouched' ? '#22c55e' :
                          pool.status === 'swept' ? '#f59e0b' : '#6b7280';

      safeCreatePriceLine({
        price: pool.price,
        color: statusColor,
        lineWidth: 2,
        lineStyle: 0,
        axisLabelVisible: true,
        title: `${pool.source.replace('_', ' ').toUpperCase()} (${pool.status})`,
      });
    });
  };

  const drawMarkers = (series: ISeriesApi<'Candlestick'>, markers: EngineMarker[]) => {
    if (markers.length === 0) return;

    const safeCreatePriceLine = (options: CreatePriceLineOptions) => {
      try {
        if (options.price == null || !Number.isFinite(options.price)) return;
        linesRef.current.push(series.createPriceLine(options));
      } catch (err) {
        console.warn('[MarketChart] Failed to create price line (markers):', err);
      }
    };

    markers.forEach((marker) => {
      if (marker.price == null || !Number.isFinite(marker.price)) return;
      const color = marker.direction === 'up' ? '#22c55e' : '#ef4444';
      safeCreatePriceLine({
        price: marker.price,
        color,
        lineWidth: 1,
        lineStyle: 3,
        axisLabelVisible: true,
        title: marker.label,
      });
    });
  };

  // Handle symbol change
  const handleSymbolChange = (newSymbol: string) => {
    setCurrentSymbol(newSymbol);
  };

  // Handle timeframe change
  const handleTimeframeChange = (newTimeframe: Timeframe) => {
    setCurrentTimeframe(newTimeframe);
    onTimeframeChange?.(newTimeframe);
  };

  const selectedMarket = MARKETS.find((m) => m.id === currentSymbol);

  return (
    <div className={`relative flex flex-col ${className}`}>
      {/* Header with symbol selector and timeframe */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          {showSymbolSelect && (
          <select
            value={currentSymbol}
            onChange={(e) => handleSymbolChange(e.target.value)}
            className="bg-slate-800 border border-slate-700 text-slate-100 text-sm px-3 py-1.5 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent transition-all"
          >
            {MARKETS.map((market) => (
              <option key={market.id} value={market.id}>
                {market.label} ({market.id})
              </option>
            ))}
          </select>
          )}
          {livePrice && (
            <span
              className={`text-sm font-semibold tabular-nums px-2 py-1 rounded bg-slate-800 ${
                livePrice.dir === 'up' ? 'text-green-400' : livePrice.dir === 'down' ? 'text-red-400' : 'text-slate-100'
              }`}
              title="Live price"
            >
              {livePrice.price.toFixed(currentSymbol === 'USDJPY' ? 3 : ['EURUSD', 'GBPUSD'].includes(currentSymbol) ? 5 : 2)}
              {livePrice.prevClose != null && livePrice.prevClose !== 0 && (
                <span className="ml-1 text-xs font-normal text-slate-400">
                  {(((livePrice.price - livePrice.prevClose) / livePrice.prevClose) * 100).toFixed(2)}%
                </span>
              )}
            </span>
          )}
          <span className="text-xs text-slate-500 px-2 py-1 bg-slate-800 rounded">
            {connectionStatus === 'connected' && isLive ? (
              <span className="flex items-center gap-1 text-green-400">
                <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                Live
              </span>
            ) : connectionStatus === 'connecting' ? (
              <span className="flex items-center gap-1 text-amber-400">
                <svg className="w-3 h-3 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                Connecting...
              </span>
            ) : (
              <span className="flex items-center gap-1 text-red-400">
                <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                Disconnected
              </span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              onClick={() => handleTimeframeChange(tf)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${
                currentTimeframe === tf
                  ? 'bg-accent text-slate-900 shadow-lg shadow-accent/30'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
              }`}
            >
              {TIMEFRAME_LABELS[tf]}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="mb-2 text-xs text-red-400">{currentSymbol} {currentTimeframe}: {error}</div>
      )}

      {/* Chart Container */}
      <div className="relative">
        <div
          ref={chartRef}
          style={{ width: '100%', height: `${height}px` }}
          className="rounded-xl bg-slate-900 border border-slate-800"
        />
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-900/80 z-10 rounded-xl">
            <div className="flex flex-col items-center gap-2 text-slate-400">
              <svg className="w-8 h-8 animate-spin text-accent" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              <span>Loading {selectedMarket?.label ?? currentSymbol} {currentTimeframe} chart...</span>
            </div>
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-900/80 z-10 rounded-xl">
            <div className="text-center text-red-400 p-4">
              <p className="font-medium">Failed to load chart</p>
              <p className="text-sm text-slate-400 mt-1">{error}</p>
              <button
                onClick={() => fetchInitialCandles()}
                className="mt-3 px-4 py-2 bg-accent text-slate-900 rounded-lg text-sm font-medium hover:bg-accent/80 transition-colors"
              >
                Retry
              </button>
            </div>
          </div>
        )}
        {lastUpdate && (
          <div className="absolute bottom-2 right-2 text-xs text-slate-500 bg-slate-900/80 px-2 py-1 rounded">
            Updated: {lastUpdate.toLocaleTimeString()}
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-4 mt-3 text-xs text-slate-500">
        <span className="flex items-center gap-1">
          <span className="w-3 h-0.5 bg-green-500" /> Entry
        </span>
        <span className="flex items-center gap-1">
          <span className="w-3 h-0.5 bg-red-500" /> Stop
        </span>
        <span className="flex items-center gap-1">
          <span className="w-3 h-0.5 bg-blue-500" /> Targets
        </span>
        <span className="flex items-center gap-1">
          <span className="w-3 h-0.5 bg-amber-500 border-b border-dashed" /> Zones (OB/FVG)
        </span>
        <span className="flex items-center gap-1">
          <span className="w-3 h-0.5 bg-red-400" /> Resistance
        </span>
        <span className="flex items-center gap-1">
          <span className="w-3 h-0.5 bg-green-400" /> Support
        </span>
      </div>
    </div>
  );
}

export default MarketChart;