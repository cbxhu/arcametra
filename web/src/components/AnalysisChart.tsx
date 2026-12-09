import { useCallback, useEffect, useRef, useState } from 'react';
import type { CandleItem, EngineOutput } from '../lib/api';
import { LocalExplanation } from './LocalExplanation';
import { overlayFilter, type OverlayFilterOutput } from '../lib/overlayFilter';
import {
  createChart,
  CandlestickSeries,
  type IChartApi,
  type ISeriesApi,
  type IPriceLine,
  type Time,
  ColorType,
  CrosshairMode,
  LineStyle,
  type LineWidth,
} from 'lightweight-charts';

interface AnalysisChartProps {
  symbol: string;
  timeframe: string;
  candles: CandleItem[];
  engineOutput: EngineOutput | null;
  serverExplanation?: string | null;
  loading: boolean;
  cached: boolean;
  delayed: boolean;
  feedStatus?: 'connecting' | 'live' | 'delayed' | 'error';
  error: string | null;
  source?: string | null;
  lastError?: string | null;
  livePrice?: { price: number; ts: string; source: string } | null;
  livePriceError?: string | null;
  /** ISO timestamp of the newest candle (from /api/candles lastCandleTime). */
  lastCandleTime?: string | null;
  /** ISO timestamp when data was fetched from provider (from /api/candles fetchedAt). */
  fetchedAt?: string | null;
  /** Whether the market for this symbol is currently open (used for staleness badge). */
  marketOpen?: boolean;
  onRefresh: () => void;
  onTimeframeChange?: (timeframe: string) => void;
  forceResetView?: number;
}

const TIMEFRAMES = ['15m', '1h', '4h', '1d'] as const;

/** Show at most this many recent candles so autoscale focuses on the current window. */
const VISIBLE_CANDLES = 100;

/** Max price-axis labels (last price + entry/SL/TP only). */
const MAX_AXIS_LABELS = 3;

function formatPrice(price: number): string {
  if (!Number.isFinite(price)) return '—';
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toFixed(2);
  if (abs >= 10) return price.toFixed(3);
  if (abs >= 1) return price.toFixed(4);
  return price.toFixed(6);
}

function candleTime(ts: string): number {
  return Math.floor(Date.parse(ts) / 1000);
}

/** Minutes per timeframe, used for staleness threshold (2 candle periods). */
const TIMEFRAME_MINUTES: Record<string, number> = {
  '15m': 15,
  '1h': 60,
  '4h': 240,
  '1d': 1440,
};

