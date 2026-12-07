import { useCallback, useEffect, useRef, useState } from 'react';

const MODEL = 'Llama-3.2-1B-Instruct-q4f16_1-MLC'; // ~500 MB, one-time browser install
const STORAGE_KEY = 'arcametra:webllm:ready';

export interface WebLLMState {
  status: 'idle' | 'downloading' | 'ready' | 'error';
  downloadProgress: number;
  error: string | null;
  engine: any | null;
  isWebGPUAvailable: boolean;
}

export interface WebLLMActions {
  startDownload: () => void;
  sendMessage: (systemPrompt: string, messages: { role: string; content: string }[]) => Promise<string>;
  retry: () => void;
}

export function useWebLLM(): WebLLMState & WebLLMActions {
  const [status, setStatus] = useState<'idle' | 'downloading' | 'ready' | 'error'>('idle');
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const engineRef = useRef<any>(null);
  const mountedRef = useRef(true);
  const initTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isWebGPUAvailable = 'gpu' in navigator;

  // Initialize engine from cache if available
  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === '1' && isWebGPUAvailable && !engineRef.current) {
      // Model was previously downloaded — initialize engine from cache without re-downloading
      void initEngine({ fromCache: true });
    }
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (initTimeoutRef.current) {
        clearTimeout(initTimeoutRef.current);
        initTimeoutRef.current = null;
      }
    };
  }, [isWebGPUAvailable]);

  const initEngine = useCallback(
    async ({ fromCache }: { fromCache?: boolean }) => {
      if (!isWebGPUAvailable) {
        setStatus('error');
        setError('WebGPU is not available on this device. AI requires a browser with WebGPU support.');
        return;
      }
      if (engineRef.current && !fromCache) {
        setStatus('ready');
        setDownloadProgress(100);
        return;
      }

      setStatus('downloading');
      setError(null);

      // Safety timeout
      initTimeoutRef.current = setTimeout(() => {
        if (mountedRef.current && status === 'downloading') {
          setError('Model download is taking longer than expected. Please check your connection and try again.');
        }
      }, 60000);

      try {
        const { CreateMLCEngine } = await import('@mlc-ai/web-llm');
        const engine = await CreateMLCEngine(MODEL, {
          initProgressCallback: (report: any) => {
            if (!mountedRef.current) return;
            const p = report?.progress ?? 0;
            setDownloadProgress(Math.round(p * 100));
            if (p >= 1) {
              setStatus('ready');
              setDownloadProgress(100);
              localStorage.setItem(STORAGE_KEY, '1');
              if (initTimeoutRef.current) {
                clearTimeout(initTimeoutRef.current);
                initTimeoutRef.current = null;
              }
            }
          },
        });

        if (!mountedRef.current) return;
        engineRef.current = engine;
        setStatus('ready');
        setDownloadProgress(100);
        localStorage.setItem(STORAGE_KEY, '1');
        if (initTimeoutRef.current) {
          clearTimeout(initTimeoutRef.current);
          initTimeoutRef.current = null;
        }
      } catch (err) {
        if (!mountedRef.current) return;
        setStatus('error');
        setError(err instanceof Error ? err.message : 'Failed to load AI model.');
        if (initTimeoutRef.current) {
          clearTimeout(initTimeoutRef.current);
          initTimeoutRef.current = null;
        }
      }
    },
    [isWebGPUAvailable, status],
  );

  const startDownload = useCallback(() => {
    if (status === 'ready' || status === 'downloading' || engineRef.current) return;
    void initEngine({ fromCache: false });
  }, [status, initEngine]);

  const retry = useCallback(() => {
    setError(null);
    setStatus('idle');
    setDownloadProgress(0);
    engineRef.current = null;
    localStorage.removeItem(STORAGE_KEY);
    void initEngine({ fromCache: false });
  }, [initEngine]);

  const sendMessage = useCallback(
    async (systemPrompt: string, messages: { role: string; content: string }[]): Promise<string> => {
      if (!engineRef.current) {
        throw new Error('AI model is not ready. Please download the model first.');
      }

      const response = await engineRef.current.chat.completions.create({
        messages: [{ role: 'system', content: systemPrompt }, ...messages],
        temperature: 0.4,
        max_tokens: 300,
      });
      const output = response.choices[0]?.message.content?.trim();
      if (!output) throw new Error('The AI model returned no response.');
      return output;
    },
    [],
  );

  return {
    status,
    downloadProgress,
    error,
    engine: engineRef.current,
    isWebGPUAvailable,
    startDownload,
    sendMessage,
    retry,
  };
}
