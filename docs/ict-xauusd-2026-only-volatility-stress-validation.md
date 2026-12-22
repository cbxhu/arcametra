# XAUUSD 2026-Only Volatility Stress Validation

## Scope

This report uses only the uploaded `DAT_MT_XAUUSD_M1_2026_YTD.csv` dataset. No 2015-2024 data or 2025 data is mixed into these measurements.

- Source coverage: 2026-01-01 18:00 through 2026-11-13 16:58 (UTC as represented in the file).
- Parsed rows: 309,251.
- Unique timestamped M1 candles: 309,249 (2 duplicate timestamps removed).
- Invalid OHLC candles: 0.
- Timestamp gaps greater than one minute: 247; these include market closures and must not be treated as fabricated candles.
- M15 bars are aggregated from complete groups of 15 M1 candles. ATR uses the engine's simple mean of the most recent 14 true ranges.

## Observed volatility

| Period | M1 ATR14 median | M1 ATR14 P90 | M15 ATR14 median | M15 ATR14 P90 |
|---|---:|---:|---:|---:|
| Jan 2026 | 2.18 | 5.84 | 9.20 | 21.80 |
| Feb 2026 | 3.03 | 8.18 | 13.06 | 33.32 |
| Mar 2026 | 3.46 | 7.14 | 14.68 | 27.29 |
| Apr 2026 | 2.28 | 4.16 | 9.93 | 16.53 |
| May 2026 | 2.03 | 3.62 | 8.90 | 13.83 |
| Jun 2026 | 2.16 | 3.91 | 9.38 | 14.74 |
| Jul 2026 | 1.72 | 2.98 | 7.41 | 11.53 |
| Aug 2026 | 1.87 | 3.38 | 8.14 | 13.05 |
| Sep 2026 | 1.88 | 3.13 | 7.97 | 12.10 |
| Oct 2026 | 1.51 | 2.59 | 6.68 | 9.88 |
| Nov 2026* | 1.70 | 3.05 | 7.58 | 12.14 |

*November is partial through November 13.*

## Existing Gold minimum-target formulas tested against 2026

- M1: `max($6.50, 4 × M1 ATR14)`
- M15: `max($9.50, 2 × M15 ATR14)`

| Metric | M1 | M15 |
|---|---:|---:|
| Median minimum distance | $8.27 | $17.74 |
| P90 minimum distance | $17.68 | $34.47 |
| P95 minimum distance | $23.84 | $45.51 |
| P99 minimum distance | $44.99 | $89.37 |
| Maximum observed minimum distance | $260.18 | $176.18 |
| Bars above fixed floor | 69.92% | 97.12% |

The maximums occurred during the exceptionally wide January 29 volatility burst. They are not normal target sizes; they show that the uncapped ATR formula responds strongly to extreme conditions. Do not lower or cap these multipliers without signal-level replay evidence.

## Interpretation and limits

1. The selected-timeframe ATR formulas are materially different for M1 and M15 and respond to the actual 2026 volatility regime.
2. February and March are the priority high-volatility stress periods; July through October provide lower-volatility checks.
3. This is a candle-quality and volatility-sizing validation, **not** proof of profitable setup detection. It does not establish win rate, expectancy, signal parity, or target-hit rates.
4. The production-engine full-history versus bounded-history signal replay still needs to be executed on representative 2026 windows before PR #60 is eligible for merge.
5. The dataset contains no bars after November 13, 2026; no later period is claimed as tested.
