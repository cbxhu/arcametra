import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EngineOutput, ScreenshotAnalysisResponse } from '../lib/api';
import { uploadScreenshot, ApiError } from '../lib/api';
import {
  createCalibration,
  detectDecimals,
  isValidCalibration,
  priceToY,
  formatPrice,
  type PriceCalibration,
} from '../lib/priceMapping.js';

const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_MB = 8;

/** Maximum number of marker items to draw on the screenshot. */
const MAX_MARKERS = 6;

/** Label text for each marker kind. */
function markerLabel(kind: string, price: number, decimals?: number): string {
  const k = (kind ?? '').toLowerCase();
  const priceStr = formatPrice(price, decimals);
  if (k.includes('fvg') || k.includes('fair')) return `FVG ${priceStr}`;
  if (k.includes('ob') || k.includes('order')) return `OB ${priceStr}`;
  if (k.includes('breaker')) return `Breaker ${priceStr}`;
  if (k.includes('eqh') || k.includes('equal high')) return `EqH ${priceStr}`;
  if (k.includes('eql') || k.includes('equal low')) return `EqL ${priceStr}`;
  if (k.includes('sweep')) return `Sweep ${priceStr}`;
  if (k.includes('bos') || k.includes('break of')) return `BOS ${priceStr}`;
  if (k.includes('choch') || k.includes('change of')) return `CHoCH ${priceStr}`;
  if (k.includes('eq') || k.includes('equilibrium')) return `Eq ${priceStr}`;
  if (k.includes('premium')) return `Premium ${priceStr}`;
  if (k.includes('discount')) return `Discount ${priceStr}`;
  if (k.includes('session') || k.includes('pdh') || k.includes('pdl')) return `Session ${priceStr}`;
  if (k.includes('pd_array')) return `PD Array ${priceStr}`;
  return `Level ${priceStr}`;
}

/** One-line meaning for each marker kind. */
function markerMeaning(kind: string): string {
  const k = (kind ?? '').toLowerCase();
  if (k.includes('fvg') || k.includes('fair'))
    return 'Fair Value Gap — unfilled imbalance, price may return.';
  if (k.includes('ob') || k.includes('order'))
    return 'Order Block — last opposing candle before impulsive move.';
  if (k.includes('breaker'))
    return 'Breaker — failed order block that flipped roles.';
  if (k.includes('eqh')) return 'Equal Highs — liquidity at prior swing high.';
  if (k.includes('eql')) return 'Equal Lows — liquidity at prior swing low.';
  if (k.includes('sweep')) return 'Liquidity Sweep — wick beyond level, close back inside.';
  if (k.includes('bos')) return 'Break of Structure — trend continuation.';
  if (k.includes('choch')) return 'Change of Character — potential trend reversal.';
  if (k.includes('eq') || k.includes('equilibrium'))
    return 'Equilibrium — 50% of the dealing range (premium/discount midpoint).';
  if (k.includes('premium')) return 'Premium — upper half of dealing range (look to sell).';
  if (k.includes('discount')) return 'Discount — lower half of dealing range (look to buy).';
  if (k.includes('session') || k.includes('pdh') || k.includes('pdl'))
    return 'Session Level — prior day/week high or low.';
  if (k.includes('pd_array')) return 'PD Array — premium/discount equilibrium zone.';
  return 'Technical level from ICT/SMC engine.';
}

interface ScreenshotAnalyzerProps {
  accessToken: string;
}

