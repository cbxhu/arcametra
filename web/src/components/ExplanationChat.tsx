import { useCallback, useState } from 'react';
import { useAuthContext } from '../App';
import type { EngineOutput } from '../lib/api';
import { useWebLLMChat, type ChatEngine } from '../lib/useWebLLMChat';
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
  const { session } = useAuthContext();
  const accessToken = session?.access_token ?? '';
  const {
    engine,
    engineReason,
    cloudNoteShown,
    status,
    downloadProgress,
    error,
    isWebGPUAvailable,
    startDownload,
    sendMessage,
    retry,
    reset,
    debugInfo,
  } = useWebLLMChat(accessToken);

  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; content: string; engine?: ChatEngine }[]>([]);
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

  const [chatError, setChatError] = useState<string | null>(null);

  const handleSendMessage = useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    const userMsg = { role: 'user' as const, content: trimmed };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);
    setChatError(null);

    const chartSummary = JSON.stringify({
      trend: engineOutput?.trend ?? 'range',
      levels: engineOutput?.levels?.slice(0, 8) ?? [],
      zones: engineOutput?.zones?.slice(0, 8) ?? [],
      liquidity: engineOutput?.liquidity?.slice(0, 8) ?? [],
      structure: engineOutput?.structure?.slice(-8) ?? [],
      setups: engineOutput?.setups?.slice(0, 3) ?? [],
    });

    try {
      const { text, engine: usedEngine } = await sendMessage(SYSTEM_PROMPT, [...messages, userMsg], chartSummary);
      setMessages((prev) => [...prev, { role: 'assistant', content: text, engine: usedEngine }]);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Cloud chat failed.';
      let displayError = message;
      try {
        const parsed = JSON.parse(message);
        if (parsed.code) {
          displayError = `${parsed.code}: ${parsed.message || message}`;
        }
      } catch {
        // Not JSON, use message as-is
      }
      setChatError(displayError);
    } finally {
      setSending(false);
    }
  }, [input, sending, messages, sendMessage, engineOutput, symbol, timeframe]);

  const resetChat = useCallback(() => {
    setMessages([]);
    reset();
  }, [reset]);

  const showCloudNote = cloudNoteShown && engine === 'cloud';

  const statusVariant = (status: string) => {
    if (status === 'ready') return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20 badge-pulse';
    if (status === 'downloading') return 'text-blue-400 bg-blue-500/10 border-blue-500/20 badge-pulse-blue';
    if (status === 'error') return 'text-red-400 bg-red-500/10 border-red-500/20 badge-pulse';
    return 'text-slate-400 bg-slate-500/10 border-slate-500/20';
  };

  const isDebug = typeof window !== 'undefined' && window.location.search.includes('debug=1');

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      role="dialog"
      aria-modal="true"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-in fade-in"
        onClick={onClose}
      />
      {/* Dialog */}
      <div
        className="relative w-full max-w-2xl max-h-[90vh] bg-card border border-border rounded-2xl shadow-2xl flex flex-col animate-in zoom-in slide-in-from-top-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-5 border-b border-border bg-surface/50">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-accent via-purple-500 to-blue-500 flex items-center justify-center">
              <Bot className="w-4 h-4 text-slate-900" />
            </div>
            <h2 className="text-lg font-semibold text-gradient">Chart Explanation</h2>
          </div>
          <button type="button" onClick={onClose} className="text-muted hover:text-text">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {/* Server explanation (if available) */}
          {serverExplanation && (
            <div className="mb-5 p-4 rounded-2xl border border-border/50 bg-surface/30 animate-in fade-in slide-in-from-left-4">
              <p className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">
                Server analysis
              </p>
              <p className="text-sm leading-relaxed">{serverExplanation}</p>
            </div>
          )}

          {/* Chat messages */}
          <div className="h-64 overflow-y-auto border border-border rounded-2xl bg-surface/50 p-4 mb-5 space-y-4">
            {messages.length === 0 && !serverExplanation && (
              <p className="text-muted text-sm text-center py-8">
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
                  className={`max-w-[85%] px-4 py-2.5 rounded-2xl ${
                    msg.role === 'user'
                      ? 'bg-gradient-to-br from-accent to-blue-600 text-slate-900 rounded-tl-none shadow-lg shadow-accent/25'
                      : 'bg-surface border border-border rounded-tr-none'
                  }`}
                >
                  <p className="text-sm leading-relaxed">{msg.content}</p>
                  {msg.role === 'assistant' && msg.engine && (
                    <p className={`text-[10px] uppercase tracking-wider mt-1 ${
                      msg.engine === 'on-device'
                        ? 'text-emerald-400 font-semibold'
                        : 'text-blue-400 font-semibold'
                    }`}>
                      {msg.engine === 'on-device' ? 'On-device' : 'Cloud'}
                    </p>
                  )}
                  {msg.role === 'assistant' && msg.engine === 'cloud' && showCloudNote && i === messages.length - 1 && (
                    <p className="text-[10px] text-blue-300 mt-1">
                      Cloud mode sends your messages to our server and NVIDIA's API.
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Download status */}
          {status === 'idle' && (
            <div className="p-5 rounded-2xl border border-dashed border-border bg-surface/50 mb-5 text-center animate-in fade-in slide-in-from-bottom-4">
              <p className="text-muted text-sm mb-3">
                The on-device AI model (~500 MB) runs in your browser via WebGPU. Download once — it's shared
                with AI Chat and cached locally.
              </p>
              <button
                type="button"
                onClick={startDownload}
                disabled={status !== 'idle' || !isWebGPUAvailable}
                className="w-full py-3.5 btn-primary text-sm font-semibold"
              >
                Enable on-device AI
              </button>
              {!isWebGPUAvailable && (
                <p className="text-xs text-red-400 mt-3">
                  WebGPU not available — server explanation shown above instead.
                </p>
              )}
            </div>
          )}

          {status === 'downloading' && (
            <div className="p-5 rounded-2xl border border-blue-500/20 bg-blue-500/5 mb-5">
              <p className="text-sm text-blue-400 mb-3">Downloading AI model (~500 MB). This happens once per browser.</p>
              <div className="w-full h-2.5 rounded-full bg-surface border border-border mb-2 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-accent to-blue-600 rounded-full transition-all duration-300 animate-[shimmer_1.5s_infinite]"
                  style={{ width: `${Math.min(downloadProgress, 100)}%` }}
                />
              </div>
              <p className="text-xs text-muted">{downloadProgress}% downloaded</p>
            </div>
          )}

          {status === 'error' && (
            <div className="p-5 rounded-2xl border border-red-500/20 bg-red-500/5 mb-5">
              <p className="text-sm text-red-400 mb-3">{error}</p>
              <button
                type="button"
                onClick={retry}
                className="text-sm text-blue-400 hover:underline font-medium"
              >
                Retry download
              </button>
              <p className="text-xs text-muted mt-3">
                Cloud chat is still available — send a message to use it.
              </p>
            </div>
          )}

          {chatError && (
            <div className="p-4 rounded-xl border border-red-500/20 bg-red-500/5 mb-4">
              <p className="text-sm text-red-400 font-medium mb-1">Chat error</p>
              <p className="text-xs text-red-300 break-words">{chatError}</p>
            </div>
          )}

          {/* Input area */}
          <div className="flex gap-2 border-t border-border pt-4">
            <input
              className="flex-1 px-4 py-3 rounded-xl bg-surface border border-border text-sm focus:outline-none focus:ring-2 focus:ring-accent transition-all duration-200"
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
              className="px-5 py-3 btn-primary text-sm font-semibold"
            >
              {sending ? 'Sending...' : 'Send'}
            </button>
            <button
              type="button"
              onClick={resetChat}
              className="px-5 py-3 rounded-xl bg-surface border border-border text-sm text-muted hover:bg-surface/80 transition-colors"
            >
              Clear
            </button>
          </div>
        </div>

        <p className="text-xs text-muted text-center px-4 pb-2">
          Disclaimer: Arcametra AI provides general trading information only. Not financial advice.
        </p>

        {isDebug && (
          <div className="p-3 rounded-xl bg-surface border border-border/30 text-xs text-muted">
            <div className="font-semibold mb-1">Debug (chat):</div>
            <div className="break-all">{debugInfo}</div>
          </div>
        )}
      </div>
    </div>
  );
}
