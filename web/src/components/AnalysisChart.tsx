import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CandleItem, EngineOutput } from '../lib/api';
import { LocalExplanation } from './LocalExplanation';
import {
  DEFAULT_OVERLAYS,
  exportAnalysisPngDataUrl,
  formatPrice,
  renderChartCanvas,
  type OverlayVisibility,
} from '../lib/chartRenderer';
import {
  clampChartWindow,
  findCrosshairCandle,
  getDistance,
  getMidpoint,
  latestChartWindow,
  priceToY,
  zoomChartWindow,
  sliceChartWindow,
  type ChartWindow,
  type CrosshairData,
} from '../lib/chartNavigation';

interface AnalysisChartProps {
  symbol: string;
  timeframe: string;
  candles: CandleItem[];
  engineOutput: EngineOutput | null;
  loading: boolean;
  cached: boolean;
  delayed: boolean;
  error: string | null;
  onRefresh: () => void;
}

const WINDOW_OPTIONS = [80, 150, 300] as const;

const OVERLAY_LABELS: { key: keyof OverlayVisibility; label: string }[] = [
  { key: 'zones', label: 'FVG / OB' },
  { key: 'levels', label: 'Levels' },
  { key: 'liquidity', label: 'Liquidity' },
  { key: 'structure', label: 'BOS / CHoCH' },
  { key: 'setups', label: 'Entry / SL / TP' },
];

const LONG_PRESS_MS = 400;
const DOUBLE_TAP_MS = 300;
const LONG_PRESS_MOVE_THRESHOLD = 10; // pixels before a long-press is cancelled by movement

