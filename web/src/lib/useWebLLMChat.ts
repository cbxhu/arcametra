import { useCallback, useEffect, useRef, useState } from 'react';

function apiBaseUrl(): string {
  const raw =
    typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env
      ? (import.meta as { env: Record<string, string | undefined> }).env?.VITE_API_URL
      : undefined;
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withScheme =
    /^https?:\/\//i.test(trimmed)
      ? trimmed
      : trimmed.startsWith('localhost') || trimmed.startsWith('127.0.0.1')
        ? `http://${trimmed}`
        : `https://${trimmed}`;
  return withScheme.replace(/\/+$/, '');
}

const MODEL = 'Llama-3.2-1B-Instruct-q4f16_1-MLC'; // ~500 MB, one-time browser install
const STORAGE_KEY = 'arcametra:webllm:ready';
const FIRST_TOKEN_TIMEOUT_MS = 15_000;

export type ChatEngine = 'on-device' | 'cloud';

export interface WebLLMChatState {
  engine: ChatEngine | null;
  engineReason: string;
  cloudNoteShown: boolean;
  status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error';
  downloadProgress: number;
  error: string | null;
  isWebGPUAvailable: boolean;
  engineInstance: any | null;
  debugInfo: string;
}

export interface WebLLMChatActions {
  startDownload: () => void;
  sendMessage: (
    systemPrompt: string,
    messages: { role: 'user' | 'assistant'; content: string }[],
    chartSummary?: string,
  ) => Promise<{ text: string; engine: ChatEngine }>;
  retry: () => void;
  reset: () => void;
  forceCloud: (reason: string) => void;
}

/**
 * Pure engine-decision logic for the first message of a chat session.
 * Testable in isolation (no React required).
 */
