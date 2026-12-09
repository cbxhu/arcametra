# Arcametra ICT/SMC Engine Definitions

This document defines the exact rules for all ICT/SMC concepts used in the engine.
All definitions are **deterministic** and operate on **closed candles only**.
Provisional marks (on forming candles) carry `status="provisional"` and are **never persisted**.

---

## 1. Market Structure

### 1.1 Fractal Swings
- **Swing High**: Candle `i` where `high[i] > high[i-n...i-1]` AND `high[i] >= high[i+1...i+n]` (default `n=3`).
- **Swing Low**: Candle `i` where `low[i] < low[i-n...i-1]` AND `low[i] <= low[i+1...i+n]`.

### 1.2 BOS (Break of Structure)
- **Bullish BOS**: Close breaks **above** the most recent swing high **while trend is bullish** (or range).
- **Bearish BOS**: Close breaks **below** the most recent swing low **while trend is bearish** (or range).
- **Confirmation**: Candle close only. Wick beyond does not count.
- **Trend update**: BOS continues the current trend (bullish BOS → trend stays bullish).

### 1.3 CHoCH (Change of Character)
- **Bullish CHoCH**: Close breaks **above** the most recent swing high **while trend is bearish**.
- **Bearish CHoCH**: Close breaks **below** the most recent swing low **while trend is bullish**.
- **Confirmation**: Candle close only.
- **Trend update**: CHoCH reverses the trend (bearish CHoCH → trend becomes bullish).

### 1.4 MSS (Market Structure Shift) — Enhanced CHoCH
- **Definition**: A CHoCH **with displacement** (strong momentum candle).
- **Displacement criteria** (all must pass):
  1. Candle body > 1.5 × ATR(14)
  2. Candle closes in top 30% (bullish) / bottom 30% (bearish) of its range
  3. Volume > 1.2 × 20-period average volume
- **MSS > CHoCH**: MSS is a higher-confidence trend reversal signal.
- **MSS never contradicts HTF bias**: If 1H MSS is bullish but 4H bias is bearish, the MSS is flagged as "counter-trend" and requires stronger confirmation.

### 1.5 CISD (Candlestick In Sequence Displacement)
- **Trigger**: A run of ≥3 consecutive same-direction candles (bullish = close > open, bearish = close < open).
- **Signal**: The **first close beyond the OPEN of the first candle in the run**.
- **Example (bullish CISD)**:
  - Candle 1: open=100, close=102 (green)
  - Candle 2: open=102, close=103 (green)
  - Candle 3: open=103, close=104 (green)
  - Candle 4: close > 100 (open of candle 1) → CISD confirmed
- **Use**: Early trend continuation signal, often precedes BOS.

---

## 2. Liquidity

### 2.1 Liquidity Pool Sources (1H, 4H, 1D only — **never 15m**)
| Source | Description | Timeframes |
|--------|-------------|------------|
| `swing_high` / `swing_low` | Distinct fractal swing | 1H, 4H, 1D |
| `equal_highs` / `equal_lows` | ≥2 touches within tolerance | 1H, 4H, 1D |
| `pdh` / `pdl` | Previous day high/low | 1H, 4H, 1D |
| `pwh` / `pwl` | Previous week high/low | 4H, 1D |
| `session_high` / `session_low` | Asia (00-08), London (08-16), NY (13-21) UTC | 1H, 4H |

### 2.2 Pool Status (CLOSED CANDLES ONLY)
| Status | Definition |
|--------|------------|
| `untouched` | Price has never wicked beyond the level. |
| `swept` | Wick wicked beyond the level, but candle **closed back inside**. |
| `taken` | Candle **closed beyond** the level. |

**Status transitions**: `untouched` → `swept` → `taken` (one-way, never reverts).

### 2.3 Pool Weight (Ranking Heuristic — NOT Probability)
| Timeframe | Base Weight |
|-----------|-------------|
| 1D | 4.0 |
| 4H | 3.0 |
| 1H | 2.0 |
| 15m (internal trigger) | 0.5 |

**Bonuses**:
- Equal highs/lows: `+0.5 × (touches - 1)` per extra touch.
- Swept/taken pools: weight = **0** (excluded from ranked view).

