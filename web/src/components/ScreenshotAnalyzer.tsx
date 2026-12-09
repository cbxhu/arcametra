import { useCallback, useMemo, useRef, useState } from 'react';
import type { EngineOutput, ScreenshotAnalysisResponse } from '../lib/api';
import { uploadScreenshot, ApiError } from '../lib/api';

const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_MB = 8;

interface ScreenshotAnalyzerProps {
  accessToken: string;
}

export function ScreenshotAnalyzer({ accessToken }: ScreenshotAnalyzerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<ScreenshotAnalysisResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remainingQuota, setRemainingQuota] = useState<{ used: number; limit: number | null; remaining: number | null } | null>(null);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const selected = e.target.files?.[0] ?? null;
      setError(null);
      setResult(null);
      setFile(null);
      setPreviewUrl(null);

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
      setPreviewUrl(URL.createObjectURL(selected));
    },
    [],
  );

  const handleUpload = useCallback(async () => {
    if (!file) return;
    setUploading(true);
    setError(null);
    setResult(null);

    try {
      // Use FileReader for native, performant base64 encoding instead of
      // a slow O(n²) byte-to-string loop that freezes the main thread on
      // larger images.
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = reader.result as string;
          // Strip the "data:image/png;base64," prefix to send raw base64
          resolve(dataUrl.split(',')[1]);
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });

      const res = await uploadScreenshot(accessToken, base64, file.type);

      setResult(res);
      // Update shared remaining quota from response
      if (res.quota) {
        setRemainingQuota({
          used: res.quota.used ?? 0,
          limit: res.quota.limit ?? null,
          remaining: res.quota.remaining ?? null,
        });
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

  // Derive a price range from engine output zones/levels/liquidity/structure/setups
  // Used to position markers on the screenshot image (Y = 0% at high price, 100% at low).
  const enginePriceRange = useMemo<{ high: number; low: number; current: number } | null>(() => {
    if (!engineOutput) return null;
    const prices: number[] = [];
    engineOutput.levels?.forEach((l) => { if (l && Number.isFinite(l.price)) prices.push(l.price); });
    engineOutput.zones?.forEach((z) => { if (z) { if (Number.isFinite(z.top)) prices.push(z.top); if (Number.isFinite(z.bottom)) prices.push(z.bottom); } });
    engineOutput.liquidity?.forEach((l) => { if (l && Number.isFinite(l.price)) prices.push(l.price); });
    engineOutput.structure?.forEach((s) => { if (s && Number.isFinite(s.price)) prices.push(s.price); });
    engineOutput.setups?.forEach((s) => { if (!s) return; if (Number.isFinite(s.entry)) prices.push(s.entry); if (Number.isFinite(s.stop)) prices.push(s.stop); if (Array.isArray(s.targets)) s.targets.forEach((t) => Number.isFinite(t) && prices.push(t)); });
    if (prices.length === 0) return null;
    const high = Math.max(...prices);
    const low = Math.min(...prices);
    const current = prices[prices.length - 1];
    return { high, low, current };
  }, [engineOutput]);

  /** Map a price to a Y percentage (0% = top/high price, 100% = bottom/low price). */
  const priceToY = useCallback(
    (price: number, range: { high: number; low: number }): number => {
      if (range.high === range.low) return 50;
      return ((range.high - price) / (range.high - range.low)) * 100;
    },
    [],
  );

  const handleReset = useCallback(() => {
    setFile(null);
    setPreviewUrl(null);
    setResult(null);
    setError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  return (
    <section className="card stack">
      <div className="row-between">
        <div>
          <h2 className="section-title">Chart Screenshot Analysis</h2>
          <p className="muted-sm">
            Upload a screenshot of any trading chart. The system reads approximate
            price levels from the image, runs the ICT/SMC engine, and generates a
            downloadable annotated chart.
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
            <strong>{result.analysis.symbol}</strong>
          </div>
          <div className="status-row">
            <span>Timeframe</span>
            <strong>{result.analysis.timeframe}</strong>
          </div>
          <div className="status-row">
            <span>Trend</span>
            <strong>{result.extractedLevels.trend}</strong>
          </div>
          {result.extractedLevels.recentHigh != null && (
            <div className="status-row">
              <span>Recent High</span>
              <strong>{result.extractedLevels.recentHigh.toFixed(2)}</strong>
            </div>
          )}
          {result.extractedLevels.recentLow != null && (
            <div className="status-row">
              <span>Recent Low</span>
              <strong>{result.extractedLevels.recentLow.toFixed(2)}</strong>
            </div>
          )}
          {result.extractedLevels.currentPrice != null && (
            <div className="status-row">
              <span>Current Price</span>
              <strong>{result.extractedLevels.currentPrice.toFixed(2)}</strong>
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
          <p className="muted-sm">
            {result.disclaimer}
          </p>
        </div>
      )}

      {result && engineOutput ? (
        <>
          {/* Check if engine output has any valid zones/levels */}
          {(() => {
            const hasValidData =
              (engineOutput.zones?.length ?? 0) > 0 ||
              (engineOutput.levels?.length ?? 0) > 0 ||
              (engineOutput.liquidity?.length ?? 0) > 0 ||
              (engineOutput.structure?.length ?? 0) > 0 ||
              (engineOutput.setups?.length ?? 0) > 0;

            if (!hasValidData) {
              return (
                <div className="status-box p-8 text-center">
                  <p className="text-red-400 font-semibold mb-2">Could not read this chart</p>
                  <p className="muted-sm">
                    The vision model extracted price levels but the ICT/SMC engine
                    found no valid zones, levels, or structure. Please try a clearer
                    chart image with visible price action and labels.
                  </p>
                </div>
              );
            }
            return (
              <div className="status-box p-0">
                {/* Screenshot image with ICT/SMC markers overlaid directly on the image */}
                <div
                  className="relative max-w-full"
                  style={{ maxWidth: 900, aspectRatio: '16 / 9' }}
                >
                  <img
                    src={previewUrl ?? ''}
                    alt="Chart screenshot with analysis overlay"
                    className="max-w-full h-auto block w-full"
                  />
                  {enginePriceRange && (
                    <ScreenshotMarkerOverlay
                      engineOutput={engineOutput}
                      priceRange={enginePriceRange}
                      priceToY={priceToY}
                    />
                  )}
                </div>
              </div>
            );
          })()}
        </>
      ) : null}

      {result && !engineOutput && (
        <p className="muted-sm">
          ICT/SMC analysis did not produce qualified setups from the extracted
          chart data. The screenshot was still processed ({result.source}).
        </p>
      )}

      {/* Show "Could not read this chart" when vision extraction failed */}
      {result && !engineOutput && (
        result.extractedLevels.recentHigh === null &&
        result.extractedLevels.recentLow === null &&
        result.extractedLevels.currentPrice === null
      ) && (
        <div className="status-box p-8 text-center">
          <p className="text-red-400 font-semibold mb-2">Could not read this chart</p>
          <p className="muted-sm">
            The vision model could not extract price levels from the screenshot.
            Please try a clearer chart image with visible price labels.
          </p>
        </div>
      )}
    </section>
  );
}

/**
 * Renders ICT/SMC markers directly on top of the uploaded screenshot image.
 * Markers are positioned using price-to-Y mapping: 0% Y = high price, 100% Y = low price.
 */
export function ScreenshotMarkerOverlay({
  engineOutput,
  priceRange,
  priceToY,
}: {
  engineOutput: EngineOutput;
  priceRange: { high: number; low: number; current: number };
  priceToY: (price: number, range: { high: number; low: number }) => number;
}) {
  const { high, low } = priceRange;

  // Zone colors by type
  const zoneColor = (type?: string | null): string => {
    const t = (type ?? '').toLowerCase();
    if (t.includes('bull') || t.includes('demand') || t.includes('long')) return '#10b981'; // green
    if (t.includes('bear') || t.includes('supply') || t.includes('short')) return '#ef4444'; // red
    if (t.includes('fvg') || t.includes('fair')) return '#3b82f6'; // blue
    if (t.includes('breaker') || t.includes('mitigation')) return '#8b5cf6'; // purple
    return '#64748b'; // gray
  };

  // Impact dot colors
  const impactColor = (impact?: string | null): string => {
    const t = (impact ?? '').toLowerCase();
    if (t === 'high') return '#ef4444';
    if (t === 'medium') return '#f59e0b';
    if (t === 'low') return '#eab308';
    return '#64748b';
  };

  return (
    <div
      className="absolute inset-0 pointer-events-none overflow-hidden"
      style={{ width: '100%', height: '100%' }}
    >
      {/* Zones: horizontal bars spanning top→bottom price */}
      {(engineOutput.zones ?? []).map((zone, i) => {
        if (!zone || zone.top == null || zone.bottom == null) return null;
        const yTop = priceToY(zone.top, { high, low });
        const yBottom = priceToY(zone.bottom, { high, low });
        const height = Math.abs(yBottom - yTop);
        const top = Math.min(yTop, yBottom);
        const color = zoneColor(zone.type);
        return (
          <div
            key={`zone-${i}`}
            className="absolute left-0 right-0"
            style={{
              top: `${top}%`,
              height: `${Math.max(height, 2)}%`,
              background: `${color}40`,
              border: `1px solid ${color}`,
              borderRadius: '2px',
              boxShadow: `0 0 8px ${color}40`,
            }}
            title={`${zone.type ?? 'zone'} ${zone.top.toFixed(2)}–${zone.bottom.toFixed(2)}`}
          />
        );
      })}

      {/* Levels: thin horizontal lines */}
      {(engineOutput.levels ?? []).map((level, i) => {
        if (!level || level.price == null) return null;
        const y = priceToY(level.price, { high, low });
        const color = impactColor(level.type);
        return (
          <div
            key={`level-${i}`}
            className="absolute left-0 right-0"
            style={{
              top: `${y}%`,
              height: '1px',
              background: color,
              boxShadow: `0 0 4px ${color}80`,
            }}
            title={`${level.type ?? 'level'} ${level.price.toFixed(2)}`}
          />
        );
      })}

      {/* Liquidity pools: small dots */}
      {(engineOutput.liquidity ?? []).map((liq, i) => {
        if (!liq || liq.price == null) return null;
        const y = priceToY(liq.price, { high, low });
        const color = liq.swept ? '#94a3b8' : impactColor('high');
        return (
          <div
            key={`liq-${i}`}
            className="absolute left-[48%]"
            style={{
              top: `${y}%`,
              transform: 'translateX(-50%)',
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: color,
              boxShadow: `0 0 6px ${color}80`,
              border: '1px solid #ffffff',
            }}
            title={`liquidity ${liq.price.toFixed(2)}`}
          />
        );
      })}

      {/* Structure (BOS/CHoCH): small triangles */}
      {(engineOutput.structure ?? []).map((s, i) => {
        if (!s || s.price == null) return null;
        const y = priceToY(s.price, { high, low });
        const color = impactColor(s.type);
        const isBullish = (s.type ?? '').toLowerCase().includes('bull');
        return (
          <div
            key={`struct-${i}`}
            className="absolute left-[48%]"
            style={{
              top: `${y}%`,
              transform: 'translateX(-50%)',
              width: '0',
              height: '0',
              borderLeft: '6px solid transparent',
              borderRight: '6px solid transparent',
              borderBottom: isBullish ? '6px solid transparent' : '10px solid ' + color,
              borderTop: isBullish ? '10px solid ' + color : '6px solid transparent',
            }}
            title={`${s.type ?? 'structure'} ${s.price.toFixed(2)}`}
          />
        );
      })}

      {/* Setups: entry dot, stop line, target dots */}
      {(engineOutput.setups ?? []).map((setup, i) => {
        if (!setup || setup.entry == null) return null;
        const isLong = setup.direction?.toLowerCase() === 'long';
        const entryColor = isLong ? '#10b981' : '#ef4444';
        const yEntry = priceToY(setup.entry, { high, low });

        return (
          <div key={`setup-${i}`} className="absolute left-[48%]" style={{ transform: 'translateX(-50%)' }}>
            {/* Entry dot */}
            <div
              style={{
                top: `${yEntry}%`,
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                background: entryColor,
                border: '2px solid #ffffff',
                boxShadow: `0 0 8px ${entryColor}80`,
                position: 'absolute',
              }}
              title={`Entry ${setup.entry.toFixed(2)}`}
            />
            {/* Stop line */}
            {setup.stop != null && (
              <div
                style={{
                  top: `${priceToY(setup.stop, { high, low })}%`,
                  left: '-20px',
                  right: '-20px',
                  height: '1px',
                  background: '#64748b',
                  position: 'absolute',
                  borderStyle: 'dashed',
                }}
                title={`SL ${setup.stop.toFixed(2)}`}
              />
            )}
            {/* Target dots */}
            {Array.isArray(setup.targets) && setup.targets.map((t, ti) => (
              <div
                key={`tp-${ti}`}
                style={{
                  top: `${priceToY(t, { high, low })}%`,
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  background: entryColor,
                  border: '1px solid #ffffff',
                  position: 'absolute',
                  left: 'calc(50% - 3px)',
                }}
                title={`TP${ti + 1} ${t.toFixed(2)}`}
              />
            ))}
          </div>
        );
      })}
    </div>
  );
}
