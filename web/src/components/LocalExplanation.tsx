import { useState } from 'react';
import type { EngineOutput } from '../lib/api';
import { ExplanationChat } from './ExplanationChat';

interface LocalExplanationProps {
  symbol: string;
  timeframe: string;
  engineOutput: EngineOutput | null;
  serverExplanation?: string | null;
}

export function LocalExplanation({
  symbol,
  timeframe,
  engineOutput,
  serverExplanation,
}: LocalExplanationProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="local-explanation space-y-2">
      <button
        type="button"
        className="flex items-center gap-2 btn btn-primary btn-sm"
        onClick={() => setIsOpen(true)}
      >
        <svg className="w-3 h-3" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
        Explanation
      </button>
      <span className="muted-sm">
        Opens an on-device AI chat about this chart (~500 MB model, downloaded once, shared with AI Chat).
      </span>
      {serverExplanation && (
        <div className="p-3 rounded-xl border border-border/50 bg-surface/30">
          <p className="text-xs font-semibold text-muted uppercase tracking-wider mb-1">
            Server analysis
          </p>
          <p className="text-sm">{serverExplanation}</p>
        </div>
      )}
      {!serverExplanation && (
        <p className="muted-sm">
          Run <strong className="text-text">"Save &amp; Run Analysis"</strong> for a server explanation, or click{" "}
          <strong className="text-text">"Explanation"</strong> for an on-device AI chat summary.
        </p>
      )}
      <ExplanationChat
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        symbol={symbol}
        timeframe={timeframe}
        engineOutput={engineOutput}
        serverExplanation={serverExplanation}
      />
    </div>
  );
}