export function ScreenshotAnalyzer({ accessToken }: ScreenshotAnalyzerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageDims, setImageDims] = useState<{ width: number; height: number } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<ScreenshotAnalysisResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remainingQuota, setRemainingQuota] = useState<{
    used: number;
    limit: number | null;
    remaining: number | null;
  } | null>(null);

  // Calibration state
  const [calibration, setCalibration] = useState<PriceCalibration | null>(null);
  const [calPoint1, setCalPoint1] = useState<{ y: number; price: string } | null>(null);
  const [calPoint2, setCalPoint2] = useState<{ y: number; price: string } | null>(null);
  const [logScale, setLogScale] = useState(false);

  // User-editable symbol and timeframe (prefilled from vision, user can override)
  const [userSymbol, setUserSymbol] = useState<string>('');
  const [userTimeframe, setUserTimeframe] = useState<string>('');

  // Decimal places detected from axis prices (calibration + extracted levels)
  const [axisDecimals, setAxisDecimals] = useState<number | null>(null);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const selected = e.target.files?.[0] ?? null;
      setError(null);
      setResult(null);
      setFile(null);
      setPreviewUrl(null);
      setImageDims(null);
      setCalibration(null);
      setCalPoint1(null);
      setCalPoint2(null);

      if (!selected) return;

      if (!ACCEPTED_IMAGE_TYPES.includes(selected.type)) {
        setError('Please upload a PNG, JPEG, or WebP image.');
        return;
      }

      if (selected.size > MAX_IMAGE_MB * 1024 * 1024) {
        setError(`Image must be smaller than ${MAX_IMAGE_MB} MB.`);
        return;
      }

      setFile(selected);
      const url = URL.createObjectURL(selected);
      setPreviewUrl(url);

      // Read image dimensions for calibration coordinate mapping
      const img = new Image();
      img.onload = () => setImageDims({ width: img.naturalWidth, height: img.naturalHeight });
      img.src = url;
    },
    [],
  );

  const handleUpload = useCallback(async () => {
    if (!file) return;
    setUploading(true);
    setError(null);
    setResult(null);

    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = reader.result as string;
          resolve(dataUrl.split(',')[1]);
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });

      const res = await uploadScreenshot(accessToken, base64, file.type);

      setResult(res);
      if (res.quota) {
        setRemainingQuota({
          used: res.quota.used ?? 0,
          limit: res.quota.limit ?? null,
          remaining: res.quota.remaining ?? null,
        });
      }
      // Reset calibration for new analysis
      setCalibration(null);
      setCalPoint1(null);
      setCalPoint2(null);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 402) {
          setError('Payment required: upgrade your plan to continue analyzing screenshots.');
        } else if (err.status === 429) {
          setError('Rate limited: please wait a moment before analyzing another screenshot.');
        } else if (err.status === 403) {
          setError('Monthly analysis quota reached. Upgrade to Pro or Max for more analyses.');
        } else {
          setError(err.message || 'Screenshot analysis failed');
        }
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Screenshot analysis failed');
      }
    } finally {
      setUploading(false);
    }
  }, [accessToken, file]);

  const isValidEngineOutput = useCallback(
    (value: unknown): value is EngineOutput => {
      if (!value || typeof value !== 'object') return false;
      const obj = value as Record<string, unknown>;
      return (
        typeof obj.symbol === 'string' &&
        typeof obj.timeframe === 'string' &&
        typeof obj.trend === 'string' &&
        Array.isArray(obj.levels) &&
        Array.isArray(obj.zones) &&
        Array.isArray(obj.liquidity) &&
        Array.isArray(obj.structure) &&
        Array.isArray(obj.setups)
      );
    },
    [],
  );

  const engineOutput = useMemo<EngineOutput | null>(() => {
    if (!result?.analysis?.result_json) return null;
    if (!isValidEngineOutput(result.analysis.result_json)) return null;
    return result.analysis.result_json;
  }, [result, isValidEngineOutput]);

  // Initialize user-editable symbol/timeframe from vision result when analysis arrives
  useEffect(() => {
    if (!result) return;
    setUserSymbol(result.analysis.symbol ?? '');
    setUserTimeframe(result.analysis.timeframe ?? '');
    // Detect decimals from extracted price levels
    const prices: number[] = [];
    if (result.extractedLevels.recentHigh != null) prices.push(result.extractedLevels.recentHigh);
    if (result.extractedLevels.recentLow != null) prices.push(result.extractedLevels.recentLow);
    if (result.extractedLevels.currentPrice != null) prices.push(result.extractedLevels.currentPrice);
    if (prices.length > 0) {
      const d = detectDecimals(prices);
      if (d > 0) setAxisDecimals(d);
    }
  }, [result]);

  /** Kinds that need a readable time axis and cannot be positioned from a screenshot alone. */
  const SESSION_KINDS = ['session_level', 'pd_array'];

  /** Select at most MAX_MARKERS items: zones (boxes) and key levels (lines). */
  const selectedMarkers = useMemo<{
    kind: string;
    price: number;
    top?: number;   // zone top edge (for box drawing)
    bottom?: number; // zone bottom edge (for box drawing)
    meaning: string;
    isSetup: boolean;
    isZone: boolean;
  }[]>(() => {
    if (!engineOutput || !result) return [];

    const items: {
      kind: string;
      price: number;
      top?: number;
      bottom?: number;
      meaning: string;
      isSetup: boolean;
      isZone: boolean;
    }[] = [];

    const currentPrice = result.extractedLevels.currentPrice ?? 0;

    // Add zones as boxes (top+bottom edges), sorted by distance from current price.
    // Skip session-level zones: they need a readable time axis which a screenshot
    // price-axis calibration cannot provide.
    const zones = (engineOutput.zones ?? [])
      .filter((z) => {
        if (!z || !Number.isFinite(z.top) || !Number.isFinite(z.bottom) || z.top <= z.bottom) return false;
        const k = (z.type ?? '').toLowerCase();
        if (SESSION_KINDS.includes(k)) return false;
        return true;
      })
      .map((z) => ({ z, mid: (z.top! + z.bottom!) / 2 }))
      .sort((a, b) => Math.abs(a.mid - currentPrice) - Math.abs(b.mid - currentPrice));

    for (const { z } of zones) {
      if (!z) continue;
      items.push({
        kind: z.type ?? 'Zone',
        price: (z.top! + z.bottom!) / 2,
        top: z.top,
        bottom: z.bottom,
        meaning: markerMeaning(z.type ?? 'zone'),
        isSetup: false,
        isZone: true,
      });
    }

    // Add key levels as lines, sorted by distance from current price
    const levels = (engineOutput.levels ?? [])
      .filter((l) => l && Number.isFinite(l.price))
      .sort((a, b) => Math.abs(a.price! - currentPrice) - Math.abs(b.price! - currentPrice));

    for (const l of levels) {
      if (!l) continue;
      const k = (l.type ?? '').toLowerCase();
      if (SESSION_KINDS.includes(k)) continue;
      items.push({
        kind: l.type ?? 'Level',
        price: l.price!,
        meaning: markerMeaning(l.type ?? 'level'),
        isSetup: false,
        isZone: false,
      });
    }

    // Deduplicate by price (within 0.1%) and cap at MAX_MARKERS
    const deduped: typeof items = [];
    for (const item of items) {
      const exists = deduped.some((d) => Math.abs(d.price - item.price) / item.price < 0.001);
      if (!exists) deduped.push(item);
    }

    return deduped.slice(0, MAX_MARKERS);
  }, [engineOutput, result?.extractedLevels.currentPrice]);

  /** Count of session items skipped due to no readable time axis. */
  const skippedSessionCount = useMemo(() => {
    if (!engineOutput) return 0;
    let count = 0;
    for (const z of engineOutput.zones ?? []) {
      const k = (z?.type ?? '').toLowerCase();
      if (SESSION_KINDS.includes(k)) count++;
    }
    for (const l of engineOutput.levels ?? []) {
      const k = (l?.type ?? '').toLowerCase();
      if (SESSION_KINDS.includes(k)) count++;
    }
    return count;
  }, [engineOutput]);

  const handleCalPointClick = useCallback(
    (e: React.MouseEvent, pointNum: 1 | 2) => {
      if (!imageDims || !previewUrl) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      // Normalize Y to 0-100% of image height
      const yPct = (y / rect.height) * 100;

      if (pointNum === 1) {
        setCalPoint1({ y: yPct, price: '' });
      } else {
        setCalPoint2({ y: yPct, price: '' });
      }
    },
    [imageDims, previewUrl],
  );

  const handleCalPriceChange = useCallback(
    (pointNum: 1 | 2, value: string) => {
      if (pointNum === 1) {
        setCalPoint1((prev) => (prev ? { ...prev, price: value } : null));
      } else {
        setCalPoint2((prev) => (prev ? { ...prev, price: value } : null));
      }
    },
    [],
  );

  const handleApplyCalibration = useCallback(() => {
    if (!calPoint1 || !calPoint2) return;
    const p1 = Number(calPoint1.price);
    const p2 = Number(calPoint2.price);
    const c = createCalibration(calPoint1.y, p1, calPoint2.y, p2, logScale);
    if (c) {
      setCalibration(c);
      // Detect decimal places from calibration prices (axis labels)
      const calPrices = [p1, p2].filter((p) => Number.isFinite(p) && p > 0);
      if (calPrices.length === 2) {
        const d = detectDecimals(calPrices);
        if (d > 0) setAxisDecimals(d);
      }
    } else {
      setError('Invalid calibration: check that both Y positions and prices are different and valid.');
    }
  }, [calPoint1, calPoint2, logScale]);

  const handleReset = useCallback(() => {
    setFile(null);
    setPreviewUrl(null);
    setImageDims(null);
    setResult(null);
    setError(null);
    setCalibration(null);
    setCalPoint1(null);
    setCalPoint2(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const handleExportPng = useCallback(() => {
    if (!previewUrl || !imageDims) return;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = imageDims.width;
      canvas.height = imageDims.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Draw the image
      ctx.drawImage(img, 0, 0);

      // Draw calibration-based markers
      if (calibration) {
        ctx.font = '14px sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#ffffff';

        const yForPrice = (price: number): number => {
          const r = priceToY(price, calibration);
          // Convert 0-100% to canvas pixels (Y=0 is top)
          return (r.value / 100) * imageDims.height;
        };

        // Draw markers
        for (const m of selectedMarkers) {
          const y = yForPrice(m.price);
          const label = markerLabel(m.kind, m.price, axisDecimals ?? undefined);

          // Draw marker: zones as price boxes, levels as thin lines
          const yTop = m.top != null ? (priceToY(m.top, calibration).value / 100) * imageDims.height : y;
          const yBottom = m.bottom != null ? (priceToY(m.bottom, calibration).value / 100) * imageDims.height : y;

          if (m.isZone && m.top != null && m.bottom != null) {
            // Draw zone box: semi-transparent fill with border
            const boxHeight = Math.abs(yBottom - yTop);
            const boxTop = Math.min(yTop, yBottom);
            ctx.fillStyle = m.kind.toLowerCase().includes('fvg') ? 'rgba(34, 197, 94, 0.15)'
              : m.kind.toLowerCase().includes('ob') ? 'rgba(249, 115, 22, 0.15)'
              : m.kind.toLowerCase().includes('breaker') ? 'rgba(59, 130, 246, 0.15)'
              : 'rgba(148, 163, 184, 0.15)';
            ctx.strokeStyle = m.kind.toLowerCase().includes('fvg') ? '#22c55e'
              : m.kind.toLowerCase().includes('ob') ? '#f97316'
              : m.kind.toLowerCase().includes('breaker') ? '#3b82f6'
              : '#94a3b8';
            ctx.fillRect(0, boxTop, imageDims.width, boxHeight);
            ctx.lineWidth = 2;
            ctx.strokeRect(0, boxTop, imageDims.width, boxHeight);
            ctx.lineWidth = 1;
          } else {
            // Draw level line
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(imageDims.width, y);
            ctx.strokeStyle = '#64748b';
            ctx.setLineDash([4, 4]);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          // Draw label at left edge
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, y - 10, ctx.measureText(label).width + 8, 20);
          ctx.fillStyle = '#000000';
          ctx.fillText(label, 4, y + 5);
        }

        // Draw legend at bottom
        const legendY = imageDims.height - 40;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
        ctx.fillRect(0, legendY, imageDims.width, 40);
        ctx.fillStyle = '#ffffff';
        ctx.font = '12px sans-serif';
        ctx.fillText('Markers: ' + selectedMarkers.map(m => markerLabel(m.kind, m.price, axisDecimals ?? undefined)).join(', '), 10, legendY + 20);
      }

      // Download
      const link = document.createElement('a');
      link.download = `arcametra-annotated-${Date.now()}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    };
    img.src = previewUrl;
  }, [previewUrl, imageDims, calibration, selectedMarkers]);

  // Build the marker list for display
  const markerList = useMemo(() => {
    return selectedMarkers.map((m, i) => ({
      ...m,
      label: markerLabel(m.kind, m.price, axisDecimals ?? undefined),
      meaning: markerMeaning(m.kind),
    }));
  }, [selectedMarkers, axisDecimals]);

  return (
    <section className="card stack">
      <div className="row-between">
        <div>
          <h2 className="section-title">Chart Screenshot Analysis</h2>
          <p className="muted-sm">
            Upload a screenshot of any trading chart (crypto, gold, forex,
            stocks, indices), calibrate the price axis, and ICT/SMC levels are
            drawn directly on your image.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={handleReset}
          disabled={uploading}
        >
          {uploading ? 'Working...' : 'Reset'}
        </button>
      </div>

      <div className="status-box">
        <h3 className="section-title">1. Upload Chart Screenshot</h3>
        <div className="upload-area">
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_IMAGE_TYPES.join(',')}
            onChange={handleFileChange}
            hidden
          />
          <button
            type="button"
            className="btn"
            onClick={() => void fileInputRef.current?.click()}
            disabled={uploading}
          >
            {file ? 'Change image' : 'Choose screenshot'}
          </button>
          {file && (
            <div className="file-box">
              <span className="file-name">{file.name}</span>
              <span className="file-size">
                {((file.size ?? 0) / 1024 / 1024).toFixed(2)} MB
              </span>
            </div>
          )}
          {error && <p className="error-text">{error}</p>}
          <button
            type="button"
            className="btn btn-sm"
            disabled={uploading || !file || uploading}
            onClick={handleUpload}
          >
            {uploading ? 'Analyzing...' : 'Analyze with ICT/SMC'}
          </button>
        </div>
      </div>

      {result && (
        <div className="status-box">
          <h3 className="section-title">2. Extracted from Screenshot</h3>
          <div className="status-row">
            <span>Symbol</span>
            <input
              type="text"
              value={userSymbol}
              onChange={(e) => setUserSymbol(e.target.value.toUpperCase())}
              className="w-32 px-2 py-1.5 rounded border text-sm font-mono"
              placeholder="e.g. XAUUSD"
            />
            {userSymbol === 'unknown' || userSymbol === '' && (
              <span className="text-xs text-amber-400 ml-2">⚠️ Type the symbol if not detected</span>
            )}
          </div>
          <div className="status-row">
            <span>Timeframe</span>
            <input
              type="text"
              value={userTimeframe}
              onChange={(e) => setUserTimeframe(e.target.value)}
              className="w-24 px-2 py-1.5 rounded border text-sm font-mono"
              placeholder="e.g. 15m"
            />
          </div>
          <div className="status-row">
            <span>Trend</span>
            <strong>{result.extractedLevels.trend}</strong>
          </div>
          {result.extractedLevels.recentHigh != null && (
            <div className="status-row">
              <span>Recent High</span>
              <strong>{formatPrice(result.extractedLevels.recentHigh, axisDecimals ?? undefined)}</strong>
            </div>
          )}
          {result.extractedLevels.recentLow != null && (
            <div className="status-row">
              <span>Recent Low</span>
              <strong>{formatPrice(result.extractedLevels.recentLow, axisDecimals ?? undefined)}</strong>
            </div>
          )}
          {result.extractedLevels.currentPrice != null && (
            <div className="status-row">
              <span>Current Price</span>
              <strong>{formatPrice(result.extractedLevels.currentPrice, axisDecimals ?? undefined)}</strong>
            </div>
          )}
          {remainingQuota && (
            <div className="status-row">
              <span>Quota Remaining</span>
              <strong>
                {remainingQuota.limit === null ? '∞' : remainingQuota.remaining ?? 0}
                {remainingQuota.limit !== null ? ` / ${remainingQuota.limit}` : ''}
              </strong>
            </div>
          )}
          <p className="muted-sm">{result.disclaimer}</p>
        </div>
      )}

      {result && engineOutput && previewUrl && imageDims ? (
        <div className="status-box">
          <h3 className="section-title">3. Calibrate Price Axis</h3>
          <p className="muted-sm text-sm mb-4">
            Tap two points on the right-hand price axis of the image, then type
            the price at each point. This calibrates the drawing so markers
            appear at the correct price levels.
          </p>

          {/* Image with calibration overlay */}
          <div
            className="relative max-w-full"
            style={{ maxWidth: 900 }}
          >
            <img
              src={previewUrl}
              alt="Chart screenshot"
              className="max-w-full h-auto block w-full"
              onClick={(e) => {
                if (!calPoint1) {
                  handleCalPointClick(e, 1);
                } else if (!calPoint2) {
                  handleCalPointClick(e, 2);
                }
              }}
            />
            {(!calPoint1 || !calPoint2) && (
              <div
                className="absolute inset-0 bg-black/20 flex items-center justify-center pointer-events-none"
              >
                <div className="bg-white/90 p-4 rounded-xl shadow-lg border border-border">
                  <p className="text-sm font-medium mb-3">
                    Tap {calPoint1 ? 'point 2' : 'point 1'} on the price axis,
                    then enter its price below.
                  </p>
                  <div className="space-y-3">
                    {[1, 2].map((n) => {
                      const point = n === 1 ? calPoint1 : calPoint2;
                      return (
                        <div key={n} className="space-y-1">
                          <label className="block text-xs text-muted">
                            Point {n} ({point ? 'Y set' : 'Not tapped'})
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="Price at this point"
                            value={point?.price ?? ''}
                            disabled={!point}
                            onChange={(e) =>
                              handleCalPriceChange(n as 1 | 2, e.target.value)
                            }
                            className="w-32 px-2 py-1.5 rounded border text-sm ${!point ? 'opacity-50' : ''}"
                          />
                        </div>
                      );
                    })}
                    <label className="block text-xs text-muted mt-3 mb-1">
                      <input
                        type="checkbox"
                        checked={logScale}
                        onChange={(e) => setLogScale(e.target.checked)}
                        className="mr-2"
                      />
                      Logarithmic price scale
                    </label>
                    <div className="mt-4 flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setCalPoint1(null);
                          setCalPoint2(null);
                        }}
                        className="px-3 py-1.5 rounded border border-border text-sm hover:bg-surface/50"
                      >
                        Clear points
                      </button>
                      {calPoint1 && calPoint2 && calPoint1.price && calPoint2.price ? (
                        <button
                          type="button"
                          onClick={handleApplyCalibration}
                          className="px-3 py-1.5 rounded bg-accent text-slate-900 text-sm font-semibold hover:bg-accent/90"
                        >
                          Apply Calibration
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!calPoint1 || !calPoint2 || !calPoint1.price || !calPoint2.price}
                          className="px-3 py-1.5 rounded bg-surface border border-border text-sm disabled:opacity-50"
                        >
                          Apply Calibration
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {calibration ? (
            <>
              <div className="mt-4 flex items-center gap-4">
                <button
                  type="button"
                  onClick={handleExportPng}
                  className="btn"
                  disabled={!previewUrl}
                >
                  📥 Download Annotated PNG
                </button>
                <span className="text-xs text-muted">
                  {selectedMarkers.length} marker(s) drawn
                </span>
              </div>

              <h4 className="section-title mt-6 mb-2">Markers on Image</h4>
              <p className="muted-sm text-sm mb-3">
                At most {MAX_MARKERS} items are drawn: zones as price boxes
                (top/bottom edges), then key levels as horizontal lines.
                Labels use the decimal places detected from your axis calibration.
              </p>

              <div className="overflow-x-auto border border-border rounded-xl bg-surface">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left border-b border-border/50">
                      <th className="px-3 py-2 text-muted font-semibold">Label</th>
                      <th className="px-3 py-2 text-muted font-semibold">Price</th>
                      <th className="px-3 py-2 text-muted font-semibold">Meaning</th>
                    </tr>
                  </thead>
                  <tbody>
                    {markerList.map((m, i) => (
                      <tr key={i} className="border-b border-border/50 hover:bg-surface/50">
                        <td className="px-3 py-2 font-mono text-text">
                          {m.label}
                        </td>
                        <td className="px-3 py-2 font-mono text-text">
                          {formatPrice(m.price, axisDecimals ?? undefined)}
                        </td>
                        <td className="px-3 py-2 text-muted">{m.meaning}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {calibration && markerList.length === 0 && (
                <div className="mt-4 p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl">
                  <p className="text-sm text-amber-400">
                    No zones, levels, or setups found in the engine output. The
                    chart image is shown above without overlay markers.
                  </p>
                </div>
              )}
              {skippedSessionCount > 0 && (
                <div className="mt-4 p-4 bg-slate-500/10 border border-slate-500/20 rounded-xl">
                  <p className="text-sm text-slate-300 font-semibold">
                    ⏭️ {skippedSessionCount} session item(s) skipped
                  </p>
                  <p className="text-sm text-slate-300/80 mt-1">
                    Session-based items (Asia/London/New York, Silver Bullet)
                    need a readable time axis. The screenshot only provides price
                    axis calibration, so these items were not drawn.
                  </p>
                </div>
              )}
            </>
          ) : !calibration && !calPoint1 && !calPoint2 && (
            <div className="mt-4 p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl">
              <p className="text-sm text-amber-400 font-semibold">
                Calibration required
              </p>
              <p className="text-sm text-amber-300/80 mt-1">
                Tap two points on the price axis above to calibrate and draw
                ICT/SMC markers on your screenshot.
              </p>
            </div>
          )}
        </div>
      ) : null}

      {result && !engineOutput && (
        <div className="status-box p-8 text-center">
          <p className="text-red-400 font-semibold mb-2">Could not read this chart</p>
          <p className="muted-sm">
            The vision model could not extract price levels from the screenshot.
            Please try a clearer chart image with visible price labels.
          </p>
        </div>
      )}

      <p className="mt-4 text-xs text-muted text-center">
        {result ? result.disclaimer : ''}
      </p>
    </section>
  );
}
