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
    <section className="page-container flex flex-col gap-6 min-h-screen pt-4 pb-24">
      <Card className="flex flex-col gap-4">
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Link to="/analysis">
                <Button variant="outline" size="sm">
                  <ArrowLeft className="w-3 h-3" /> Back to Analysis
                </Button>
              </Link>
              <ImageIcon className="w-5 h-5 text-muted shrink-0" />
              <CardTitle className="text-xl">Chart Screenshot Analysis</CardTitle>
            </div>
            <Button variant="outline" size="sm" onClick={() => void handleSignOut()}>
              Sign out
            </Button>
          </div>
        </CardHeader>
        <CardDescription className="text-sm">
          Upload a screenshot of any trading chart. The system reads approximate price
          levels from the image, runs the ICT/SMC engine, and generates an annotated
          chart you can download.
        </CardDescription>

        <CardContent>
          <div className="space-y-6">
            {/* Step 1: Upload */}
            <Card className="p-4">
              <CardHeader>
                <CardTitle className="text-sm">1. Upload Chart Screenshot</CardTitle>
              </CardHeader>
              <div className="mt-4">
                <div className="border-2 border-dashed border-muted rounded-lg p-6 text-center cursor-pointer hover:border-accent transition-colors" onClick={() => void fileInputRef(null)}>
                  <input
                    ref={fileInputRef as unknown as React.Ref<HTMLInputElement>}
                    type="file"
                    accept={ACCEPTED_IMAGE_TYPES.join(',')}
                    onChange={handleFileChange}
                    hidden
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const input = document.querySelector('input[type=file]') as HTMLInputElement | null;
                      void input?.click();
                    }}
                    disabled={uploading}
                  >
                    {file ? 'Change image' : 'Choose screenshot'}
                  </button>
                  {file && (
                    <div className="mt-3 flex items-center gap-4 bg-muted/50 p-3 rounded">
                      <span className="text-sm font-medium">{file.name}</span>
                      <span className="text-xs text-muted">
                        {((file.size ?? 0) / 1024 / 1024).toFixed(2)} MB
                      </span>
                    </div>
                  )}
                  {error && <p className="error-text mt-2">{error}</p>}
                  <button
                    type="button"
                    className="btn btn-sm mt-2"
                    disabled={uploading || !file}
                    onClick={handleUpload}
                  >
                    {uploading ? 'Analyzing...' : 'Analyze with ICT/SMC'}
                  </button>
                </div>
              </div>
            </Card>

            <Separator />

            {/* Step 2: Results */}
            {result && (
              <>
                <Card className="p-4">
                  <CardHeader>
                    <CardTitle className="text-sm">2. Extracted from Screenshot</CardTitle>
                  </CardHeader>
                  <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-3 rounded bg-muted/50 border border-muted/30">
                      <div className="text-xs text-muted">Symbol</div>
                      <div className="font-semibold">{result.analysis.symbol}</div>
                    </div>
                    <div className="p-3 rounded bg-muted/50 border border-muted/30">
                      <div className="text-xs text-muted">Timeframe</div>
                      <div className="font-semibold">{result.analysis.timeframe}</div>
                    </div>
                    <div className="p-3 rounded bg-muted/50 border border-muted/30">
                      <div className="text-xs text-muted">Trend</div>
                      <div className="font-semibold">{result.extractedLevels.trend}</div>
                    </div>
                    {result.extractedLevels.recentHigh != null && (
                      <div className="p-3 rounded bg-muted/50 border border-muted/30">
                        <div className="text-xs text-muted">Recent High</div>
                        <div className="font-semibold">{result.extractedLevels.recentHigh.toFixed(2)}</div>
                      </div>
                    )}
                    {result.extractedLevels.recentLow != null && (
                      <div className="p-3 rounded bg-muted/50 border border-muted/30">
                        <div className="text-xs text-muted">Recent Low</div>
                        <div className="font-semibold">{result.extractedLevels.recentLow.toFixed(2)}</div>
                      </div>
                    )}
                    {result.extractedLevels.currentPrice != null && (
                      <div className="p-3 rounded bg-muted/50 border border-muted/30">
                        <div className="text-xs text-muted">Current Price</div>
                        <div className="font-semibold">{result.extractedLevels.currentPrice.toFixed(2)}</div>
                      </div>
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
                    ICT/SMC analysis did not produce qualified setups from the extracted
                    chart data. The screenshot was still processed ({result.source}).
                  </p>
                )}
              </>
            )}
          </div>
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