**Ranking**: Weight descending → nearness to current price ascending.

---

## 3. Zones (FVG / Order Block)

### 3.1 Fair Value Gap (FVG)
- **Bullish FVG**: `candle[i].high < candle[i+2].low` → gap = `[candle[i+2].low, candle[i].high]`
- **Bearish FVG**: `candle[i].low > candle[i+2].high` → gap = `[candle[i+2].high, candle[i].low]`
- **Mitigation**: Price trades back into the gap (low ≤ top for bullish, high ≥ bottom for bearish).

### 3.2 Order Block (OB)
- **Bullish OB**: Last **bearish** candle (close < open) before a bullish BOS/CHoCH, within 12 candles lookback.
- **Bearish OB**: Last **bullish** candle (close > open) before a bearish BOS/CHoCH, within 12 candles lookback.
- **Zone**: `[min(open,close), max(open,close)]` of the OB candle.
- **Mitigation**: Price trades beyond the far edge (low ≤ bottom for bullish, high ≥ top for bearish).

---

## 4. Dealing Range (Premium / Discount / Equilibrium)

- **High**: Most recent swing high (or highest high since that swing).
- **Low**: Most recent swing low (or lowest low since that swing).
- **Equilibrium**: `(High + Low) / 2`
- **Premium**: Price > Equilibrium (short bias)
- **Discount**: Price < Equilibrium (long bias)
- **Equilibrium zone**: Acts as support/resistance magnet.

---

## 5. Entry Models (State Machines)

All models share stages: `idle → swept → mss → awaiting_retrace → zone_touched → triggered → invalidated`.
Minimum **1:2 R:R** enforced at `triggered` stage.

### 5.1 ICT 2022 (Sweep → MSS → FVG/OB Retrace)
1. **idle**: Wait for liquidity sweep (1H/4H/1D pool swept).
2. **swept**: Pool swept confirmed on closed candle.
3. **mss**: CHoCH with displacement (MSS) in reversal direction.
4. **awaiting_retrace**: Price retraces into unmitigated FVG or OB in discount (long) / premium (short).
5. **zone_touched**: Price wicks into zone (not yet mitigated).
6. **triggered**: Close inside zone → entry at close (or zone edge if not yet touched). Stop beyond sweep extreme. TP = nearest opposing HTF pool.
7. **invalidated**: Zone mitigated before trigger, or price moves against setup beyond stop.

### 5.2 Silver Bullet (NY Session Specific)
- **Window**: NY session 10:00-11:00 ET (14:00-15:00 UTC standard, 13:00-14:00 UTC DST).
- **Pre-condition**: 1H sweep during Asian/London session.
- **Trigger**: MSS on 15m **within the Silver Bullet window**.
- **Entry**: Retrace to 15m FVG/OB in correct half.
- **DST Handling**: Engine receives `isDST: boolean` from server; adjusts window automatically.

### 5.3 Unicorn (Breaker + FVG)
- **Pre-condition**: Breaker level (broken swing that held as S/R) exists on 1H/4H.
- **Trigger**: Price sweeps liquidity → MSS → retrace into FVG that **overlaps** the breaker zone.
- **Entry**: FVG touch + breaker confluence.
- **Stop**: Beyond sweep extreme.
- **TP**: Opposing HTF pool.

### 5.4 Turtle Soup (Failed Breakout)
- **Pre-condition**: Clear swing high/low with liquidity above/below.
- **Trigger**: Price breaks swing (fakeout) → closes back inside within 3 candles → CHoCH in opposite direction.
- **Entry**: Retrace to 50% of fakeout candle (equilibrium of the trap).
- **Stop**: Beyond fakeout extreme.
- **TP**: Opposing HTF pool (often the other side of the range).

---

## 6. Provisional vs Confirmed Marks

