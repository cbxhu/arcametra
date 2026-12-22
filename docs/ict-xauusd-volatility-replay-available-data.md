# XAUUSD ICT target sizing — available-data volatility replay

## Scope
This is a bar-by-bar replay of the target-distance sizing rule against both supplied M1 datasets. It is not a signal-level backtest: it does not claim win rate, profit factor, target hit rate, or trade expectancy.

- Older file: 3,465,257 usable unique M1 rows, 2015-01-01 23:01 through 2024-12-04 12:43. One malformed final row was excluded.
- 2026 file: 309,249 usable unique M1 rows, 2026-01-01 18:00 through 2026-11-13 16:58. Two duplicate timestamps were removed.
- Both datasets passed OHLC consistency checks.
- No 2025 data is available. The 2026 file has its own timestamp format/time convention, so the comparison is based on within-file ATR distributions, not session-aligned price comparisons.

## Method
For each dataset, compute true range on M1 bars and a 14-bar rolling mean ATR. Aggregate M1 candles into M15 candles and compute the same ATR14 measure. Apply the PR sizing rule to each valid ATR observation:

- XAUUSD 1m minimum distance = max($6.50, 4 × M1 ATR14)
- XAUUSD 15m minimum distance = max($9.50, 2 × M15 ATR14)

The distance is a minimum filter for candidate liquidity targets, not a guaranteed target or expected profit.

## Results

| Period | TF | Median ATR14 | P90 ATR14 | Median minimum distance | P90 minimum distance | Bars above fixed floor |
|---|---:|---:|---:|---:|---:|---:|
| 2015–2024 | 1m | $0.34 | $0.84 | $6.50 | $6.50 | 1.46% |
| 2015–2024 | 15m | $1.56 | $3.45 | $9.50 | $9.50 | 3.65% |
| 2026 Jan–Nov | 1m | $2.07 | $4.42 | $8.27 | $17.68 | 69.91% |
| 2026 Jan–Nov | 15m | $8.89 | $17.29 | $17.79 | $34.59 | 96.90% |

The 2026 median M1 ATR is about 6.0 times the older period's median. The 2026 median M15 ATR is about 5.7 times the older period's median.

## 2026 monthly minimum-distance distribution

| Month | M1 median | M1 P90 | M15 median | M15 P90 |
|---|---:|---:|---:|---:|
| Jan | $8.69 | $23.35 | $18.26 | $43.03 |
| Feb | $12.11 | $32.70 | $26.11 | $65.81 |
| Mar | $13.86 | $28.56 | $29.48 | $54.07 |
| Apr | $9.12 | $16.65 | $19.72 | $33.50 |
| May | $8.13 | $14.49 | $17.91 | $27.55 |
| Jun | $8.64 | $15.63 | $18.78 | $29.29 |
| Jul | $6.86 | $11.93 | $14.67 | $23.16 |
| Aug | $7.49 | $13.51 | $16.15 | $25.92 |
| Sep | $7.52 | $12.50 | $16.03 | $24.15 |
| Oct | $6.50 | $10.37 | $13.38 | $19.96 |
| Nov* | $6.81 | $12.18 | $15.09 | $24.33 |

*November is partial through November 13.*

## Interpretation
- The old fixed floors almost always dominate in the 2015–2024 sample.
- The ATR adjustment activates on about 70% of 2026 M1 observations and 97% of 2026 M15 observations.
- The 1m and 15m rules remain timeframe-specific; M15 uses its own aggregated M15 ATR, not M1 ATR.
- February and March 2026 were especially volatile; the adaptive minimum-distance rule expands accordingly and relaxes again as volatility falls.

## Validation still needed
This confirms that the volatility sizing rule responds to the supplied data. It does not validate the engine's ICT setup detection or target hit outcomes. The next validation step is a signal-level replay of the engine over the two available date blocks, reporting setups, target distances, target hits, stop hits, and R outcomes separately for 1m and 15m. The 2025 gap must remain an explicit untested period; no synthetic bars should be invented to fill it.