import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import type { IctV2Candle } from './types.js';

export interface IctV2CsvDiagnostics {
  rowsRead: number;
  acceptedRows: number;
  malformedRows: number;
  duplicateOrOutOfOrderRows: number;
  gaps: number;
  largestGapMs: number;
  flatCandles: number;
  zeroVolumeRows: number;
}

export function createIctV2CsvDiagnostics(): IctV2CsvDiagnostics {
  return {
    rowsRead: 0,
    acceptedRows: 0,
    malformedRows: 0,
    duplicateOrOutOfOrderRows: 0,
    gaps: 0,
    largestGapMs: 0,
    flatCandles: 0,
    zeroVolumeRows: 0,
  };
}

function parseRow(line: string, columns: Map<string, number>): IctV2Candle | null {
  const fields = line.split(',');
  const read = (name: string): number => Number(fields[columns.get(name) ?? -1]);
  const timestamp = fields[columns.get('timestamp_utc') ?? -1]?.trim();
  const ts = new Date(timestamp);
  const open = read('open');
  const high = read('high');
  const low = read('low');
  const close = read('close');
  const volume = read('volume');
  if (!timestamp || !Number.isFinite(ts.getTime()) ||
      ![open, high, low, close, volume].every(Number.isFinite) ||
      volume < 0 || high < Math.max(open, close, low) || low > Math.min(open, close, high)) {
    return null;
  }
  return { ts, open, high, low, close, volume };
}

/**
 * Stream a CSV as continuous candle segments. A missing interval ends a
 * segment so the engine never treats non-adjacent observations as adjacent
 * bars. Rows are not filled, interpolated, or reordered.
 */
export async function* streamIctV2CsvSegments(
  filePath: string,
  intervalMs: number,
  diagnostics: IctV2CsvDiagnostics = createIctV2CsvDiagnostics(),
): AsyncGenerator<IctV2Candle[]> {
  if (!(intervalMs > 0)) throw new Error('intervalMs must be positive');
  const lines = createInterface({ input: createReadStream(filePath), crlfDelay: Infinity });
  let columns: Map<string, number> | null = null;
  let segment: IctV2Candle[] = [];
  let previousTimestamp = -Infinity;
  const required = ['timestamp_utc', 'open', 'high', 'low', 'close', 'volume'];

  for await (const line of lines) {
    if (!line.trim()) continue;
    if (!columns) {
      const header = line.split(',').map((name) => name.trim());
      if (required.some((name) => !header.includes(name))) {
        throw new Error(`CSV header must contain: ${required.join(', ')}`);
      }
      columns = new Map(header.map((name, index) => [name, index]));
      continue;
    }

    diagnostics.rowsRead += 1;
    const candle = parseRow(line, columns);
    if (!candle) {
      diagnostics.malformedRows += 1;
      continue;
    }
    const timestamp = candle.ts.getTime();
    if (timestamp <= previousTimestamp) {
      diagnostics.duplicateOrOutOfOrderRows += 1;
      continue;
    }
    if (Number.isFinite(previousTimestamp)) {
      const gap = timestamp - previousTimestamp;
      if (gap > intervalMs * 1.5) {
        diagnostics.gaps += 1;
        diagnostics.largestGapMs = Math.max(diagnostics.largestGapMs, gap);
        if (segment.length) yield segment;
        segment = [];
      }
    }
    previousTimestamp = timestamp;
    diagnostics.acceptedRows += 1;
    if (candle.high === candle.low) diagnostics.flatCandles += 1;
    if (candle.volume === 0) diagnostics.zeroVolumeRows += 1;
    segment.push(candle);
  }

  if (!columns) throw new Error('CSV is empty or has no header');
  if (segment.length) yield segment;
}
