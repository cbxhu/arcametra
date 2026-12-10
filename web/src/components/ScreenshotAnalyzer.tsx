import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EngineOutput, ScreenshotAnalysisResponse } from '../lib/api';
import { uploadScreenshot, ApiError } from '../lib/api';
import {
  createCalibration,
  detectDecimals,
  fitAxis,
  formatPrice,
  isValidCalibration,
  parsePriceFromText,
  priceToY,
  type AxisFit,
  type OcrAxisLabel,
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

type OcrStatus = 'idle' | 'reading' | 'done' | 'failed';
type CalStep = 'none' | 'top' | 'bottom' | 'done';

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

  // OCR / automatic calibration state
  const [ocrStatus, setOcrStatus] = useState<OcrStatus>('idle');
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrWords, setOcrWords] = useState<OcrAxisLabel[]>([]);
  const [axisFit, setAxisFit] = useState<AxisFit | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [autoCalibrated, setAutoCalibrated] = useState(false);

  // Manual calibration fallback state
  const [calStep, setCalStep] = useState<CalStep>('none');
  const [tapPoints, setTapPoints] = useState<{ y: number; price: string }[]>([]);
  const [logScale, setLogScale] = useState(false);
  const [showMoreOptions, setShowMoreOptions] = useState(false);

  // User-editable symbol and timeframe (prefilled from vision, user can override)
  const [userSymbol, setUserSymbol] = useState<string>('');
  const [userTimeframe, setUserTimeframe] = useState<string>('');

  // Decimal places detected from axis prices (calibration + extracted levels)
  const [axisDecimals, setAxisDecimals] = useState<number | null>(null);

  // OCR worker (lazy, created only when needed)
  const ocrWorkerRef = useRef<Worker | null>(null);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const selected = e.target.files?.[0] ?? null;
      setError(null);
      setResult(null);
      setFile(null);
      setPreviewUrl(null);
      setImageDims(null);
      setOcrStatus('idle');
      setOcrError(null);
      setOcrWords([]);
      setAxisFit(null);
      setShowConfirm(false);
      setAutoCalibrated(false);
      setCalStep('none');
      setTapPoints([]);
      setCalibrationState(null);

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

      // Read image dimensions
      const img = new Image();
      img.onload = () => setImageDims({ width: img.naturalWidth, height: img.naturalHeight });
      img.src = url;
    },
    [],
  );

  // Internal calibration state (set by OCR fit or manual)
  const [calibration, setCalibrationState] = useState<PriceCalibration | null>(null);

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
      setCalibrationState(null);
      setOcrStatus('idle');
      setOcrError(null);
      setOcrWords([]);
      setAxisFit(null);
      setShowConfirm(false);
      setAutoCalibrated(false);
      setCalStep('none');
      setTapPoints([]);

      // Start automatic OCR calibration once we have image dimensions
      if (imageDims && previewUrl) {
        void startOcrCalibration(previewUrl, imageDims);
      }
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
  }, [accessToken, file, imageDims, previewUrl]);

  /** Start OCR on the uploaded image to read the price axis. */
  const startOcrCalibration = useCallback(
    async (imageUrl: string, dims: { width: number; height: number }) => {
      setOcrStatus('reading');
      setOcrError(null);

      try {
        const img = await loadImage(imageUrl);

        // Build crop URLs (data URLs) in the main thread to avoid transferring
        // large ImageData objects to the worker (tesseract.js can't read them).
        const cropUrls: string[] = [];
        const w = dims.width;
        const h = dims.height;

        const crops: { srcX: number; cropW: number }[] = [
          { srcX: Math.floor(w * 0.75), cropW: Math.floor(w * 0.25) },
          { srcX: 0, cropW: Math.floor(w * 0.25) },
        ];
        for (const { srcX, cropW } of crops) {
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(cropW, 1);
          canvas.height = Math.max(h, 1);
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Cannot create canvas context');
          ctx.drawImage(img, srcX, 0, cropW, h, 0, 0, cropW, h);
          const dataUrl = canvas.toDataURL('image/png');
          cropUrls.push(dataUrl);
        }

        // Lazily create the OCR worker (tesseract.js is not in the main bundle)
        if (!ocrWorkerRef.current) {
          ocrWorkerRef.current = new Worker(
            new URL('../workers/ocrWorker.ts', import.meta.url),
            { type: 'module' },
          );
        }

        const worker = ocrWorkerRef.current!;
        const words = await new Promise<{ text: string; cy: number }[]>((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('OCR timed out')), 60000);
          worker.onmessage = (e: MessageEvent) => {
            clearTimeout(timeout);
            if (e.data.type === 'RESULT') {
              resolve(e.data.words);
            } else if (e.data.type === 'ERROR') {
              reject(new Error(e.data.message || 'OCR failed'));
            }
          };
          worker.onerror = (e) => {
            clearTimeout(timeout);
            reject(new Error(`Worker error: ${e.message}`));
          };
          worker.postMessage({ type: 'OCR', imageUrls: cropUrls });
        });

        // Convert OCR words to axis labels (parse prices)
        const labels: OcrAxisLabel[] = [];
        for (const w of words) {
          const price = parsePriceFromText(w.text);
          if (price) {
            labels.push({ price, y: w.cy, text: w.text });
          }
        }

        setOcrWords(labels);

        if (labels.length >= 4) {
          const fit = fitAxis(labels);
          if (fit) {
            setAxisFit(fit);
            setCalibrationState(fit.calibration);
            // Detect decimals from fitted prices
            const d = detectDecimals([fit.minPrice, fit.maxPrice]);
            if (d > 0) setAxisDecimals(d);
            setOcrStatus('done');
            // Show confirmation (auto-draw if excellent fit)
            setShowConfirm(true);
            if (fit.rSquared > 0.9999) {
              setAutoCalibrated(true);
            }
          } else {
            setOcrStatus('done');
            setShowConfirm(false);
          }
        } else {
          setOcrStatus('done');
          setShowConfirm(false);
        }
      } catch (err) {
        setOcrStatus('failed');
        setOcrError(err instanceof Error ? err.message : 'OCR failed');
      }
    },
    [],
  );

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
    // Detect decimals from extracted price levels (fallback if OCR doesn't run)
    const prices: number[] = [];
    if (result.extractedLevels.recentHigh != null) prices.push(result.extractedLevels.recentHigh);
    if (result.extractedLevels.recentLow != null) prices.push(result.extractedLevels.recentLow);
    if (result.extractedLevels.currentPrice != null) prices.push(result.extractedLevels.currentPrice);
    if (prices.length > 0 && !axisDecimals) {
      const d = detectDecimals(prices);
      if (d > 0) setAxisDecimals(d);
    }
  }, [result, axisDecimals]);

  /** Kinds that need a readable time axis and cannot be positioned from a screenshot alone. */
  const SESSION_KINDS = ['session_level', 'pd_array'];

  /** Select at most MAX_MARKERS items: zones (boxes) and key levels (lines). */
  const selectedMarkers = useMemo<{
    kind: string;
    price: number;
    top?: number;
    bottom?: number;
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

    const deduped: typeof items = [];
    for (const item of items) {
      const exists = deduped.some((d) => Math.abs(d.price - item.price) / item.price < 0.001);
      if (!exists) deduped.push(item);
    }

    return deduped.slice(0, MAX_MARKERS);
  }, [engineOutput, result?.extractedLevels.currentPrice]);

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

  /** Whether we have an active calibration (OCR fit confirmed or manual). */
  const hasCalibration = !!calibration;

  /** Handle confirmation: user says "Yes, draw" */
  const handleConfirmYes = useCallback(() => {
    if (axisFit) {
      setAutoCalibrated(true);
    }
    setShowConfirm(false);
  }, [axisFit]);

  /** Handle confirmation: user says "Fix" -> go to manual calibration */
  const handleConfirmFix = useCallback(() => {
    setShowConfirm(false);
    setCalStep('top');
    setTapPoints([]);
  }, []);

  /** Handle manual tap on image for calibration */
  const handleImageTap = useCallback(
    (e: React.MouseEvent) => {
      if (!imageDims || !previewUrl) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const yPct = (y / rect.height) * 100;

      if (calStep === 'top') {
        setTapPoints([{ y: yPct, price: '' }]);
        setCalStep('bottom');
      } else if (calStep === 'bottom') {
        setTapPoints([tapPoints[0], { y: yPct, price: '' }]);
        setCalStep('done');
      }
    },
    [imageDims, previewUrl, calStep, tapPoints],
  );

  /** Handle price input during manual calibration */
  const handleCalPriceChange = useCallback(
    (index: number, value: string) => {
      setTapPoints((prev) => {
        const next = [...prev];
        next[index] = { ...next[index], price: value };
        return next;
      });
    },
    [],
  );

  /** Apply manual calibration */
  const handleApplyManualCalibration = useCallback(() => {
    const pts = tapPoints.filter((p) => Number.isFinite(Number(p.price)) && Number(p.price) > 0);
    if (pts.length < 2) return;
    const p1 = Number(pts[0].price);
    const p2 = Number(pts[1].price);
    const c = createCalibration(pts[0].y, p1, pts[1].y, p2, logScale);
    if (c) {
      setCalibrationState(c);
      setAutoCalibrated(true);
      const d = detectDecimals([p1, p2]);
      if (d > 0) setAxisDecimals(d);
      setCalStep('done');
    } else {
      setError('Invalid calibration: check that both Y positions and prices are different and valid.');
    }
  }, [tapPoints, logScale]);

  const handleReset = useCallback(() => {
    setFile(null);
    setPreviewUrl(null);
    setImageDims(null);
    setResult(null);
    setError(null);
    setCalibrationState(null);
    setOcrStatus('idle');
    setOcrError(null);
    setOcrWords([]);
    setAxisFit(null);
    setShowConfirm(false);
    setAutoCalibrated(false);
    setCalStep('none');
    setTapPoints([]);
    setUserSymbol('');
    setUserTimeframe('');
    setAxisDecimals(null);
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

      ctx.drawImage(img, 0, 0);

      if (calibration) {
        ctx.font = '14px sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#ffffff';

        const yForPrice = (price: number): number => {
          const r = priceToY(price, calibration);
          return (r.value / 100) * imageDims.height;
        };

        for (const m of selectedMarkers) {
          const y = yForPrice(m.price);
          const label = markerLabel(m.kind, m.price, axisDecimals ?? undefined);

          const yTop = m.top != null ? (priceToY(m.top, calibration).value / 100) * imageDims.height : y;
          const yBottom = m.bottom != null ? (priceToY(m.bottom, calibration).value / 100) * imageDims.height : y;

          if (m.isZone && m.top != null && m.bottom != null) {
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
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(imageDims.width, y);
            ctx.strokeStyle = '#64748b';
            ctx.setLineDash([4, 4]);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, y - 10, ctx.measureText(label).width + 8, 20);
          ctx.fillStyle = '#000000';
          ctx.fillText(label, 4, y + 5);
        }

        const legendY = imageDims.height - 40;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.8)';
        ctx.fillRect(0, legendY, imageDims.width, 40);
        ctx.fillStyle = '#ffffff';
        ctx.font = '12px sans-serif';
        ctx.fillText('Markers: ' + selectedMarkers.map(m => markerLabel(m.kind, m.price, axisDecimals ?? undefined)).join(', '), 10, legendY + 20);
      }

      const link = document.createElement('a');
      link.download = `arcametra-annotated-${Date.now()}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    };
    img.src = previewUrl;
  }, [previewUrl, imageDims, calibration, selectedMarkers]);

  const markerList = useMemo(() => {
    return selectedMarkers.map((m, i) => ({
      ...m,
      label: markerLabel(m.kind, m.price, axisDecimals ?? undefined),
      meaning: markerMeaning(m.kind),
    }));
  }, [selectedMarkers, axisDecimals]);

  // Determine what to show in section 3
  const showOcrReading = ocrStatus === 'reading';
  const showConfirmDialog = showConfirm && axisFit && !autoCalibrated;
  const showManualCalibration =
    result &&
    engineOutput &&
    previewUrl &&
    imageDims &&
    !hasCalibration &&
    !showConfirmDialog &&
    !showOcrReading &&
    ocrStatus === 'idle' || ocrStatus === 'done' || ocrStatus === 'failed';

  return (
    <section className="card stack">
      <div className="row-between">
        <div>
          <h2 className="section-title">Chart Screenshot Analysis</h2>
          <p className="muted-sm">
            Upload a screenshot of any trading chart (crypto, gold, forex,
            stocks, indices). The price scale is read automatically from the
            image and ICT/SMC levels are drawn directly on your screenshot.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={handleReset}
          disabled={uploading || ocrStatus === 'reading'}
        >
          {uploading || ocrStatus === 'reading' ? 'Working...' : 'Reset'}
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
            disabled={uploading || ocrStatus === 'reading'}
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
          {ocrError && <p className="error-text">Price-scale reading failed: {ocrError}</p>}
          <button
            type="button"
            className="btn btn-sm"
            disabled={uploading || !file || ocrStatus === 'reading'}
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
            {(!userSymbol || userSymbol === 'unknown') && (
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
          {/* OCR progress */}
          {showOcrReading && (
            <div className="mb-4 p-4 bg-slate-500/10 border border-slate-500/20 rounded-xl">
              <p className="text-sm text-slate-300 font-semibold mb-1">🔍 Reading price scale…</p>
              <p className="text-xs text-slate-400/80">
                OCR is scanning the image for axis labels. This runs locally in your browser.
              </p>
            </div>
          )}

          {/* OCR confirmation dialog */}
          {showConfirmDialog && axisFit && (
            <div className="mb-4 p-4 bg-accent/10 border border-accent/30 rounded-xl text-slate-900">
              <p className="text-sm font-semibold mb-2">
                We read the price scale:
                {' '}
                <span className="font-mono">
                  {formatPrice(axisFit.minPrice, axisDecimals ?? undefined)} to{' '}
                  {formatPrice(axisFit.maxPrice, axisDecimals ?? undefined)}
                </span>
                {' '}
                ({axisFit.labelCount} labels, {axisFit.method} fit).
              </p>
              <p className="text-xs text-slate-700 mb-4">Looks right?</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleConfirmYes}
                  className="flex-1 px-4 py-2 rounded bg-accent text-slate-900 font-semibold hover:bg-accent/90"
                >
                  Yes, draw
                </button>
                <button
                  type="button"
                  onClick={handleConfirmFix}
                  className="px-4 py-2 rounded bg-surface border border-border hover:bg-surface/50"
                >
                  Fix
                </button>
              </div>
            </div>
          )}

          {/* Auto-calibrated notice */}
          {autoCalibrated && calibration && (
            <div className="mb-4 p-3 bg-green-500/10 border border-green-500/20 rounded-xl">
              <p className="text-sm text-green-400 font-semibold mb-1">
                ✓ Price scale calibrated automatically.
              </p>
              <p className="text-xs text-green-300/80">
                Wrong? <span className="cursor-pointer text-green-300 underline decoration-green-500/50" onClick={() => { setCalStep('top'); setTapPoints([]); }}>Fix</span>
              </p>
            </div>
          )}

          {/* Image with markers drawn (if calibrated) */}
          <div
            className="relative max-w-full cursor-crosshair"
            style={{ maxWidth: 900 }}
            onClick={hasCalibration ? undefined : handleImageTap}
          >
            <img
              src={previewUrl}
              alt="Chart screenshot"
              className="max-w-full h-auto block w-full"
            />

            {/* Manual calibration tap overlay */}
            {showManualCalibration && calStep !== 'done' && (
              <div className="absolute inset-0 bg-black/30 flex items-center justify-center pointer-events-none">
                <div className="bg-white/95 p-5 rounded-xl shadow-lg border border-border max-w-sm">
                  <p className="text-sm font-semibold mb-3 text-slate-900">
                    Tap a price label on the scale:
                  </p>
                  <p className="text-xs text-slate-600 mb-4">
                    {calStep === 'top' ? 'Point 1 — near the TOP of the axis' : 'Point 2 — near the BOTTOM of the axis'}
                  </p>
                  <div className="space-y-3">
                    {tapPoints.map((p, i) => (
                      <div key={i} className="space-y-1">
                        <label className="block text-xs text-slate-500">Point {i + 1} price</label>
                        <input
                          type="number"
                          step="any"
                          placeholder="Price"
                          value={p.price}
                          disabled={i >= tapPoints.length - 1 && calStep !== 'bottom'}
                          autoFocus={i === tapPoints.length - 1}
                          onChange={(e) => handleCalPriceChange(i, e.target.value)}
                          className={`w-full px-2 py-1.5 rounded border text-sm ${p.price ? '' : 'bg-amber-50'} focus:ring-2 focus:ring-accent`}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 flex gap-2">
                    {tapPoints.length < 2 ? (
                      <button
                        type="button"
                        disabled={tapPoints[tapPoints.length - 1]?.price === ''}
                        className="flex-1 px-3 py-2 rounded bg-accent text-slate-900 font-semibold hover:bg-accent/90 disabled:opacity-50"
                        onClick={() => {
                          // Move to next step if both points have prices
                          if (tapPoints.length === 2 && tapPoints[0].price && tapPoints[1].price) {
                            handleApplyManualCalibration();
                          }
                        }}
                      >
                        {calStep === 'top' ? 'Next →' : 'Apply Calibration'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="flex-1 px-3 py-2 rounded bg-accent text-slate-900 font-semibold hover:bg-accent/90"
                        onClick={handleApplyManualCalibration}
                      >
                        Apply Calibration
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => { setCalStep('none'); setTapPoints([]); }}
                      className="px-3 py-2 rounded bg-surface border border-border text-sm hover:bg-surface/50"
                    >
                      Cancel
                    </button>
                  </div>
                  {showMoreOptions && (
                    <div className="mt-3 pt-3 border-t border-border/30">
                      <label className="block text-xs text-slate-500 flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={logScale}
                          onChange={(e) => setLogScale(e.target.checked)}
                          className="mr-2"
                        />
                        Logarithmic price scale
                      </label>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowMoreOptions((v) => !v)}
                    className="text-xs text-slate-400 hover:text-slate-600 underline mt-2"
                  >
                    More options
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Markers section (only after calibration) */}
          {hasCalibration && (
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
                Prices use the decimal places detected from your axis.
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
                        <td className="px-3 py-2 font-mono text-text">{m.label}</td>
                        <td className="px-3 py-2 font-mono text-text">
                          {formatPrice(m.price, axisDecimals ?? undefined)}
                        </td>
                        <td className="px-3 py-2 text-muted">{m.meaning}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {markerList.length === 0 && (
                <div className="mt-4 p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl">
                  <p className="text-sm text-amber-400">
                    No zones, levels, or setups found in the engine output.
                    The chart image is shown above without overlay markers.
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
          )}

          {/* Cannot calibrate at all */}
          {!hasCalibration && ocrStatus === 'done' && !showConfirmDialog && !showManualCalibration && (
            <div className="mt-4 p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl">
              <p className="text-sm text-amber-400 font-semibold">
                Could not calibrate price scale
              </p>
              <p className="text-sm text-amber-300/80 mt-1">
                The price axis labels could not be read clearly enough to draw
                markers. You can still view the extracted levels in the table
                above, or tap the image to manually calibrate.
              </p>
              <button
                type="button"
                onClick={() => { setCalStep('top'); setTapPoints([]); }}
                className="mt-3 px-3 py-2 rounded bg-accent text-slate-900 text-sm font-semibold hover:bg-accent/90"
              >
                Tap to calibrate manually
              </button>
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

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}