export function decideChatEngine(
  isWebGPUAvailable: boolean,
  status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error',
  webLLMResponsive: boolean | null, // null = not yet tested
): { engine: ChatEngine; reason: string } {
  if (!isWebGPUAvailable) {
    return {
      engine: 'cloud',
      reason: 'WebGPU not available on this device — using cloud.',
    };
  }
  if (status !== 'ready') {
    return {
      engine: 'cloud',
      reason:
        'On-device model not downloaded — using cloud. Click "Enable on-device AI" to use WebLLM locally.',
    };
  }
  if (webLLMResponsive === false) {
    return {
      engine: 'cloud',
      reason: 'WebLLM not responsive — using cloud.',
    };
  }
  return {
    engine: 'on-device',
    reason: 'WebGPU model ready — using on-device AI.',
  };
}
export function useWebLLMChat(accessToken?: string): WebLLMChatState & WebLLMChatActions {
  const [engine, setEngine] = useState<ChatEngine | null>(null);
  const [engineReason, setEngineReason] = useState('');
  const [cloudNoteShown, setCloudNoteShown] = useState(false);
  const [status, setStatus] = useState<'idle' | 'checking' | 'downloading' | 'ready' | 'error'>('idle');
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const engineRef = useRef<any>(null);
  const mountedRef = useRef(true);
  const initTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const engineDecidedRef = useRef(false);
  const debugRef = useRef<string>('');

  const isWebGPUAvailable = 'gpu' in navigator;

  // ---- Debug ----
  const updateDebug = useCallback(() => {
    const parts: string[] = [];
    parts.push(`WebGPU: ${isWebGPUAvailable ? 'yes' : 'no'}`);
    parts.push(`Status: ${status}`);
    parts.push(`Engine: ${engine ?? 'undecided'}`);
    if (engineReason) parts.push(`Reason: ${engineReason}`);
    parts.push(`Cloud note shown: ${cloudNoteShown}`);
    debugRef.current = parts.join(' | ');
  }, [status, engine, engineReason, cloudNoteShown, isWebGPUAvailable]);

  // ---- Init: check WebGPU + cache (no auto-download) ----
  useEffect(() => {
    if (!isWebGPUAvailable) {
      setStatus('error');
      setError('WebGPU is not available on this device. AI chat requires Chrome/Edge with WebGPU support.');
      updateDebug();
      return;
    }
    const cached = localStorage.getItem(STORAGE_KEY);
    if (cached === '1') {
      setStatus('ready');
      setDownloadProgress(100);
    } else {
      setStatus('idle');
    }
    updateDebug();
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (initTimeoutRef.current) {
        clearTimeout(initTimeoutRef.current);
        initTimeoutRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isWebGPUAvailable]);

  // ---- Initialize engine from cache (user clicks "Enable on-device AI") ----
  const initEngine = useCallback(
    async ({ fromCache }: { fromCache?: boolean }) => {
      if (!isWebGPUAvailable) {
        setStatus('error');
        setError('WebGPU is not available on this device.');
        updateDebug();
        return;
      }
      if (engineRef.current && !fromCache) {
        setStatus('ready');
        setDownloadProgress(100);
        updateDebug();
        return;
      }

      setStatus('downloading');
      setError(null);

      initTimeoutRef.current = setTimeout(() => {
        if (mountedRef.current && status === 'downloading') {
          setError('Model download is taking longer than expected. Please check your connection and try again.');
          updateDebug();
        }
      }, 60000);

      try {
        const { CreateMLCEngine } = await import('@mlc-ai/web-llm');
        const eng = await CreateMLCEngine(MODEL, {
          initProgressCallback: (report: any) => {
            if (!mountedRef.current) return;
            const p = report?.progress ?? 0;
            setDownloadProgress(Math.round(p * 100));
            if (p >= 1) {
              setStatus('ready');
              setDownloadProgress(100);
              try {
                localStorage.setItem(STORAGE_KEY, '1');
              } catch {
                // storage unavailable — ignore
              }
              if (initTimeoutRef.current) {
                clearTimeout(initTimeoutRef.current);
                initTimeoutRef.current = null;
              }
              updateDebug();
            }
          },
        });

        if (!mountedRef.current) return;
        engineRef.current = eng;
        setStatus('ready');
        setDownloadProgress(100);
        try {
          localStorage.setItem(STORAGE_KEY, '1');
        } catch {
          // ignore
        }
        updateDebug();
      } catch (err) {
        if (!mountedRef.current) return;
        setStatus('error');
        setError(err instanceof Error ? err.message : 'Failed to load AI model.');
        if (initTimeoutRef.current) {
          clearTimeout(initTimeoutRef.current);
          initTimeoutRef.current = null;
        }
        updateDebug();
      }
    },
    [isWebGPUAvailable, status, updateDebug],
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
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    void initEngine({ fromCache: false });
  }, [initEngine]);

  // ---- Cloud call via /api/chat on Render ----
  const sendToCloud = useCallback(
    async (msgs: { role: string; content: string }[], chartSummary?: string): Promise<string> => {
      // Filter to user/assistant only; system prompt is built server-side.
      const cleanMsgs = msgs.filter((m) => m.role === 'user' || m.role === 'assistant');
      const res = await fetch(`${apiBaseUrl()}/api/chat`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken ?? ''}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages: cleanMsgs,
          chartSummary,
        }),
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { message?: string; code?: string };
        const err = new Error(payload?.message || 'Cloud chat failed.');
        (err as { code?: string }).code = payload?.code;
        throw err;
      }
      const data = (await res.json()) as { reply?: string; model?: string; engine?: string; disclaimer?: string };
      const output = data.reply?.trim();
      if (!output) throw new Error('The cloud assistant returned no response.');
      return output;
    },
    [accessToken],
  );

  // ---- WebLLM call with first-token timeout ----
  const sendToWebLLM = useCallback(
    async (systemPrompt: string, msgs: { role: string; content: string }[]): Promise<string> => {
      if (!engineRef.current) {
        throw new Error('AI model is not ready.');
      }

      const timeoutController = new AbortController();
      const timeoutId = setTimeout(() => timeoutController.abort(), FIRST_TOKEN_TIMEOUT_MS);

      try {
        const response = await engineRef.current.chat.completions.create(
          {
            messages: [{ role: 'system', content: systemPrompt }, ...msgs],
            temperature: 0.4,
            max_tokens: 300,
          },
          { signal: timeoutController.signal },
        );
        clearTimeout(timeoutId);
        const output = response.choices[0]?.message.content?.trim();
        if (!output) throw new Error('The AI model returned no response.');
        return output;
      } catch (err) {
        clearTimeout(timeoutId);
        throw err;
      }
    },
    [],
  );

  // ---- Decide engine on first message ----
  const decideEngine = useCallback(async (): Promise<ChatEngine> => {
    if (!isWebGPUAvailable) {
      const decision = decideChatEngine(false, status, null);
      setEngine(decision.engine);
      setEngineReason(decision.reason);
      engineDecidedRef.current = true;
      updateDebug();
      return decision.engine;
    }

    if (status !== 'ready' || !engineRef.current) {
      const decision = decideChatEngine(true, status, null);
      setEngine(decision.engine);
      setEngineReason(decision.reason);
      engineDecidedRef.current = true;
      updateDebug();
      return decision.engine;
    }

    // Model is ready — try WebLLM with first-token timeout
    try {
      const output = await sendToWebLLM('system check', []);
      const decision = decideChatEngine(true, 'ready', true);
      setEngine(decision.engine);
      setEngineReason(decision.reason);
      engineDecidedRef.current = true;
      updateDebug();
      return decision.engine;
    } catch (err) {
      const decision = decideChatEngine(true, 'ready', false);
      setEngine(decision.engine);
      setEngineReason(decision.reason);
      engineDecidedRef.current = true;
      updateDebug();
      return decision.engine;
    }
  }, [isWebGPUAvailable, status, sendToWebLLM, updateDebug]);

  // ---- Main sendMessage ----
  const sendMessage = useCallback(
    async (
      systemPrompt: string,
      msgs: { role: 'user' | 'assistant'; content: string }[],
      chartSummary?: string,
    ): Promise<{ text: string; engine: ChatEngine }> => {
      // First message: decide engine once
      if (!engineDecidedRef.current) {
        await decideEngine();
      }

      const chosenEngine = engine ?? 'cloud';

      if (chosenEngine === 'on-device') {
        try {
          const output = await sendToWebLLM(systemPrompt, msgs);
          return { text: output, engine: 'on-device' };
        } catch (err) {
          // Hard WebLLM failure (OOM, device lost, etc.) → permanent cloud switch
          const reason = err instanceof Error ? err.message : 'unknown error';
          setEngine('cloud');
          setEngineReason(`WebLLM failed hard (${reason}) — switched to cloud for this session.`);
          engineDecidedRef.current = true;
          updateDebug();
          // Retry with cloud
          const output = await sendToCloud(msgs, chartSummary);
          return { text: output, engine: 'cloud' };
        }
      }

      // Cloud path: system prompt is built server-side; send only user/assistant msgs + chartSummary.
      const output = await sendToCloud(msgs, chartSummary);
      if (!cloudNoteShown) {
        setCloudNoteShown(true);
        updateDebug();
      }
      return { text: output, engine: 'cloud' };
    },
    [engine, cloudNoteShown, decideEngine, sendToWebLLM, sendToCloud, updateDebug],
  );

  const reset = useCallback(() => {
    setEngine(null);
    setEngineReason('');
    setCloudNoteShown(false);
    engineDecidedRef.current = false;
    updateDebug();
  }, [updateDebug]);

  const forceCloud = useCallback((reason: string) => {
    setEngine('cloud');
    setEngineReason(reason);
    engineDecidedRef.current = true;
    updateDebug();
  }, [updateDebug]);

  return {
    engine,
    engineReason,
    cloudNoteShown,
    status,
    downloadProgress,
    error,
    isWebGPUAvailable,
    engineInstance: engineRef.current,
    debugInfo: debugRef.current,
    startDownload,
    sendMessage,
    retry,
    reset,
    forceCloud,
  };
}
