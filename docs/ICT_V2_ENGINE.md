# ICT v2 isolated engine

This directory is a parallel research implementation. It is not imported by the live analysis route, does not replace the current ICT engine, and cannot create customer-facing or billable setups.

## Baseline sequence

The first deterministic model implements the research reference's most testable sequence:

1. Confirm a swing only after its right-side bars close.
2. Record a liquidity sweep only when a later candle wicks beyond a previously confirmed swing pool and closes back inside.
3. Require a later close through the opposing confirmed swing, measurable directional displacement, and a same-leg three-candle FVG.
4. Wait for a later candle to retrace into that FVG and close inside it.
5. Put invalidation beyond the sweep extreme.
6. Target the nearest previously confirmed opposing swing-liquidity pool.
7. Reject the setup if structural risk, minimum 2R, or the existing XAUUSD/crypto target-distance policy fails.

All events use the selected timeframe's candles. There is no higher-timeframe override in this baseline. A later MTF layer must be separately timestamped and may provide context/objectives only.

## Causality and testing

- Swings are timestamped when right-side confirmation completes, not at the earlier pivot candle.
- A setup cannot use candles after its event/entry timestamp.
- Historical replay includes a 60% training/context segment, 20% validation segment, and final 20% chronological holdout. No thresholds are tuned on the holdout.
- If one OHLC candle touches both stop and target, the backtest counts a loss.
- Close-triggered entries are assumed filled at the signal candle close; spread, fees, slippage, funding and partial fills are not yet modelled.
- Trades still open at the holding limit are marked to the final allowed candle close and their realized R is included. Entries with no later evaluation candle are censored, not silently dropped into the win/loss sample.
- The archived data fixture is a read-only snapshot of the project's existing `public.candles` table captured 2026-12-21. It contains XAUUSD 15m/1h and BTCUSD 15m candles. It does not contain 1m history.
- The archive includes data gaps and flat candles. The historical test reports these rather than silently filling or fabricating candles.

## Scope limits

This is the first independently testable baseline, not a claim that every ICT model is implemented. Separate concept primitives now cover CISD, body-based OB, premium/discount, OTE, BPR overlap, IFVG close-through/retest, Turtle Soup failed-breakout classification, and New York Silver Bullet windows. These primitives are not yet independent executable entry models. Full lifecycle models for Silver Bullet, Turtle Soup, breaker/Unicorn, BOS continuation, richer internal/external liquidity hierarchy, and multi-timeframe context remain follow-on work. Each must have separate definitions and historical tests before it can be enabled.

The backtest remains diagnostic: the available archive is short and lacks 1m history, and execution costs are excluded. Do not infer profitability from passing tests or a small holdout. Do not integrate this engine into production until it has passed causal replay, historical holdout, realistic execution-cost, walk-forward, and independent review gates.
