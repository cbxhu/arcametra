import { Card } from '../components/ui';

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
    <Card variant="elevated" className="neon-card-glow-sm">
      <div className="p-6">
        <div className="flex items-center gap-gutter-sm mb-gutter-md">
          <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">psychology</span>
          <h3 className="font-headline text-title-md text-dark-on-surface">Why this trade</h3>
        </div>
        <p className="font-body text-body-md text-dark-on-surface-variant leading-relaxed">{explanation}</p>
        <p className="font-body text-body-sm text-dark-on-surface-variant mt-gutter-md italic">
          This is a scenario outlook, not a prediction or financial advice. Markets can move either way.
        </p>
      </div>
    </Card>
  );
}