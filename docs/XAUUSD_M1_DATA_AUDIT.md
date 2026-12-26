# XAUUSD M1 historical dataset audit

Audit target: `XAUUSD_M1_2015_2026.csv` supplied for the isolated ICT v2 research work.

## File identity

- File size: 238,870,122 bytes
- Rows: 4,153,636
- SHA-256: `3c1fcb03e610c466b7df70112f2664c09fef57b5f41af674740e6271ad37c00c`
- Columns: `timestamp_utc, open, high, low, close, volume`
- Timestamp interpretation: UTC, parsed as ISO-like minute timestamps
- First timestamp: 2015-01-01 23:01:00 UTC
- Last timestamp: 2026-11-13 21:58:00 UTC

The filename suggests coverage through 2026, but the actual file ends on 2026-11-13; it does not cover the remainder of 2026.

## Validation

| Check | Result |
|---|---:|
| Invalid / non-numeric timestamp or OHLC rows | 0 |
| Invalid OHLC relationships | 0 |
| Duplicate timestamps | 0 |
| Out-of-order timestamps | 0 |
| Gaps greater than one minute | 7,398 |
| Largest observed gap | 4,576 minutes |
| Fully flat OHLC candles | 12,088 |
| Rows with zero volume | 4,153,636 (100%) |

All checks were streamed in chunks; the source CSV was not modified.

## Interpretation and constraints

- The file is suitable as a price-only OHLC source after explicit gap handling.
- The `volume` column contains only zeroes. It must not be treated as observed traded volume, tick volume, or volume confirmation.
- Missing minutes must remain missing. Do not forward-fill, interpolate, or fabricate candles.
- Flat candles are retained as source observations but should be reported and separately assessed for feed artefacts.
- Replay windows must be chronological and must not cross data gaps as if adjacent candles were consecutive.
- The final date is 2026-11-13, not 2026-12-21.

## Replay readiness

The existing scanner is not yet safe to run across all 4.15m bars as-is: its per-candle loop traverses the accumulated swing collection and it also searches the swing collection for recent highs/lows repeatedly. This creates avoidable superlinear work on long M1 histories. Performance hardening and a reproducible CSV loader are required before claiming a full-history replay.

No trading-performance conclusion is drawn from this audit. The dataset has not yet been replayed through the ICT v2 TypeScript engine.