export function AnalysisChart({
  symbol,
  timeframe,
  candles,
  engineOutput,
  loading,
  cached,
  delayed,
  error,
  onRefresh,
}: AnalysisChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullscreenHostRef = useRef<HTMLDivElement | null>(null);

  const [overlays, setOverlays] = useState<OverlayVisibility>(DEFAULT_OVERLAYS);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Chart window state for pan/zoom
  const [chartWindow, setChartWindow] = useState<ChartWindow>(() =>
    latestChartWindow(candles.length),
  );

  // Gesture state (pointer events unify touch + mouse)
  const [crosshair, setCrosshair] = useState<CrosshairData | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<number>(0);
  const isPanningRef = useRef<boolean>(false);
  const activeTouchesRef = useRef<Map<number, { x: number; y: number; startX: number; startY: number }>>(new Map());
  const pinchStartRef = useRef<{ distance: number; count: number; anchorX: number } | null>(null);
  const panStartRef = useRef<{ start: number; startX: number } | null>(null);

  // ---- Fullscreen ----
  const toggleFullscreen = useCallback(() => {
    const el = fullscreenHostRef.current;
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

  // Reset window when candle count changes
  useEffect(() => {
    setChartWindow((prev) => clampChartWindow(prev, candles.length));
  }, [candles.length]);

  // Visible candles based on window
  const visibleCandles = useMemo(() => {
    return sliceChartWindow(candles, chartWindow);
  }, [candles, chartWindow]);

  // Clear crosshair when the window moves
  useEffect(() => {
    setCrosshair(null);
  }, [chartWindow]);

  // Compute plot bounds from the live canvas rect (adapts to fullscreen automatically)
  const computePlotBounds = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || visibleCandles.length === 0) return null;

    const rect = canvas.getBoundingClientRect();
    const safeW = Math.max(260, rect.width);
    const safeH = Math.max(220, rect.height);
    const outerPadX = 12;
    const headerH = 12;
    const footerH = 26;
    const plotLeft = outerPadX;
    const plotTop = headerH;
    const plotRight = safeW - outerPadX;
    const plotBottom = safeH - footerH;
    const plotWidth = Math.max(80, plotRight - plotLeft);
    const plotHeight = Math.max(80, plotBottom - plotTop);

    let rawMin = Infinity;
    let rawMax = -Infinity;
    for (const c of visibleCandles) {
      if (Number.isFinite(c.low)) rawMin = Math.min(rawMin, c.low);
      if (Number.isFinite(c.high)) rawMax = Math.max(rawMax, c.high);
    }
    if (engineOutput?.setups?.length) {
      for (const setup of engineOutput.setups) {
        rawMin = Math.min(rawMin, setup.entry, setup.stop, ...setup.targets);
        rawMax = Math.max(rawMax, setup.entry, setup.stop, ...setup.targets);
      }
    }
    if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
      rawMin = 0;
      rawMax = 100;
    }
    const span = rawMax - rawMin;
    const pad = span > 0 ? span * 0.1 : Math.max(Math.abs(rawMax) * 0.01, 1);
    const minPrice = rawMin - pad;
    const maxPrice = rawMax + pad;

    return { plotLeft, plotTop, plotRight, plotBottom, plotWidth, plotHeight, minPrice, maxPrice };
  }, [visibleCandles, engineOutput]);

  // Render chart
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.floor(rect.width * dpr);
    canvas.height = Math.floor(rect.height * dpr);
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderChartCanvas(ctx, Math.floor(rect.width), Math.floor(rect.height), {
      candles: visibleCandles,
      engineOutput,
      symbol,
      timeframe,
      overlays,
      exportMode: false,
      crosshair,
    });
  }, [visibleCandles, engineOutput, symbol, timeframe, overlays, crosshair, isFullscreen]);

  // Resize observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(280, Math.floor(rect.width));
      const h = Math.max(220, Math.floor(rect.height));
      // size is only used as a fallback; canvas rect is the source of truth
      void w;
      void h;
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    window.addEventListener('resize', updateSize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  // ---- Gesture handlers (pointer events only; they cover touch + mouse) ----
  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const canvas = canvasRef.current;
      if (!canvas) return;

      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      activeTouchesRef.current.set(e.pointerId, { x, y, startX: x, startY: y });

      if (activeTouchesRef.current.size === 1) {
        // Single pointer: potential pan or long-press crosshair
        isPanningRef.current = false;
        const timer = window.setTimeout(() => {
          const bounds = computePlotBounds();
          if (!bounds) return;
          const candle = findCrosshairCandle(
            candles,
            x,
            bounds.plotLeft,
            bounds.plotWidth,
            chartWindow,
          );
          if (candle) {
            const cy = priceToY(
              candle.ohlc.close,
              bounds.minPrice,
              bounds.maxPrice,
              bounds.plotTop,
              bounds.plotHeight,
            );
            setCrosshair({ ...candle, y: cy });
          }
        }, LONG_PRESS_MS);
        longPressTimerRef.current = timer;
      } else if (activeTouchesRef.current.size === 2) {
        // Two pointers: pinch zoom
        if (longPressTimerRef.current) {
          window.clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
        const touches = Array.from(activeTouchesRef.current.values());
        const dist = getDistance(touches[0], touches[1]);
        const mid = getMidpoint(touches[0], touches[1]);
        const bounds = computePlotBounds();
        const anchorX = bounds ? (mid.x - bounds.plotLeft) / bounds.plotWidth : 0.5;
        pinchStartRef.current = { distance: Math.max(1, dist), count: chartWindow.count, anchorX };
      }
    },
    [candles, chartWindow, computePlotBounds],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!activeTouchesRef.current.has(e.pointerId)) return;
      e.preventDefault();

      const canvas = canvasRef.current;
      if (!canvas) return;

      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      const touch = activeTouchesRef.current.get(e.pointerId);
      if (!touch) return;

      const dx = x - touch.x;
      activeTouchesRef.current.set(e.pointerId, { x, y, startX: touch.startX, startY: touch.startY });

      const bounds = computePlotBounds();
      if (!bounds) return;

      if (activeTouchesRef.current.size === 1) {
        if (!isPanningRef.current && longPressTimerRef.current) {
          const moveDist = Math.hypot(x - touch.startX, y - touch.startY);
          if (moveDist > LONG_PRESS_MOVE_THRESHOLD) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
            isPanningRef.current = true;
            panStartRef.current = { start: chartWindow.start, startX: x };
          }
        }

        if (isPanningRef.current && panStartRef.current) {
          // Drag left (+dx toward earlier candles) → start decreases; drag right → start increases.
          // Using minus so finger-left reveals later (right-side) candles, matching map-style pan.
          const pixelsPerBar = bounds.plotWidth / Math.max(1, Math.min(chartWindow.count, candles.length));
          const totalDeltaX = x - panStartRef.current.startX;
          const barsToMove = totalDeltaX / pixelsPerBar;
          const newStart = panStartRef.current.start - barsToMove;
          setChartWindow((prev) => clampChartWindow({ ...prev, start: newStart }, candles.length));
        } else if (longPressTimerRef.current) {
          // Still a potential long press: preview crosshair under the finger
          const candle = findCrosshairCandle(
            candles,
            x,
            bounds.plotLeft,
            bounds.plotWidth,
            chartWindow,
          );
          if (candle) {
            const cy = priceToY(
              candle.ohlc.close,
              bounds.minPrice,
              bounds.maxPrice,
              bounds.plotTop,
              bounds.plotHeight,
            );
            setCrosshair({ ...candle, y: cy });
          }
        }
      } else if (activeTouchesRef.current.size === 2 && pinchStartRef.current) {
        // Pinch zoom: scale = currentDistance / startDistance
        // scale > 1 (fingers apart) → fewer bars = zoom in
        // scale < 1 (fingers together) → more bars = zoom out
        const touches = Array.from(activeTouchesRef.current.values());
        const dist = getDistance(touches[0], touches[1]);
        const mid = getMidpoint(touches[0], touches[1]);
        const scale = dist / pinchStartRef.current.distance;
        const newCount = Math.round(pinchStartRef.current.count / Math.max(0.01, scale));
        const anchor = (mid.x - bounds.plotLeft) / bounds.plotWidth;
        setChartWindow((prev) => zoomChartWindow(prev, candles.length, newCount, anchor));
      }
    },
    [candles.length, chartWindow, computePlotBounds],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      activeTouchesRef.current.delete(e.pointerId);

      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }

      if (activeTouchesRef.current.size === 0) {
        isPanningRef.current = false;
        panStartRef.current = null;
        pinchStartRef.current = null;

        // Double tap to reset to latest candles
        const now = Date.now();
        if (now - lastTapRef.current < DOUBLE_TAP_MS) {
          setChartWindow(latestChartWindow(candles.length));
          setCrosshair(null);
        }
        lastTapRef.current = now;

        // Hide crosshair on release unless we were panning
        if (!isPanningRef.current) {
          setCrosshair(null);
        }
      }
    },
    [candles.length],
  );

  const handlePointerLeave = useCallback(() => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    activeTouchesRef.current.clear();
    isPanningRef.current = false;
    panStartRef.current = null;
    pinchStartRef.current = null;
    setCrosshair(null);
  }, []);

  // Mouse wheel zoom (desktop)
  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const canvas = canvasRef.current;
      if (!canvas) return;

      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const bounds = computePlotBounds();
      if (!bounds) return;

      const anchor = (x - bounds.plotLeft) / bounds.plotWidth;
      const zoomFactor = e.deltaY > 0 ? 1.2 : 1 / 1.2;
      const newCount = Math.round(chartWindow.count * zoomFactor);

      setChartWindow((prev) => zoomChartWindow(prev, candles.length, newCount, anchor));
    },
    [candles.length, chartWindow.count, computePlotBounds],
  );

  const toggleOverlay = (key: keyof OverlayVisibility) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleDownloadPng = () => {
    setExportError(null);
    try {
      const dataUrl = exportAnalysisPngDataUrl({
        candles: visibleCandles,
        engineOutput,
        symbol,
        timeframe,
        overlays,
      });
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `arcametra-${symbol.toLowerCase()}-${timeframe}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Unable to export PNG');
    }
  };

  const setWindowPreset = (count: number) => {
    setChartWindow((prev) => clampChartWindow({ ...prev, count }, candles.length));
    setCrosshair(null);
  };

  const trend = engineOutput?.trend ?? 'range';
  const hasAnalysis = engineOutput !== null;
  const trendClass =
    trend === 'bullish' ? 'pill pill-bull' : trend === 'bearish' ? 'pill pill-bear' : 'pill';

  return (
    <div
      ref={fullscreenHostRef}
      className={`status-box ${isFullscreen ? 'fullscreen' : ''}`}
    >
      <div className="chart-header">
        <div className="chart-title-group">
          <h2 className="section-title">
            {symbol} · {timeframe}
          </h2>
          <div className="pill-row">
            {hasAnalysis ? (
              <>
                <span className={trendClass}>Trend: {trend.toUpperCase()}</span>
                <span className="pill">{cached ? 'Cached' : 'Live'}</span>
                {delayed && <span className="pill pill-warn">Delayed data</span>}
              </>
            ) : (
              <span className="pill pill-warn">No analysis run yet</span>
            )}
          </div>
        </div>
        <div className="chart-actions">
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
            onClick={toggleFullscreen}
          >
            {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleDownloadPng}
            disabled={loading || visibleCandles.length === 0}
          >
            Download analysis
          </button>
        </div>
      </div>

      <div className="chart-toolbar">
        <div className="pill-row">
          {OVERLAY_LABELS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`chip ${overlays[item.key] ? 'chip-active' : ''}`}
              onClick={() => toggleOverlay(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="pill-row">
          {WINDOW_OPTIONS.map((count) => (
            <button
              key={count}
              type="button"
              className={`chip ${chartWindow.count === count ? 'chip-active' : ''}`}
              onClick={() => setWindowPreset(count)}
            >
              {count} bars
            </button>
          ))}
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}
      {exportError && <p className="error-text">{exportError}</p>}

      <div ref={containerRef} className="chart-canvas-wrap" style={{ touchAction: 'none' }}>
        <canvas
          ref={canvasRef}
          aria-label={`${symbol} ${timeframe} ICT/SMC chart`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerLeave}
          onPointerCancel={handlePointerLeave}
          onWheel={handleWheel}
          style={{ touchAction: 'none', display: 'block', width: '100%' }}
        />
      </div>

      {!hasAnalysis ? (
        <p className="muted-sm">
          Click <strong>"Save &amp; Run Analysis"</strong> to generate ICT/SMC analysis (counts
          against your monthly quota).
        </p>
      ) : engineOutput.setups.length > 0 ? (
        <div className="setup-list">
          {engineOutput.setups.map((setup, idx) => (
            <div key={idx} className="setup-card">
              <strong className={setup.direction === 'long' ? 'text-bull' : 'text-bear'}>
                {setup.direction.toUpperCase()} Setup ({setup.rr}R)
              </strong>
              <span className="muted-sm">
                Entry {formatPrice(setup.entry)} · SL {formatPrice(setup.stop)} · TP{' '}
                {setup.targets.map(formatPrice).join(', ')}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted-sm">
          No qualified ≥ 2R ICT/SMC setup on the current window. Zones, structure, and liquidity
          levels remain overlaid above.
        </p>
      )}

      {hasAnalysis && (
        <LocalExplanation symbol={symbol} timeframe={timeframe} engineOutput={engineOutput} />
      )}
      <p className="muted-sm">Not financial advice.</p>
    </div>
  );
}