| Aspect | Confirmed (update) | Provisional (preview) |
|--------|-------------------|----------------------|
| **Trigger** | Candle closes (`x=true`) | Every tick of forming candle |
| **Status** | `fresh` \| `tested` \| `mitigated` \| `invalidated` | `provisional` |
| **Persistence** | Cached, served via API, used in backtester | **Never persisted**, never counted toward quota |
| **Repainting** | **Never** — `confirmedAt` immutable | Allowed — disappears on invalidation |
| **Display** | Solid lines, full opacity | Dashed lines, "forming" label, lower opacity |
| **TTL** | Until status changes | Auto-cleanup after 5 min (configurable) |

---

## 7. Top-Down Analysis Order

1. **1D** (highest): Bias, dealing range, major pools. If < 60 bars → `limitedData: true`, no bias claimed.
2. **4H**: Refines bias (cannot contradict 1D without flag). POIs near 1D pools.
3. **1H**: Identifies the pool to be swept. POIs near 4H/1D pools.
4. **15m** (LTF): After 1H sweep, requires MSS → entry at OB/FVG. Internal triggers only (CHoCH/BOS = `internal_trigger`, weight 0.5).

**Contradiction flag**: If lower TF bias opposes higher TF, `htfAligned = false` on markers, confidence reduced.

---

## 8. Free-Tier Compliance Rules

- **Server**: Compute once per closed candle per symbol+timeframe in `/tick` path. Cache keyed by `symbol|15m|lastCandleTime`. Lookback ≤ 500 bars/TF. CPU < 1s total.
- **Browser (Worker)**: Incremental `update()` on closed candle, `preview()` on forming candle. No server round-trip for provisional marks.
- **No new Supabase reads/writes**. No new server WebSockets/SSE. No new polling.
- **Payload**: `< 20 KB` gzipped. ETag/304 on `/api/analyze`.

---

## 9. Testing Requirements

### 9.1 No-Lookahead
```
Given candles[0..N]
When analyze(candles[0..N]) → markers_N
And analyze(candles[0..N+10]) → markers_Nplus10
Then markers_N === markers_Nplus10[0..N] (identical confirmed markers)
```

### 9.2 Provisional Marks
- Never appear in `confirmedMarkers` array.
- Never increment analysis quota.
- Disappear when candle closes without confirmation.

### 9.3 State Machines
- Each stage transition tested with exact candle sequences.
- Invalidated state is terminal (no recovery).

### 9.4 Worker Messaging
- `update` message → confirmed markers returned.
- `preview` message → provisional markers returned.
- `topDown` message → HTF context updated.

### 9.5 Delta/CVD Math
- Fixed sample trades → exact delta/CVD per candle verified.

### 9.6 Backtester
- Run per model before/after changes.
- Report: win rate, avg RR, profit factor, max DD vs baseline.
- **Model not enabled by default unless it beats baseline out-of-sample**.

---

## 10. Configuration Constants (Single Source)

All weights, thresholds, session times in `server/src/engine/core.ts` → `DEFAULT_ENGINE_CONFIG`.

| Constant | Default | Description |
|----------|---------|-------------|
| `lookback` | 500 | Max bars per timeframe |
| `swingSize` | 3 | Fractal swing lookback |
| `atrPeriod` | 14 | ATR period |
| `poolWeight1D` | 4 | 1D pool base weight |
| `poolWeight4H` | 3 | 4H pool base weight |
| `poolWeight1H` | 2 | 1H pool base weight |
| `poolWeightInternal` | 0.5 | 15m trigger weight |
| `equalClusterToleranceAtrFraction` | 0.25 | Equal highs/lows clustering |
| `equalClusterMinAtrMultiplier` | 0.0005 | Min tolerance as % of price |
| `minEqualTouches` | 2 | Min touches for equal cluster |
| `touchBonusWeight` | 0.5 | Weight bonus per extra touch |
| `min1dBarsForBias` | 60 | Min 1D bars for valid bias |
| `sessions.asia` | 0-8 UTC | Asia session |
| `sessions.london` | 8-16 UTC | London session |
| `sessions.ny` | 13-21 UTC | NY session |
| `provisionalTtlMs` | 300000 | Provisional marker TTL (5 min) |

---

## 11. Version History

| Version | Date | Changes |
|---------|------|---------|
| 1.0 | 2024-12 | Initial definitions: BOS, CHoCH, MSS, CISD, liquidity pools, entry models, provisional marks, top-down flow. |