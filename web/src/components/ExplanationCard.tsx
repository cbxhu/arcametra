import { useState } from 'react';
import { Card, Collapsible, CollapsibleTrigger, CollapsibleContent } from '../components/ui';

interface ExplanationCardProps {
  explanation: string;
  direction: 'buy' | 'sell' | null;
  market: string;
}

interface CollapsibleSection {
  id: string;
  icon: string;
  iconColor: string;
  title: string;
  content: React.ReactNode;
}

/**
 * Explanation card: methodology deep dive.
 * Shows how the engine finds entries — no trade-specific text.
 * Always visible, not just when direction exists.
 */
export function ExplanationCard({ explanation, direction, market }: ExplanationCardProps) {
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    bias: true,
    structure: true,
    liquidity: true,
    entry: true,
    risk: true,
    news: true,
  });

  const sections: CollapsibleSection[] = [
    {
      id: 'bias',
      icon: 'trending_up',
      iconColor: 'text-dark-primary',
      title: 'HTF Bias & Multi-Timeframe',
      content: (
        <>
          <p className="mb-3"><strong className="text-dark-on-surface">Multi-timeframe aggregation:</strong> The engine ingests 1m candles and aggregates them into 15m, 1h, 4h, and 1d timeframes.</p>
          <p className="mb-3"><strong className="text-dark-on-surface">Higher-timeframe bias:</strong> The 1d and 4h timeframes establish the directional bias (bullish, bearish, or range). Only setups aligned with HTF bias are considered valid.</p>
          <p className="mb-3"><strong className="text-dark-on-surface">Bias alignment:</strong> Lower-timeframe setups must match the HTF bias direction. Counter-trend setups are filtered out.</p>
        </>
      ),
    },
    {
      id: 'structure',
      icon: 'timeline',
      iconColor: 'text-dark-secondary',
      title: 'Market Structure (BOS/CHoCH)',
      content: (
        <>
          <p className="mb-3"><strong className="text-dark-on-surface">Swing detection:</strong> Fractal-based swing high/low detection identifies market structure pivot points.</p>
          <p className="mb-3"><strong className="text-dark-on-surface">BOS (Break of Structure):</strong> Confirms trend continuation. Requires a candle close beyond the prior swing point in the trend direction.</p>
          <p className="mb-3"><strong className="text-dark-on-surface">CHoCH (Change of Character):</strong> Signals potential trend reversal. A close beyond the swing point opposite to the prior trend.</p>
          <p className="mb-3"><strong className="text-dark-on-surface">Structure hierarchy:</strong> Higher-timeframe structure (1D/4H) takes precedence. Lower-timeframe structure must align.</p>
        </>
      ),
    },
    {
      id: 'liquidity',
      icon: 'water_drop',
      iconColor: 'text-dark-tertiary',
      title: 'Liquidity Mapping & Sweeps',
      content: (
        <>
          <p className="mb-3"><strong className="text-dark-on-surface">Liquidity pools:</strong> Equal highs (resistance liquidity), equal lows (support liquidity), and swing-point liquidity are mapped top-down: 1D → 4H → 1H → 15m.</p>
          <p className="mb-3"><strong className="text-dark-on-surface">Sweep detection:</strong> A liquidity sweep occurs when price trades beyond a level and closes back inside. This is a prerequisite for valid entries.</p>
          <p className="mb-3"><strong className="text-dark-on-surface">Pool status:</strong> Each pool is tagged as untouched, swept, or taken. The setup flow: HTF bias → liquidity sweep → structure break (BOS/CHoCH) → entry.</p>
        </>
      ),
    },
    {
      id: 'entry',
      icon: 'layers',
      iconColor: 'text-dark-accent',
      title: 'Order Flow: OB, FVG & Entry Zones',
      content: (
        <>
          <p className="mb-3"><strong className="text-dark-on-surface">Order Blocks (OB):</strong> The last up-candle before a down-move (bearish OB) or last down-candle before an up-move (bullish OB). Represent institutional order clusters.</p>
          <p className="mb-3"><strong className="text-dark-on-surface">Fair Value Gaps (FVG):</strong> Three-candle patterns with a gap between candle 1's high/low and candle 3's low/high. Represent imbalance and often act as entry zones.</p>
          <p className="mb-3"><strong className="text-dark-on-surface">Premium/Discount:</strong> Price relative to the dealing range equilibrium. Longs in discount (below equilibrium), shorts in premium (above equilibrium).</p>
          <p className="mb-3"><strong className="text-dark-on-surface">Entry validation:</strong> Requires HTF bias alignment, liquidity sweep, structure break (BOS/CHoCH), and price entering OB/FVG in correct premium/discount area.</p>
        </>
      ),
    },
    {
      id: 'risk',
      icon: 'shield',
      iconColor: 'text-dark-error',
      title: 'Risk Management & Targets',
      content: (
        <>
          <p className="mb-3"><strong className="text-dark-on-surface">Stop placement:</strong> Beyond the invalidation structure — typically the swing point that would invalidate the setup (e.g., below bullish CHoCH candle for longs).</p>
          <p className="mb-3"><strong className="text-dark-on-surface">Target selection:</strong> Set at opposing liquidity pools (equal highs for longs, equal lows for shorts). TP1 = nearest opposing liquidity; TP2/TP3 extend to higher-timeframe liquidity.</p>
          <p className="mb-3"><strong className="text-dark-on-surface">R:R filtering:</strong> Only setups with R:R ≥ 1.5 are presented. Calculated as (target - entry) / (entry - stop) for longs, inverted for shorts.</p>
        </>
      ),
    },
    {
      id: 'news',
      icon: 'newspaper',
      iconColor: 'text-dark-tertiary',
      title: 'News Layer & Pause Rules',
      content: (
        <>
          <p className="mb-3"><strong className="text-dark-on-surface">High-impact USD news:</strong> NFP, CPI, FOMC, and similar events pause new entries for a window around the event time.</p>
          <p className="mb-3"><strong className="text-dark-on-surface">News states:</strong> none → upcoming → active → settling → cleared. During active/settling, new entries are blocked.</p>
          <p className="mb-3"><strong className="text-dark-on-surface">Existing setups:</strong> Remain visible but no new setups are generated until the news state clears.</p>
        </>
      ),
    },
  ];

  const toggleSection = (id: string) => {
    setExpandedSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <Card variant="elevated" className="neon-card-glow-sm">
      <div className="p-6">
        <h3 className="font-headline text-title-md text-dark-on-surface mb-gutter-md flex items-center gap-gutter-sm">
          <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">psychology</span>
          Analysis Methodology
        </h3>

        {sections.map((section) => (
          <Collapsible
            key={section.id}
            className="mb-gutter-sm"
            open={expandedSections[section.id]}
            onOpenChange={() => toggleSection(section.id)}
          >
            <CollapsibleTrigger className="flex items-center justify-between w-full px-4 py-3 font-label text-label-lg text-dark-on-surface hover:bg-dark-surface-container rounded-lg transition-colors">
              <span className="flex items-center gap-gutter-sm">
                <span className={`material-symbols-outlined text-title-md ${section.iconColor}`} aria-hidden="true">{section.icon}</span>
                {section.title}
              </span>
              <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant">
                {expandedSections[section.id] ? 'expand_less' : 'expand_more'}
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent className="px-4 pb-4 font-body text-body-md text-dark-on-surface-variant leading-relaxed">
              {section.content}
            </CollapsibleContent>
          </Collapsible>
        ))}

        <p className="font-body text-body-sm text-dark-on-surface-variant mt-gutter-md italic border-t border-dark-outline-variant pt-gutter-md">
          This is a scenario outlook, not a prediction or financial advice. Markets can move either way.
        </p>
      </div>
    </Card>
  );
}