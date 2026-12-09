import { useCallback, useState } from 'react';
import { ArrowLeft, Image as ImageIcon } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import type { CandleItem, EngineOutput, ScreenshotAnalysisResponse } from '../lib/api';
import { uploadScreenshot } from '../lib/api';
import { useAuthContext } from '../App';
import { AnalysisChart } from '../components/AnalysisChart';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Separator,
} from '../components/ui';

const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGE_MB = 8;

export function ScreenshotAnalysisPage() {
  const { session, handleSignOut } = useAuthContext();
  const navigate = useNavigate();
  const accessToken = session?.access_token ?? '';

  const fileInputRef = useCallback(
    (el: HTMLInputElement | null) => {
      // noop ref callback
    },
    [],
  );
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<ScreenshotAnalysisResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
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
  };

  const handleUpload = async () => {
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
    } catch (err) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Screenshot analysis failed');
      }
    } finally {
      setUploading(false);
    }
  };

  const isValidEngineOutput = (value: unknown): value is EngineOutput => {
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
  };

  const engineOutput = result?.analysis?.result_json
    ? (isValidEngineOutput(result.analysis.result_json)
        ? result.analysis.result_json
        : null)
    : null;

  const handleReset = () => {
    setFile(null);
    setPreviewUrl(null);
    setResult(null);
    setError(null);
  };

  return (
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24 relative">
      <div className="absolute inset-0 -z-10 radial-gradient [background-image:radial-gradient(circle_at_50%_0%_rgba(56,189,248,0.04)_0%_,transparent_50%)] pointer-events-none" />

      <Card variant="glass">
        <CardHeader className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link to="/analysis">
              <Button variant="outline" size="sm">
                <ArrowLeft className="w-3 h-3" /> Back to Analysis
              </Button>
            </Link>
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center shadow-lg shadow-accent/30">
              <ImageIcon className="w-5 h-5 text-slate-900" />
            </div>
            <div>
              <CardTitle className="text-xl text-gradient">Chart Screenshot Analysis</CardTitle>
              <CardDescription>
                Upload a screenshot of any trading chart. The system reads approximate price
                levels from the image, runs the ICT/SMC engine, and generates an annotated chart you can download.
              </CardDescription>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={() => void handleSignOut()}>
            Sign out
          </Button>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* Step 1: Upload */}
          <Card variant="elevated" className="p-5">
            <CardHeader>
              <CardTitle className="text-sm">1. Upload Chart Screenshot</CardTitle>
            </CardHeader>
            <CardContent className="pt-0 mt-4">
              <div className="border-2 border-dashed border-border rounded-2xl p-8 text-center cursor-pointer transition-all duration-200 hover:border-accent hover:bg-accent/5 group" onClick={() => void fileInputRef(null)}>
                <input
                  ref={fileInputRef as unknown as React.Ref<HTMLInputElement>}
                  type="file"
                  accept={ACCEPTED_IMAGE_TYPES.join(',')}
                  onChange={handleFileChange}
                  hidden
                />
                <div className="flex flex-col items-center gap-2">
                  <div className="w-12 h-12 rounded-full bg-surface flex items-center justify-center text-accent group-hover:rotate-12 transition-transform">
                    <ImageIcon className="w-6 h-6" />
                  </div>
                  <button
                    type="button"
                    className="btn btn-lg text-left flex items-center justify-center w-full gap-2"
                    onClick={() => {
                      const input = document.querySelector('input[type=file]') as HTMLInputElement | null;
                      void input?.click();
                    }}
                    disabled={uploading}
                  >
                    {file ? 'Change image' : 'Choose screenshot'}
                  </button>
                  {file && (
                    <div className="flex items-center gap-4 p-3 rounded-xl bg-surface border border-border text-sm">
                      <span className="font-medium">{file.name}</span>
                      <span className="text-muted">
                        {((file.size ?? 0) / 1024 / 1024).toFixed(2)} MB
                      </span>
                    </div>
                  )}
                  {error && <p className="error-text mt-2">{error}</p>}
                  <button
                    type="button"
                    className="btn btn-sm mt-4 w-full"
                    disabled={uploading || !file}
                    onClick={handleUpload}
                  >
                    {uploading ? 'Analyzing...' : 'Analyze with ICT/SMC'}
                  </button>
                </div>
              </div>
            </CardContent>
          </Card>

          <Separator variant="gradient" className="my-1" />

          {/* Step 2: Results */}
          {result && (
            <>
              <Card variant="elevated" className="p-5">
                <CardHeader>
                  <CardTitle className="text-sm">2. Extracted from Screenshot</CardTitle>
                </CardHeader>
                <CardContent className="pt-0 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <StatBox label="Symbol" value={result.analysis.symbol} color="accent" />
                  <StatBox label="Timeframe" value={result.analysis.timeframe} color="accent" />
                  <StatBox label="Trend" value={result.extractedLevels.trend} color="blue" />
                  {result.extractedLevels.recentHigh != null && (
                    <StatBox label="Recent High" value={result.extractedLevels.recentHigh.toFixed(2)} color="emerald" />
                  )}
                  {result.extractedLevels.recentLow != null && (
                    <StatBox label="Recent Low" value={result.extractedLevels.recentLow.toFixed(2)} color="red" />
                  )}
                  {result.extractedLevels.currentPrice != null && (
                    <StatBox label="Current Price" value={result.extractedLevels.currentPrice.toFixed(2)} color="purple" />
                  )}
                </CardContent>
                <CardFooter>
                  <p className="muted-sm text-xs">{result.disclaimer}</p>
                </CardFooter>
              </Card>

              {engineOutput ? (
                <AnalysisChart
                  symbol={result.analysis.symbol}
                  timeframe={result.analysis.timeframe}
                  candles={[] as CandleItem[]}
                  engineOutput={engineOutput}
                  loading={false}
                  cached={false}
                  delayed={false}
                  error={null}
                  onRefresh={handleUpload}
                />
              ) : (
                <p className="muted-sm">
                  ICT/SMC analysis did not produce qualified setups from the extracted chart data. The screenshot was still processed ({result.source}).
                </p>
              )}

              {/* Show "Could not read this chart" when vision extraction failed */}
              {!engineOutput &&
                result.extractedLevels.recentHigh === null &&
                result.extractedLevels.recentLow === null &&
                result.extractedLevels.currentPrice === null && (
                  <div className="status-box p-8 text-center">
                    <p className="text-red-400 font-semibold mb-2">Could not read this chart</p>
                    <p className="muted-sm">
                      The vision model could not extract price levels from the screenshot.
                      Please try a clearer chart image with visible price labels.
                    </p>
                  </div>
                )}
            </>
          )}
        </CardContent>

        <CardFooter>
          <div className="flex justify-end">
            <Button variant="outline" onClick={handleReset}>
              Reset
            </Button>
          </div>
        </CardFooter>
      </Card>
    </section>
  );
}

function StatBox({ label, value, color }: { label: string; value: string | number; color: 'accent' | 'blue' | 'emerald' | 'red' | 'purple' }) {
  const colorMap = {
    accent: 'text-blue-400 border-blue-500/20 bg-blue-500/5',
    blue: 'text-blue-400 border-blue-500/20 bg-blue-500/5',
    emerald: 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5',
    red: 'text-red-400 border-red-500/20 bg-red-500/5',
    purple: 'text-purple-400 border-purple-500/20 bg-purple-500/5',
  };
  return (
    <div className={`p-3 rounded-xl border border-border bg-surface ${colorMap[color]}`}>
      <div className="text-xs text-muted uppercase tracking-wider">{label}</div>
      <div className="text-lg font-semibold text-text">{value}</div>
    </div>
  );
}
