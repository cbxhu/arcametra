import type { EngineLevel, EngineLiquidity, EngineOutput, EngineSetup, EngineZone } from '../lib/api';

/* ------------------------------------------------------------------ */
/* Types                                                              */
/* ------------------------------------------------------------------ */

export type OverlayKind = 'zone' | 'level' | 'liquidity' | 'structure' | 'setup';

export interface OverlayItem {
  id: string;
  kind: OverlayKind;
  subType: string;
  price: number; // primary price (for zones: midpoint of top/bottom)
  top?: number;  // zone top
  bottom?: number; // zone bottom
  mitigated?: boolean;
  swept?: boolean;
  ts?: string;   // timestamp for recency
  direction?: 'long' | 'short';
  priority: number; // lower = higher priority
  label: string;
  axisLabel: boolean;
  mergedFrom: string[];
}

export interface OverlayFilterInput {
  engineOutput: EngineOutput;
  lastPrice: number;
  atr: number;
  layers: { zones: boolean; structure: boolean; levels: boolean; liquidity: boolean };
  maxItems?: number; // default 8; 20 for "All"
}

export interface OverlayFilterOutput {
  items: OverlayItem[];
  axisLabels: OverlayItem[];
  entrySetup: OverlayItem | null;
}

/* ------------------------------------------------------------------ */
/* Constants                                                          */
/* ------------------------------------------------------------------ */

const MERGE_DISTANCE_ATR_MULT = 0.15; // merge items within 0.15 x ATR
const RELEVANCE_ATR_MULT = 3.0; // only items within +/- 3 x ATR of price
const DEFAULT_MAX_ITEMS = 8;
const ALL_MAX_ITEMS = 20;
const MAX_AXIS_LABELS = 3; // last price + entry/SL/TP only
const RECENT_CANDLES = 5; // show mitigated/swept items only within last ~5 candles

// Priority: lower = more important
const PRIORITY = {
  setup: 1,
  zoneFresh: 2,
  zoneMitigated: 5,
  pdhPdlPwhPwl: 3,
  liquidity: 4,
  supportResistance: 6,
  equilibrium: 7,
  structureOld: 8,
} as const;

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

function priceDistance(a: number, b: number): number {
  return Math.abs(a - b);
}

function isWithinAtr(price: number, lastPrice: number, atr: number): boolean {
  if (atr <= 0) return true;
  return priceDistance(price, lastPrice) <= RELEVANCE_ATR_MULT * atr;
}

function mergeDistance(atr: number): number {
  return MERGE_DISTANCE_ATR_MULT * atr;
}

/* ------------------------------------------------------------------ */
/* Normalize engine output into flat candidate list                  */
/* ------------------------------------------------------------------ */