/** Format a timestamp as HH:MM in the user's local time. */
function formatLocalTime(isoTs: string | null): string {
  if (!isoTs) return '—';
  const d = new Date(isoTs);
  if (!Number.isFinite(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Compute how many minutes ago the last candle closed. Returns null if unknown. */
function lastCandleAgeMinutes(lastCandleTime: string | null): number | null {
  if (!lastCandleTime) return null;
  const d = new Date(lastCandleTime);
  if (!Number.isFinite(d.getTime())) return null;
  return Math.max(0, (Date.now() - d.getTime()) / 60000);
}

/** True when the newest candle is older than 2 candle periods while market is open. */
function isDataStale(
  lastCandleTime: string | null,
  timeframe: string,
  marketOpen: boolean,
): boolean {
  if (!lastCandleTime || !marketOpen) return false;
  const age = lastCandleAgeMinutes(lastCandleTime);
  if (age === null) return false;
  const minutesPerCandle = TIMEFRAME_MINUTES[timeframe] ?? 15;
  return age > minutesPerCandle * 2;
}

/** Format risk-reward to one decimal. */
function formatRR(rr: number): string {
  if (!Number.isFinite(rr)) return '—';
  return rr.toFixed(1);
}

/** Debug info shown under the chart when ?debug=1 is in the URL. */
function debugInfo(candles: CandleItem[], source: string, lastError: string | null): string {
  if (!candles.length) return 'debug: no candles';
  const closes = candles.map((c) => c.close).filter(Number.isFinite);
  const min = closes.length ? Math.min(...closes) : 0;
  const max = closes.length ? Math.max(...closes) : 0;
  return `debug: source=${source} candles=${candles.length} first=${candles[0].ts} last=${candles[candles.length - 1].ts} min=${min.toFixed(2)} max=${max.toFixed(2)}${lastError ? ' lastError=' + lastError : ''}`;
}

/** Simple 14-period ATR from OHLC candles (fallback 0 when not enough data). */
function computeATR(candles: CandleItem[], period = 14): number {
  if (candles.length < 2) return 0;
  let trSum = 0;
  let count = 0;
  const start = Math.max(0, candles.length - period - 1);
  for (let i = start + 1; i < candles.length; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - p.close),
      Math.abs(c.low - p.close),
    );
    trSum += tr;
    count++;
  }
  return count > 0 ? trSum / count : 0;
}

function addPriceLine(
  series: ISeriesApi<'Candlestick', Time>,
  price: number,
  opts: { color: string; title?: string; dashed?: boolean; width?: number; axisLabel?: boolean },
): IPriceLine {
  return series.createPriceLine({
    price,
    color: opts.color,
    lineWidth: (opts.width ?? 1) as LineWidth,
    lineStyle: opts.dashed ? LineStyle.Dashed : LineStyle.Solid,
    axisLabelVisible: opts.axisLabel ?? false,
    title: opts.title ?? '',
  });
}

export function AnalysisChart({
  symbol,
  timeframe,
  candles,
  engineOutput,
  serverExplanation,
  loading,
  cached,
  delayed,
  feedStatus = 'connecting',
  error,
  source = null,
  lastError = null,
  livePrice = null,
  livePriceError = null,
  lastCandleTime = null,
  fetchedAt = null,
  marketOpen = false,
  onRefresh,
  onTimeframeChange,
  forceResetView,
}: AnalysisChartProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartWrapRef = useRef<HTMLDivElement | null>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick', Time> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const overlayResultRef = useRef<OverlayFilterOutput | null>(null);
  const resetViewRef = useRef<(() => void) | null>(null);
  const prevSymbolRef = useRef(symbol);
  const prevTimeframeRef = useRef(timeframe);
  const visibleCandlesRef = useRef<CandleItem[]>([]);

  const hasCandles = candles.length > 0;
  const trend = engineOutput?.trend ?? 'range';
  const hasAnalysis = engineOutput !== null;
  const trendClass =
    trend === 'bullish' ? 'pill pill-bull' : trend === 'bearish' ? 'pill pill-bear' : 'pill';

  // ---- Fullscreen ----
  const toggleFullscreen = useCallback(() => {
    const el = hostRef.current;
    if (!el) return;
    if (!isFullscreen) {
      void el.requestFullscreen().catch(() => {});
    } else {
      void document.exitFullscreen().catch(() => {});
    }
  }, [isFullscreen]);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // ---- Chart init, data, overlays ----
  useEffect(() => {
    const el = chartWrapRef.current;
    if (!el) return;

    let chart = chartRef.current;
    if (!chart) {
      chart = createChart(el, {
        layout: {
          background: { type: ColorType.Solid, color: '#000000' },
          textColor: '#e5e7eb',
          fontSize: 11,
          fontFamily: 'Inter, system-ui, sans-serif',
        },
        width: el.clientWidth || 600,
        height: el.clientHeight || 400,
        autoSize: false,
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: { color: '#7871f5', width: 1, style: LineStyle.Dashed },
          horzLine: { color: '#7871f5', width: 1, style: LineStyle.Dashed },
        },
        grid: { vertLines: { color: '#2d3748' }, horzLines: { color: '#2d3748' } },
        timeScale: {
          timeVisible: true,
          secondsVisible: false,
          borderColor: '#2d3748',
          rightOffset: 20,
          /** Show time axis labels in the user's LOCAL time (not UTC). */
          tickMarkFormatter: (time: Time) => {
            const d = new Date((time as unknown as number) * 1000);
            if (!Number.isFinite(d.getTime())) return '';
            return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          },
        },
        rightPriceScale: {
          borderColor: '#2d3748',
          scaleMargins: { top: 0.15, bottom: 0.15 },
          autoScale: true,
        },
        leftPriceScale: {
          borderColor: '#2d3748',
          scaleMargins: { top: 0.15, bottom: 0.15 },
          autoScale: true,
        },
        handleScroll: true,
        handleScale: true,
      });
      const series = chart.addSeries(CandlestickSeries, {
        upColor: '#22c55e',
        downColor: '#ef4444',
        wickUpColor: '#22c55e',
        wickDownColor: '#ef4444',
        borderVisible: true,
        borderColor: '#22c55e',
        borderDownColor: '#ef4444',
        priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
      });
      chartRef.current = chart;
      seriesRef.current = series;

      // Reset view helper: restores autoscale + default visible range for current data.
      // Used when symbol/timeframe changes or user taps "Reset view".
      resetViewRef.current = () => {
        const c = chartRef.current;
        const s = seriesRef.current;
        if (!c || !s) return;
        c.priceScale('right').applyOptions({ autoScale: true });
        c.priceScale('left').applyOptions({ autoScale: true });
        c.timeScale().scrollToRealTime();
      };
    }

    const series = seriesRef.current!;

    // Auto-resize to container (no black side bars)
    chart.applyOptions({ width: el.clientWidth, height: el.clientHeight });

    // Detect symbol/timeframe change so we can reset price scale + visible range.
    const symbolChanged = symbol !== prevSymbolRef.current;
    const timeframeChanged = timeframe !== prevTimeframeRef.current;
    prevSymbolRef.current = symbol;
    prevTimeframeRef.current = timeframe;

    // Set candlestick data (empty array clears the chart on timeframe switch).
    // Slice to the last VISIBLE_CANDLES so autoscale focuses on the current window.
    const visible = candles.slice(-VISIBLE_CANDLES);
    visibleCandlesRef.current = visible;
    series.setData(
      visible.map((c) => ({
        time: candleTime(c.ts) as unknown as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );

    // After data lands on a symbol/timeframe change, reset price scale autoscale
    // and visible range so the new symbol's price levels fit the screen.
    if ((symbolChanged || timeframeChanged) && candles.length > 0) {
      chart.priceScale('right').applyOptions({ autoScale: true });
      chart.priceScale('left').applyOptions({ autoScale: true });
      chart.timeScale().scrollToRealTime();
    }

    // Rebuild engine overlays as price lines (decluttered via overlayFilter)
    priceLinesRef.current.forEach((pl) => series.removePriceLine(pl));
    priceLinesRef.current = [];

    let overlayResult: OverlayFilterOutput | null = null;
    if (engineOutput && visible.length > 0) {
      const lastPrice = visible[visible.length - 1].close;
      const atr = computeATR(candles);
      overlayResult = overlayFilter({
        engineOutput,
        lastPrice,
        atr,
        layers: { zones: true, structure: true, levels: true, liquidity: true },
        maxItems: 8,
      });
    }

    const renderItem = (item: OverlayFilterOutput['items'][number]) => {
      const add = (price: number, opts: Parameters<typeof addPriceLine>[2]) =>
        priceLinesRef.current.push(addPriceLine(series, price, opts));

      if (item.kind === 'zone') {
        const isBull = item.direction === 'long';
        const isFvg = item.subType === 'fvg';
        const base = isFvg
          ? isBull
            ? '#22c55e'
            : '#ef4444'
          : isBull
            ? '#38bdf8'
            : '#fb923c';
        const mitigated = Boolean(item.mitigated);
        add(item.top ?? item.price, {
          color: base,
          dashed: false,
          axisLabel: item.axisLabel,
          title: `${item.label} top`,
        });
        add(item.bottom ?? item.price, {
          color: mitigated ? '#64748b' : base,
          dashed: mitigated,
          axisLabel: item.axisLabel,
          title: `${item.label} bottom`,
        });
        return;
      }

      if (item.kind === 'level') {
        const style: Record<string, { color: string; dashed: boolean }> = {
          equilibrium: { color: '#a78bfa', dashed: true },
          support: { color: '#38bdf8', dashed: false },
          resistance: { color: '#fb923c', dashed: false },
          pdh: { color: '#60a5fa', dashed: true },
          pdl: { color: '#60a5fa', dashed: true },
          pwh: { color: '#c084fc', dashed: true },
          pwl: { color: '#c084fc', dashed: true },
        };
        const s = style[item.subType] ?? { color: '#94a3b8', dashed: false };
        add(item.price, {
          color: s.color,
          dashed: s.dashed,
          axisLabel: item.axisLabel,
          title: item.label,
        });
        return;
      }

      if (item.kind === 'liquidity') {
        add(item.price, {
          color: Boolean(item.swept) ? '#94a3b8' : '#fbbf24',
          dashed: true,
          axisLabel: item.axisLabel,
          title: item.label,
        });
        return;
      }

      if (item.kind === 'structure') {
        add(item.price, {
          color: item.subType === 'CHoCH' ? '#f472b6' : '#38bdf8',
          dashed: true,
          axisLabel: item.axisLabel,
          title: item.label,
        });
        return;
      }

      if (item.kind === 'setup') {
        const color =
          item.subType === 'stop' ? '#f87171' : item.subType === 'tp' ? '#34d399' : '#38bdf8';
        add(item.price, {
          color,
          axisLabel: item.axisLabel,
          title: item.label,
        });
        return;
      }
    };

    if (overlayResult) {
      overlayResult.items.forEach(renderItem);
      overlayResultRef.current = overlayResult;
    }
  }, [candles, engineOutput, symbol, timeframe, isFullscreen]);

  // Reset chart view (autoscale + visible range) when forceResetView changes
  // (symbol/timeframe switch or manual Refresh from the parent).
  useEffect(() => {
    resetViewRef.current?.();
  }, [forceResetView]);

  // Resize observer (auto-resize)
  useEffect(() => {
    const el = chartWrapRef.current;
    if (!el) return;
    const update = () => {
      const chart = chartRef.current;
      if (!chart) return;
      chart.applyOptions({ width: el.clientWidth, height: el.clientHeight });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  const handleDownloadPng = () => {
    const chart = chartRef.current;
    if (!chart) return;
    setExportError(null);
    try {
      const img = chart.takeScreenshot();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height + 46;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to create canvas context');
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.font = '500 13px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Not financial advice.', canvas.width / 2, img.height + 30);
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = `arcametra-${symbol.toLowerCase()}-${timeframe}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Unable to export PNG');
    }
  };

  return (
    <div ref={hostRef} className={`status-box ${isFullscreen ? 'fullscreen' : ''}`}>
      <div className="chart-header flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4">
        <div className="chart-title-group flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-3 flex-wrap">
          <h2 className="section-title">{symbol} · {timeframe}</h2>
          <div className="pill-row">
            {hasAnalysis ? (
              <>
                <span className={trendClass}>Trend: {trend.toUpperCase()}</span>
                {lastCandleTime && (
                  <>
                    <span className="pill">
                      Last candle {formatLocalTime(lastCandleTime)} ({lastCandleAgeMinutes(lastCandleTime)?.toFixed(0) ?? '—'} min ago)
                    </span>
                    {isDataStale(lastCandleTime, timeframe, marketOpen) && (
                      <span className="pill pill-warn">Data delayed</span>
                    )}
                  </>
                )}
                <span className="pill">{cached ? 'Cached' : 'Live'}</span>
                {livePrice && <span className="pill">● ${formatPrice(livePrice.price)}</span>}
                {delayed && <span className="pill pill-warn">Delayed data</span>}
                {feedStatus === 'live' && <span className="pill pill-live">● LIVE</span>}
                {feedStatus === 'delayed' && <span className="pill pill-warn">Delayed</span>}
                {feedStatus === 'error' && <span className="pill pill-warn">Feed error</span>}
                {livePriceError && <span className="pill pill-warn">Price error</span>}
              </>
            ) : (
              <span className="pill pill-warn">No analysis run yet</span>
            )}
          </div>
        </div>
        <div className="chart-actions flex flex-col sm:flex-row items-center sm:items-end gap-2 sm:gap-1 flex-wrap w-full sm:w-auto">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onRefresh}
            disabled={loading}
          >
            {loading ? 'Loading...' : 'Refresh'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => resetViewRef.current?.()}
            title="Reset zoom and price scale to fit current data"
          >
            Reset view
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={toggleFullscreen}
          >
            {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleDownloadPng}
            disabled={loading || !hasCandles}
          >
            Download analysis
          </button>
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}
      {exportError && <p className="error-text">{exportError}</p>}

      {/* Debug line behind ?debug=1 */}
      {(() => {
        try {
          const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
          if (params.get('debug') === '1') {
            const src = source ?? (feedStatus === 'live' ? 'websocket' : feedStatus === 'delayed' ? 'polling' : 'unknown');
            return (
              <p className="debug-text">{debugInfo(visibleCandlesRef.current, src, lastError ?? error ?? null)}</p>
            );
          }
        } catch {
          // ignore
        }
        return null;
      })()}

      {/* Timeframe bar (inline buttons above the chart) */}
      {onTimeframeChange && (
        <div className="timeframe-bar">
          <span className="muted-sm">Timeframe</span>
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              className={`btn btn-sm ${timeframe === tf ? 'btn-active' : ''}`}
              onClick={() => onTimeframeChange(tf)}
              disabled={loading}
            >
              {tf}
            </button>
          ))}
        </div>
      )}

      {/* Overlay chips — decluttered legend of what's drawn on the chart */}
      {hasAnalysis && overlayResultRef.current && (
        <div className="overlay-chips">
          <span className="muted-sm">Overlays</span>
          {[
            { kind: 'zone', label: 'Zones', color: '#38bdf8' },
            { kind: 'level', label: 'Levels', color: '#a78bfa' },
            { kind: 'liquidity', label: 'Liquidity', color: '#fbbf24' },
            { kind: 'structure', label: 'Structure', color: '#f472b6' },
            { kind: 'setup', label: 'Setup', color: '#34d399' },
          ].map((chip) => {
            const count = overlayResultRef.current!.items.filter(
              (i) => i.kind === chip.kind,
            ).length;
            return count > 0 ? (
              <span
                key={chip.kind}
                className="chip chip-outline"
                style={{ borderColor: chip.color, color: chip.color }}
              >
                {chip.label} {count}
              </span>
            ) : null;
          })}
        </div>
      )}

      <div ref={chartWrapRef} className="chart-canvas-wrap">
        {loading && !hasCandles && (
          <div className="loading-overlay">Loading candles…</div>
        )}
        {!loading && !hasCandles && (
          <div className="empty-overlay">
            No candles available yet. Click “Save & Run Analysis” to fetch market data.
          </div>
        )}
      </div>

      {!hasAnalysis ? (
        <p className="muted-sm">
          Click <strong>"Save &amp; Run Analysis"</strong> to generate ICT/SMC analysis (counts
          against your monthly quota).
        </p>
      ) : engineOutput.setups.length > 0 ? (
        <>
          {/* Featured entry setup (from decluttered filter) + explainability */}
          {overlayResultRef.current?.entrySetup && (
            <div className="setup-callout">
              <span className="chip chip-outline" style={{ borderColor: '#38bdf8', color: '#38bdf8' }}>
                {overlayResultRef.current.entrySetup.direction!.toUpperCase()} ENTRY
              </span>
              <span className="muted-sm">
                Entry {formatPrice(overlayResultRef.current.entrySetup.price)} ·{' '}
                {overlayResultRef.current.entrySetup.label}
              </span>
              <p className="why-text">
                Why: rule-based ICT/SMC (sweep → CHoCH → unmitigated FVG/OB in premium/discount →{' '}
                RR ≥ 2). Not financial advice.
              </p>
            </div>
          )}
          <div className="setup-list">
            {engineOutput.setups.map((setup, idx) => (
              <div key={idx} className="setup-card">
                <strong className={setup.direction === 'long' ? 'text-bull' : 'text-bear'}>
                  {setup.direction.toUpperCase()} Setup ({formatRR(setup.rr)}R)
                </strong>
                <span className="muted-sm">
                  Entry {formatPrice(setup.entry)} · SL {formatPrice(setup.stop)} · TP{' '}
                  {setup.targets.map(formatPrice).join(', ')}
                </span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="muted-sm">
          No qualified ≥ 2R ICT/SMC setup on the current window. Zones, structure, and liquidity
          levels remain overlaid above.
        </p>
      )}

      {hasAnalysis && (
        <LocalExplanation
          symbol={symbol}
          timeframe={timeframe}
          engineOutput={engineOutput}
          serverExplanation={serverExplanation}
        />
      )}
      <p className="muted-sm">
        Charting by TradingView Lightweight Charts · Not financial advice.
      </p>
    </div>
  );
}
