import { useCallback, useState } from 'react';
import type { EngineOutput } from '../lib/api';
import { useWebLLM } from '../lib/useWebLLM';
import { X, Bot } from 'lucide-react';

interface ExplanationChatProps {
  isOpen: boolean;
  onClose: () => void;
  symbol: string;
  timeframe: string;
  engineOutput: EngineOutput | null;
  serverExplanation?: string | null;
}

export function ExplanationChat({
  isOpen,
  onClose,
  symbol,
  timeframe,
  engineOutput,
  serverExplanation,
}: ExplanationChatProps) {
  const {
    status,
    downloadProgress,
    error,
    isWebGPUAvailable,
    startDownload,
    sendMessage,
    retry,
  } = useWebLLM();

  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);

  const SYSTEM_PROMPT = `You are Arcametra's trading assistant explaining an ICT/SMC chart analysis.
Market: ${symbol}, Timeframe: ${timeframe}.
Analysis data: ${JSON.stringify({
  trend: engineOutput?.trend ?? 'range',
  levels: engineOutput?.levels?.slice(0, 8) ?? [],
  zones: engineOutput?.zones?.slice(0, 8) ?? [],
  liquidity: engineOutput?.liquidity?.slice(0, 8) ?? [],
  structure: engineOutput?.structure?.slice(-8) ?? [],
  setups: engineOutput?.setups?.slice(0, 3) ?? [],
})}.

Explain the chart clearly in plain language. Cover: trend direction, key zones (FVG/Order Blocks), liquidity levels, structure breaks (BOS/CHoCH), and any trade setups with entry/SL/TP. Keep answers concise. Do NOT give financial advice or tell the user what to trade. End with a disclaimer that this is not financial advice.`;

  const handleSendMessage = useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    const userMsg = { role: 'user' as const, content: trimmed };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const output = await sendMessage(SYSTEM_PROMPT, [...messages, userMsg]);
      setMessages((prev) => [...prev, { role: 'assistant', content: output }]);
    } catch (err) {
      // Error is handled by the hook internally
    } finally {
      setSending(false);
    }
  }, [input, sending, messages, sendMessage]);

  const resetChat = useCallback(() => {
    setMessages([]);
  }, []);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      role="dialog"
      aria-modal="true"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      />
      {/* Dialog */}
      <div
        className="relative w-full max-w-2xl max-h-[90vh] bg-card border border-border rounded-2xl shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-5 border-b border-border bg-surface/50">
          <div className="flex items-center gap-2">
            <Bot className="w-5 h-5 text-accent" />
            <h2 className="text-lg font-semibold">Chart Explanation (WebLLM)</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted hover:text-text">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {/* Server explanation (if available) */}
          {serverExplanation && (
            <div className="mb-4 p-3 bg-surface/30 border border-border/50 rounded-xl">
              <p className="text-xs font-semibold text-muted uppercase tracking-wider mb-1">
                Server analysis
              </p>
              <p className="text-sm">{serverExplanation}</p>
            </div>
          )}

          {/* Chat messages */}
          <div className="h-64 overflow-y-auto border border-border rounded-lg bg-surface/50 p-3 mb-4 space-y-3">
            {messages.length === 0 && !serverExplanation && (
              <p className="text-muted text-sm text-center py-4">
                Ask me about this chart — trend, zones, liquidity, setups, or anything else.
              </p>
            )}
            {messages.map((msg, i) => (
              <div key={i} className={`flex flex-col gap-1 ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}>
                <span className="text-xs text-muted">
                  {msg.role === 'user' ? 'You' : 'Arcametra AI'}
                </span>
                <div
                  className={`max-w-[85%] px-3 py-2 rounded-lg rounded-tr-none ${
                    msg.role === 'user'
                      ? 'bg-accent text-slate-900 rounded-tl-none'
                      : 'bg-surface border border-border rounded-tl-none'
                  }`}
                >
                  <p className="text-sm">{msg.content}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Download status */}
          {status === 'idle' && (
            <div className="p-4 bg-surface border border-border rounded-xl mb-4 text-center">
              <p className="text-muted text-sm mb-3">
                The on-device AI model (~500 MB) runs in your browser via WebGPU. Download once — it's shared
                with AI Chat and cached locally.
              </p>
              <button
                type="button"
                onClick={startDownload}
                disabled={status !== 'idle' || !isWebGPUAvailable}
                className="w-full py-3 bg-accent text-slate-900 rounded-xl font-semibold hover:bg-accent/90 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
              >
                {(status as string) === 'downloading' ? 'Downloading...' : (status as string) === 'ready' ? 'Downloaded' : 'Download AI Model'}
              </button>
              {!isWebGPUAvailable && (
                <p className="text-xs text-red-400 mt-2">
                  WebGPU not available — server explanation shown above instead.
                </p>
              )}
            </div>
          )}

          {status === 'downloading' && (
            <div className="p-4 bg-blue-500/10 border border-blue-500/20 rounded-xl mb-4">
              <p className="text-sm text-blue-400 mb-2">Downloading AI model (~500 MB). This happens once per browser.</p>
              <div className="w-full bg-surface/50 rounded-full h-2 mb-2 overflow-hidden">
                <div
                  className="h-full bg-accent rounded-full transition-all duration-300"
                  style={{ width: `${Math.min(downloadProgress, 100)}%` }}
                />
              </div>
              <p className="text-xs text-muted">{downloadProgress}% downloaded</p>
            </div>
          )}

          {status === 'error' && (
            <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl mb-4">
              <p className="text-sm text-red-400 mb-2">{error}</p>
              <button
                type="button"
                onClick={retry}
                className="text-sm text-blue-400 hover:underline"
              >
                Retry download
              </button>
            </div>
          )}

          {/* Input area */}
          {status === 'ready' && (
            <div className="flex gap-2 border-t border-border pt-4">
              <input
                className="flex-1 px-3 py-2 bg-surface/50 border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-accent"
                type="text"
                placeholder="Ask about this chart..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.preventDefault();
                  if (e.key === 'Enter' && !sending) void handleSendMessage();
                }}
                disabled={sending}
              />
              <button
                type="button"
                disabled={sending || !input.trim()}
                onClick={() => void handleSendMessage()}
                className="px-4 py-2 bg-accent text-slate-900 rounded-xl font-semibold hover:bg-accent/90 disabled:opacity-60 disabled:cursor-not-allowed transition-colors text-sm"
              >
                {sending ? 'Sending...' : 'Send'}
              </button>
              <button
                type="button"
                onClick={resetChat}
                className="px-4 py-2 bg-surface border border-border rounded-xl text-sm text-muted hover:bg-surface/80 transition-colors"
              >
                Clear
              </button>
            </div>
          )}
        </div>

        <p className="text-xs text-muted text-center px-4 pb-2">
          Disclaimer: Arcametra AI provides general trading information only. Not financial advice.
        </p>
      </div>
    </div>
  );
}