function candidatesFromEngine(
  output: EngineOutput,
  lastPrice: number,
  atr: number,
  layers: OverlayFilterInput['layers'],
): OverlayItem[] {
  const cands: OverlayItem[] = [];
  const now = Date.now();

  // ---- Zones (FVG / OB) ----
  if (layers.zones) {
    output.zones.forEach((z, i) => {
      const mid = (z.top + z.bottom) / 2;
      if (!isWithinAtr(mid, lastPrice, atr)) return;
      const fresh = !z.mitigated;
      cands.push({
        id: `zone-${i}`,
        kind: 'zone',
        subType: z.type,
        price: mid,
        top: z.top,
        bottom: z.bottom,
        mitigated: z.mitigated,
        ts: z.startTs,
        direction: z.direction,
        priority: fresh ? PRIORITY.zoneFresh : PRIORITY.zoneMitigated,
        label: `${z.type.toUpperCase()}${z.mitigated ? ' (mitigated)' : ''}`,
        axisLabel: false,
        mergedFrom: [],
      });
    });
  }

  // ---- Levels (PDH/PDL/PWH/PWL, support, resistance, equilibrium) ----
  if (layers.levels) {
    output.levels.forEach((l, i) => {
      const typeLower = l.type.toLowerCase();
      const isPdhPdlPwhPwl =
        typeLower === 'pdh' || typeLower === 'pdl' || typeLower === 'pwh' || typeLower === 'pwl';
      const isEq = typeLower === 'equilibrium';
      if (!isWithinAtr(l.price, lastPrice, atr)) return;
      cands.push({
        id: `level-${i}`,
        kind: 'level',
        subType: l.type,
        price: l.price,
        priority: isPdhPdlPwhPwl
          ? PRIORITY.pdhPdlPwhPwl
          : isEq
            ? PRIORITY.equilibrium
            : PRIORITY.supportResistance,
        label: l.type.toUpperCase(),
        axisLabel: false,
        mergedFrom: [],
      });
    });
  }

  // ---- Liquidity (equal highs/lows) ----
  if (layers.liquidity) {
    output.liquidity.forEach((liq, i) => {
      if (!isWithinAtr(liq.price, lastPrice, atr)) return;
      cands.push({
        id: `liq-${i}`,
        kind: 'liquidity',
        subType: liq.swept ? 'swept' : 'liq',
        price: liq.price,
        swept: liq.swept,
        priority: PRIORITY.liquidity,
        label: liq.swept ? 'SWEPT' : 'LIQ',
        axisLabel: false,
        mergedFrom: [],
      });
    });
  }

  // ---- Structure (BOS / CHoCH) ----
  if (layers.structure) {
    output.structure.forEach((ev, i) => {
      if (!isWithinAtr(ev.price, lastPrice, atr)) return;
      cands.push({
        id: `struct-${i}`,
        kind: 'structure',
        subType: ev.type,
        price: ev.price,
        ts: ev.ts,
        priority: PRIORITY.structureOld,
        label: ev.type,
        axisLabel: false,
        mergedFrom: [],
      });
    });
  }

  // ---- Setups (entry / stop / tp) ----
  output.setups.forEach((setup, si) => {
    const setupPri = PRIORITY.setup;
    const dir = setup.direction;
    const rr = setup.rr;

    // Entry line
    if (isWithinAtr(setup.entry, lastPrice, atr)) {
      cands.push({
        id: `setup-${si}-entry`,
        kind: 'setup',
        subType: 'entry',
        price: setup.entry,
        direction: dir,
        priority: setupPri,
        label: `${dir.toUpperCase()} ENTRY ${rr.toFixed(1)}R`,
        axisLabel: true,
        mergedFrom: [],
      });
    }
    // Stop line
    if (isWithinAtr(setup.stop, lastPrice, atr)) {
      cands.push({
        id: `setup-${si}-stop`,
        kind: 'setup',
        subType: 'stop',
        price: setup.stop,
        direction: dir,
        priority: setupPri,
        label: 'SL',
        axisLabel: true,
        mergedFrom: [],
      });
    }
    // TP lines
    setup.targets.forEach((tp, ti) => {
      if (isWithinAtr(tp, lastPrice, atr)) {
        cands.push({
          id: `setup-${si}-tp${ti}`,
          kind: 'setup',
          subType: 'tp',
          price: tp,
          direction: dir,
          priority: setupPri,
          label: `TP${setup.targets.length > 1 ? ti + 1 : ''}`,
          axisLabel: true,
          mergedFrom: [],
        });
      }
    });
  })

  return cands;
}

/* ------------------------------------------------------------------ */
/* Drop rules                                                         */
/* ------------------------------------------------------------------ */

