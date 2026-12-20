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
import { fetchCandles, type CandlesResponse, type EntryModelCandidate } from '../lib/api.js';
import { useAuthContext } from '../App';
import { webEnv } from '../config/env';
import { Chip } from '../components/ui';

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
  potentialSetups?: EntryModelCandidate[];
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

/**
 * Normalize a symbol that may have an exchange prefix (e.g., "OANDA:XAUUSD" -> "XAUUSD")
 */
function normalizeSymbol(s: string): string {
  const parts = s.split(':');
  return parts[parts.length - 1].toUpperCase();
}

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
  potentialSetups = [],
  className = '',
  showSymbolSelect = true,
}: MarketChartProps) {
  const { session } = useAuthContext();
  const accessToken = session?.access_token ?? '';

  const chartRef = useRef<HTMLDivElement>(null);
  const chartInstanceRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);

  const [currentSymbol, setCurrentSymbol] = useState<string>(() => normalizeSymbol(initialSymbol));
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

  useEffect(() => { setCurrentSymbol(normalizeSymbol(initialSymbol)); }, [initialSymbol]);
  useEffect(() => { setCurrentTimeframe(initialTimeframe as Timeframe); }, [initialTimeframe]);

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
      // Hide price scale while loading to prevent stale range
      try { chartInstanceRef.current?.priceScale('right').applyOptions({ visible: false }); } catch { /* ignore */ }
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
            if (!silent) {
              // Re-enable autoScale and fit content on market/timeframe switch
              try {
                chartInstanceRef.current?.priceScale('right').applyOptions({ autoScale: true, visible: true });
                chartInstanceRef.current?.timeScale().fitContent();
              } catch { /* ignore */ }
            }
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
        background: { type: 'solid', color: '#06070B' },
        textColor: '#94A3B8',
        fontSize: 11,
        fontFamily: '"Spline Sans Mono", monospace',
      },
      grid: {
        vertLines: { color: '#232B42', style: 0, visible: true },
        horzLines: { color: '#232B42', style: 0, visible: true },
      },
      crosshair: {
        mode: 1,
        vertLine: { color: '#3E4850', style: 2, width: 1, visible: true, labelVisible: true, labelBackgroundColor: '#111624' },
        horzLine: { color: '#3E4850', style: 2, width: 1, visible: true, labelVisible: true, labelBackgroundColor: '#111624' },
      },
      rightPriceScale: {
        borderColor: '#232B42',
        scaleMargins: { top: 0.1, bottom: 0.1 },
        autoScale: true,
        mode: 0,
        borderVisible: true,
        alignLabels: true,
        entireTextOnly: false,
        visible: true,
      },
      timeScale: {
        borderColor: '#232B42',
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
      upColor: '#00FF9D',
      downColor: '#FF6B81',
      borderUpColor: '#00FF9D',
      borderDownColor: '#FF6B81',
      wickUpColor: '#00FF9D',
      wickDownColor: '#FF6B81',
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
  }, [accessToken]);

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
        // New bar: reload history so the closed bar matches the data source exactly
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
    // Reset chart scale immediately on symbol/timeframe change so stale range never survives
    try {
      chartInstanceRef.current?.priceScale('right').applyOptions({ autoScale: true, visible: false });
      chartInstanceRef.current?.timeScale().fitContent();
    } catch { /* ignore */ }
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
    drawProjectedEntries(series, potentialSetups);

    // Draw levels
    drawLevels(series, levels);

    // Draw zones (FVG, OB)
    drawZones(series, zones);

    // Draw liquidity pools
    drawLiquidityPools(series, liquidityPools);

    // Draw markers
    drawMarkers(series, markers);
  }, [tradeSetup, potentialSetups, levels, zones, liquidityPools, markers, dataVersion]);

  const drawTradeSetup = (series: ISeriesApi<'Candlestick'>, setup: { direction: 'buy' | 'sell'; entry: number; stop: number; targets: number[] } | null) => {
    if (!setup || setup.entry == null || setup.stop == null || !Number.isFinite(setup.entry) || !Number.isFinite(setup.stop)) return;

    const isLong = setup.direction === 'buy';
    const entryColor = isLong ? '#00FF9D' : '#FF6B81';
    const stopColor = '#FF6B81';
    const targetColor = '#00F0FF';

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

  const drawProjectedEntries = (series: ISeriesApi<'Candlestick'>, candidates: EntryModelCandidate[]) => {
    // Only developing, selected-timeframe candidates are projections. Confirmed
    // setups continue to use the solid trade-setup overlay.
    candidates
      .filter((candidate) => candidate.status === 'developing' && candidate.entryZone !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .forEach((candidate, index) => {
        const zone = candidate.entryZone;
        if (!zone || ![zone.top, zone.bottom].every(Number.isFinite) || zone.top < zone.bottom) return;
        const color = candidate.direction === 'long' ? '#38bdf8' : '#fb923c';
        const add = (price: number, title: string) => {
          if (!Number.isFinite(price)) return;
          try {
            linesRef.current.push(series.createPriceLine({
              price,
              color,
              lineWidth: 1,
              lineStyle: 2,
              axisLabelVisible: true,
              title: `Potential ${index + 1} ${title}`,
            }));
          } catch (err) {
            console.warn('[MarketChart] Failed to create projected level:', err);
          }
        };
        add(zone.top, 'zone high');
        add(zone.bottom, 'zone low');
        add((zone.top + zone.bottom) / 2, 'entry area');
        if (candidate.invalidation !== null) add(candidate.invalidation, 'invalidation');
        if (candidate.target !== null) add(candidate.target, 'liquidity target');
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
      const color = isResistance ? '#FF6B81' : '#00FF9D';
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
      const color = isOB ? '#FFB800' : '#C084FC';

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
      const statusColor = pool.status === 'untouched' ? '#00FF9D' :
                          pool.status === 'swept' ? '#FFB800' : '#94A3B8';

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
      const color = marker.direction === 'up' ? '#00FF9D' : '#FF6B81';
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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md mb-gutter-md">
        <div className="flex items-center gap-gutter-sm">
          {showSymbolSelect && (
            <select
              value={currentSymbol}
              onChange={(e) => handleSymbolChange(e.target.value)}
              className="bg-dark-surface-container-lowest border border-dark-outline-variant text-dark-on-surface text-label-sm px-3 py-1.5 rounded-DEFAULT focus:outline-none focus:border-dark-primary transition-colors duration-state-change ease-state-change"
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
              className={`text-mono-md tabular-nums px-2 py-1 rounded bg-dark-surface-container-lowest ${
                livePrice.dir === 'up' ? 'text-dark-secondary' : livePrice.dir === 'down' ? 'text-dark-error' : 'text-dark-on-surface'
              }`}
              title="Live price"
            >
              {livePrice.price.toFixed(currentSymbol === 'USDJPY' ? 3 : ['EURUSD', 'GBPUSD'].includes(currentSymbol) ? 5 : 2)}
              {livePrice.prevClose != null && livePrice.prevClose !== 0 && (
                <span className="ml-gutter-xs text-label-sm font-normal text-dark-on-surface-variant">
                  {(((livePrice.price - livePrice.prevClose) / livePrice.prevClose) * 100).toFixed(2)}%
                </span>
              )}
            </span>
          )}
          <span className="px-2 py-1 rounded-sm bg-dark-surface-container-high font-label text-label-sm">
            {connectionStatus === 'connected' && isLive ? (
              <span className="flex items-center gap-gutter-xs text-dark-secondary">
                <span className="live-dot inline-block w-2 h-2 rounded-full bg-dark-secondary" aria-hidden="true" />
                Live
              </span>
            ) : connectionStatus === 'connecting' ? (
              <span className="flex items-center gap-gutter-xs text-dark-tertiary">
                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                Connecting...
              </span>
            ) : (
              <span className="flex items-center gap-gutter-xs text-dark-error">
                <span className="inline-block w-2 h-2 rounded-full bg-dark-error" aria-hidden="true" />
                Disconnected
              </span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-gutter-xs no-scrollbar overflow-x-auto" role="tablist" aria-label="Select timeframe">
          {TIMEFRAMES.map((tf) => (
            <Chip
              key={tf}
              variant={currentTimeframe === tf ? 'timeframe-active' : 'timeframe'}
              active={currentTimeframe === tf}
              onClick={() => handleTimeframeChange(tf)}
              role="tab"
              aria-selected={currentTimeframe === tf}
            >
              {TIMEFRAME_LABELS[tf]}
            </Chip>
          ))}
        </div>
      </div>

      {error && (
        <div className="mb-gutter-sm text-label-sm text-dark-error">{currentSymbol} {currentTimeframe}: {error}</div>
      )}

      {/* Chart Container */}
      <div className="relative">
        <div
          ref={chartRef}
          style={{ width: '100%', height: `${height}px`, touchAction: 'none', overscrollBehavior: 'contain' }}
          className="rounded-lg bg-dark-surface-container-lowest border border-dark-outline-variant"
        />
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-dark-surface/80 z-10 rounded-lg">
            <div className="flex flex-col items-center gap-gutter-md text-dark-on-surface-variant">
              <svg className="w-8 h-8 animate-spin text-dark-primary" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              <span>Loading {selectedMarket?.label ?? currentSymbol} {currentTimeframe} chart...</span>
            </div>
          </div>
        )}
        {error && !loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-dark-surface/80 z-10 rounded-lg">
            <div className="text-center text-dark-error p-4">
              <p className="font-label text-label-lg">Failed to load chart</p>
              <p className="font-body text-body-sm text-dark-on-surface-variant mt-gutter-sm">{error}</p>
              <button
                onClick={() => fetchInitialCandles()}
                className="mt-gutter-md neon-gradient-btn px-5 py-2 rounded-full text-dark-on-primary font-label text-label-lg"
              >
                Retry
              </button>
            </div>
          </div>
        )}
        {lastUpdate && (
          <div className="absolute bottom-gutter-md right-gutter-md text-label-sm text-dark-on-surface-variant bg-dark-surface/80 px-3 py-1 rounded">
            Updated: {lastUpdate.toLocaleTimeString()}
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-gutter-md mt-gutter-md text-label-sm text-dark-on-surface-variant">
        <span className="flex items-center gap-gutter-xs">
          <span className="w-4 h-0.5 bg-dark-secondary" /> Entry
        </span>
        <span className="flex items-center gap-gutter-xs">
          <span className="w-4 h-0.5 bg-dark-error" /> Stop
        </span>
        <span className="flex items-center gap-gutter-xs">
          <span className="w-4 h-0.5 bg-dark-primary" /> Targets
        </span>
        <span className="flex items-center gap-gutter-xs">
          <span className="w-4 h-0.5 bg-dark-tertiary border-b border-dashed" /> Zones (OB/FVG)
        </span>
        <span className="flex items-center gap-gutter-xs">
          <span className="w-4 h-0.5 bg-dark-error" /> Resistance
        </span>
        <span className="flex items-center gap-gutter-xs">
          <span className="w-4 h-0.5 bg-dark-secondary" /> Support
        </span>
      </div>
    </div>
  );
}

export default MarketChart;