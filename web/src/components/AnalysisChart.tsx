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
  indexToX,
  latestChartWindow,
  panChartWindow,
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
const LONG_PRESS_MOVE_THRESHOLD = 8; // pixels before a long press is cancelled by movement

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

  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 600,
    height: 360,
  });
  const [overlays, setOverlays] = useState<OverlayVisibility>(DEFAULT_OVERLAYS);
  const [exportError, setExportError] = useState<string | null>(null);

  // Chart window state for pan/zoom
  const [chartWindow, setChartWindow] = useState<ChartWindow>(() =>
    latestChartWindow(candles.length),
  );

  // Gesture state
  const [crosshair, setCrosshair] = useState<{ index: number; x: number; y: number; ohlc: { open: number; high: number; low: number; close: number; ts: string } } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<number>(0);
  const isDraggingRef = useRef<boolean>(false);
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ distance: number; count: number; anchorX: number } | null>(null);
  const pendingWindowRef = useRef<ChartWindow | null>(null);
  const redrawFrameRef = useRef<number | null>(null);

  const queueWindowUpdate = useCallback((update: ChartWindow | ((current: ChartWindow) => ChartWindow)) => {
    const base = pendingWindowRef.current ?? chartWindow;
    pendingWindowRef.current = typeof update === 'function' ? update(base) : update;
    if (redrawFrameRef.current !== null) return;
    redrawFrameRef.current = window.requestAnimationFrame(() => {
      redrawFrameRef.current = null;
      const next = pendingWindowRef.current;
      pendingWindowRef.current = null;
      if (next) setChartWindow(next);
    });
  }, [chartWindow]);

  useEffect(() => () => {
    if (redrawFrameRef.current !== null) window.cancelAnimationFrame(redrawFrameRef.current);
  }, []);

  // Reset window when candle count changes
  useEffect(() => {
    setChartWindow((prev) => clampChartWindow(prev, candles.length));
  }, [candles.length]);

  // Visible candles based on window
  const visibleCandles = useMemo(() => {
    return sliceChartWindow(candles, chartWindow);
  }, [candles, chartWindow]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.max(280, Math.floor(rect.width));
      const height = width < 480 ? 320 : 400;
      setSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };

    updateSize();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateSize);
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  // Compute plot bounds matching chartRenderer.computeChartViewport geometry
  const computePlotBounds = useCallback((): {
    plotLeft: number;
    plotTop: number;
    plotRight: number;
    plotBottom: number;
    plotWidth: number;
    plotHeight: number;
    minPrice: number;
    maxPrice: number;
  } | null => {
    const canvas = canvasRef.current;
    if (!canvas || visibleCandles.length === 0) return null;

    const safeW = Math.max(260, size.width);
    const safeH = Math.max(220, size.height);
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
  }, [size, visibleCandles, engineOutput]);

  // Render chart
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderChartCanvas(ctx, size.width, size.height, {
      candles: visibleCandles,
      engineOutput,
      symbol,
      timeframe,
      overlays,
      exportMode: false,
      crosshair,
    });
  }, [size, visibleCandles, engineOutput, symbol, timeframe, overlays, crosshair]);

  // Gesture handlers
  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      // Prevent page scroll and text selection
      e.preventDefault();

      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      activeTouchesRef.current.set(e.pointerId, { x, y });

      if (activeTouchesRef.current.size === 1) {
        // Single finger - potential pan or long press
        isDraggingRef.current = false;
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
            const cy = priceToY(candle.ohlc.close, bounds.minPrice, bounds.maxPrice, bounds.plotTop, bounds.plotHeight);
            setCrosshair({ ...candle, y: cy });
          }
        }, LONG_PRESS_MS);
        longPressTimerRef.current = timer;
      } else if (activeTouchesRef.current.size === 2) {
        // Two fingers - pinch zoom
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
    [candles, chartWindow, size, computePlotBounds],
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

      const previousTouch = activeTouchesRef.current.get(e.pointerId);
      activeTouchesRef.current.set(e.pointerId, { x, y });

      const bounds = computePlotBounds();
      if (!bounds) return;

      if (activeTouchesRef.current.size === 1) {
        if (previousTouch && !isDraggingRef.current && longPressTimerRef.current) {
          const dx = x - previousTouch.x;
          const dy = y - previousTouch.y;
          if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_THRESHOLD) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
            isDraggingRef.current = true;
          }
        }

        if (isDraggingRef.current && previousTouch) {
          const dx = x - previousTouch.x;
          // Dragging right (positive dx) shows later candles → start decreases
          queueWindowUpdate((prev) => panChartWindow(prev, candles.length, -dx, bounds.plotWidth));
        } else if (longPressTimerRef.current) {
          // Still potential long press - update crosshair preview position
          const candle = findCrosshairCandle(
            candles,
            x,
            bounds.plotLeft,
            bounds.plotWidth,
            chartWindow,
          );
          if (candle) {
            const cy = priceToY(candle.ohlc.close, bounds.minPrice, bounds.maxPrice, bounds.plotTop, bounds.plotHeight);
            setCrosshair({ ...candle, y: cy });
          }
        }
      } else if (activeTouchesRef.current.size === 2 && pinchStartRef.current) {
        // Pinch zoom
        const touches = Array.from(activeTouchesRef.current.values());
        const dist = getDistance(touches[0], touches[1]);
        const mid = getMidpoint(touches[0], touches[1]);
        const scale = dist / pinchStartRef.current.distance;
        const newCount = Math.round(pinchStartRef.current.count / Math.max(0.01, scale));
        const anchor = (mid.x - bounds.plotLeft) / bounds.plotWidth;
        queueWindowUpdate((prev) => zoomChartWindow(prev, candles.length, newCount, anchor));
      }
    },
    [candles.length, chartWindow, size, computePlotBounds],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      activeTouchesRef.current.delete(e.pointerId);

      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }

      if (activeTouchesRef.current.size === 0) {
        isDraggingRef.current = false;
        pinchStartRef.current = null;

        // Check for double tap to reset
        const now = Date.now();
        if (now - lastTapRef.current < DOUBLE_TAP_MS) {
          setChartWindow(latestChartWindow(candles.length));
          setCrosshair(null);
        }
        lastTapRef.current = now;

        // Hide crosshair on release unless it was explicitly set by long press
        if (!isDraggingRef.current) {
          setCrosshair(null);
        }
      } else if (activeTouchesRef.current.size === 1 && pinchStartRef.current) {
        // Went from 2 to 1 finger - reset pinch
        pinchStartRef.current = null;
      }
    },
    [candles.length],
  );

  const handlePointerLeave = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      activeTouchesRef.current.delete(e.pointerId);
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      if (activeTouchesRef.current.size === 0) {
        isDraggingRef.current = false;
        pinchStartRef.current = null;
        setCrosshair(null);
      }
    },
    [],
  );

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

      // Zoom centered on mouse position
      const anchor = (x - bounds.plotLeft) / bounds.plotWidth;
      const zoomFactor = e.deltaY > 0 ? 1.2 : 1 / 1.2;
      const newCount = Math.round(chartWindow.count * zoomFactor);

      setChartWindow((prev) => zoomChartWindow(prev, candles.length, newCount, anchor));
    },
    [candles.length, chartWindow.count, size, computePlotBounds],
  );

  // Mouse drag to pan (desktop)
  const [isMouseDown, setIsMouseDown] = useState(false);
  const lastMouseXRef = useRef<number>(0);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      setIsMouseDown(true);
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      lastMouseXRef.current = e.clientX - rect.left;
    },
    [],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      if (!isMouseDown) return;
      const canvas = canvasRef.current;
      if (!canvas) return;

      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const dx = x - lastMouseXRef.current;
      lastMouseXRef.current = x;

      const bounds = computePlotBounds();
      if (!bounds) return;
      setChartWindow((prev) => panChartWindow(prev, candles.length, -dx, bounds.plotWidth));
    },
    [candles.length, isMouseDown, size, computePlotBounds],
  );

  const handleMouseUp = useCallback(() => {
    setIsMouseDown(false);
  }, []);

  const handleMouseLeave = useCallback(() => {
    setIsMouseDown(false);
  }, []);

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

  // Window preset buttons
  const setWindowPreset = (count: number) => {
    setChartWindow((prev) => clampChartWindow({ ...prev, count }, candles.length));
    setCrosshair(null);
  };

  const trend = engineOutput?.trend ?? 'range';
  const hasAnalysis = engineOutput !== null;
  const trendClass =
    trend === 'bullish' ? 'pill pill-bull' : trend === 'bearish' ? 'pill pill-bear' : 'pill';

  return (
    <div className="status-box">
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
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseLeave}
          style={{ touchAction: 'none' }}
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