function applyDropRules(
  cands: OverlayItem[],
  output: EngineOutput,
  lastPrice: number,
  atr: number,
): OverlayItem[] {
  // Keep only the latest 2 BOS/CHoCH structure events
  const structureEvents = output.structure.slice(-2);
  const recentStructPrices = new Set(structureEvents.map((e) => e.price));

  // For mitigated zones and swept liquidity, we need to know if they're recent.
  // Since we don't have candle indices, we use timestamp proximity to lastPrice time.
  // We keep mitigated/swept items only if they're within the relevance window anyway
  // (already filtered by isWithinAtr during candidate collection).

  return cands.filter((c) => {
    // Drop structure older than latest 2 BOS/CHoCH
    if (c.kind === 'structure') {
      return recentStructPrices.has(c.price);
    }
    // Mitigated zones and swept liquidity are kept but deprioritized
    // (they're already within ATR relevance window)
    return true;
  });
}

/* ------------------------------------------------------------------ */
/* Merge nearby items                                                 */
/* ------------------------------------------------------------------ */

function mergeNearbyItems(cands: OverlayItem[], atr: number): OverlayItem[] {
  if (cands.length === 0) return [];
  const dist = mergeDistance(atr);
  const sorted = [...cands].sort((a, b) => a.price - b.price);
  const merged: OverlayItem[] = [];

  let current: OverlayItem | null = null;

  for (const cand of sorted) {
    if (current === null) {
      current = { ...cand };
      continue;
    }

    // Can we merge? Only merge same-kind items, or zone-with-level if very close.
    const sameKind = current.kind === cand.kind;
    const closeEnough = priceDistance(current.price, cand.price) <= dist;

    if (sameKind && closeEnough) {
      // Merge into current: keep higher priority (lower number), combine labels
      if (cand.priority < current.priority) {
        current = {
          ...cand,
          mergedFrom: [...current.mergedFrom, current.id],
          id: current.id,
        };
      } else {
        current = {
          ...current,
          mergedFrom: [...current.mergedFrom, cand.id],
        };
      }
      // Average the price
      current.price = (current.price + cand.price) / 2;
      if (current.top !== undefined && cand.top !== undefined) {
        current.top = (current.top + cand.top) / 2;
      }
      if (current.bottom !== undefined && cand.bottom !== undefined) {
        current.bottom = (current.bottom + cand.bottom) / 2;
      }
      current.label = combineLabels(current.label, cand.label);
    } else {
      merged.push(current);
      current = { ...cand };
    }
  }
  if (current !== null) merged.push(current);

  return merged;
}

function combineLabels(a: string, b: string): string {
  if (a === b) return a;
  // Combine with priority order: setup > zone > level > liquidity > structure
  return `${a} + ${b}`;
}

/* ------------------------------------------------------------------ */
/* Rank and cap                                                       */
/* ------------------------------------------------------------------ */

function rankAndCap(
  items: OverlayItem[],
  maxItems: number,
): OverlayItem[] {
  return items
    .sort((a, b) => a.priority - b.priority || a.price - b.price)
    .slice(0, maxItems);
}

/* ------------------------------------------------------------------ */
/* Main filter                                                        */
/* ------------------------------------------------------------------ */

export function overlayFilter(input: OverlayFilterInput): OverlayFilterOutput {
  const {
    engineOutput,
    lastPrice,
    atr,
    layers,
    maxItems = DEFAULT_MAX_ITEMS,
  } = input;

  // 1. Collect candidates
  const cands = candidatesFromEngine(engineOutput, lastPrice, atr, layers);

  // 2. Apply drop rules
  const dropped = applyDropRules(cands, engineOutput, lastPrice, atr);

  // 3. Merge nearby items
  const merged = mergeNearbyItems(dropped, atr);

  // 4. Rank and cap
  const capped = rankAndCap(merged, maxItems);

  // 5. Determine axis labels: only last price + entry/SL/TP setups, capped at MAX_AXIS_LABELS.
  const axisLabels = capped.filter((i) => i.axisLabel).slice(0, MAX_AXIS_LABELS);

  // 6. Entry setup: the highest-priority setup item (if any)
  const entrySetup = capped.find((i) => i.kind === 'setup' && i.subType === 'entry') ?? null;

  return {
    items: capped,
    axisLabels,
    entrySetup,
  };
}
