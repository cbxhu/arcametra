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
    <div className="local-explanation">
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => setIsOpen(true)}
      >
        Explanation
      </button>
      <span className="muted-sm">
        Opens an on-device AI chat about this chart (~500 MB model, downloaded once, shared with AI Chat).
      </span>
      {serverExplanation && (
        <p className="muted-sm">{serverExplanation}</p>
      )}
      {!serverExplanation && (
        <p className="muted-sm">
          Run <strong>"Save &amp; Run Analysis"</strong> for a server explanation, or click <strong>"Explanation"</strong>
          for an on-device AI chat summary.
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
