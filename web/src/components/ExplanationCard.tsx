interface ExplanationCardProps {
  explanation: string;
  direction: 'buy' | 'sell' | null;
}

/**
 * Explanation card: plain English, max 6 sentences.
 * Generated from template using only engine output fields.
 */
export function ExplanationCard({ explanation, direction }: ExplanationCardProps) {
  if (!direction) {
    return null;
  }

  return (
    <div className="explanation-card">
      <h3>Why this trade</h3>
      <p>{explanation}</p>
      <p className="disclaimer">
        This is a scenario outlook, not a prediction or financial advice. Markets can move either way.
      </p>
    </div>
  );
}