import type { CandleItem, EngineOutput } from './api';

export interface OverlayVisibility {
  levels: boolean;
  zones: boolean;
  liquidity: boolean;
  structure: boolean;
  setups: boolean;
}

export const DEFAULT_OVERLAYS: OverlayVisibility = {
  levels: true,
  zones: true,
  liquidity: true,
  structure: true,
  setups: true,
};

export interface PlotBounds {
  width: number;
  height: number;
  plotLeft: number;
  plotTop: number;
  plotRight: number;
  plotBottom: number;
  plotWidth: number;
  plotHeight: number;
  minPrice: number;
  maxPrice: number;
  minTs: number;
  maxTs: number;
}

export interface RenderChartOptions {
  candles: CandleItem[];
  engineOutput: EngineOutput | null;
  symbol: string;
  timeframe: string;
  overlays?: OverlayVisibility;
  exportMode?: boolean;
  crosshair?: { index: number; x: number; y: number; ohlc: { open: number; high: number; low: number; close: number; ts: string } } | null;
}

export function formatPrice(price: number): string {
  if (!Number.isFinite(price)) return '—';
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toFixed(2);
  if (abs >= 10) return price.toFixed(3);
  if (abs >= 1) return price.toFixed(4);
  return price.toFixed(6);
}

export function clampLabelBox(
  x: number,
  y: number,
  boxWidth: number,
  boxHeight: number,
  bounds: Pick<PlotBounds, 'plotLeft' | 'plotTop' | 'plotRight' | 'plotBottom'>,
  inset = 6,
): { x: number; y: number } {
  const minX = bounds.plotLeft + inset;
  const maxX = Math.max(minX, bounds.plotRight - boxWidth - inset);
  const minY = bounds.plotTop + inset;
  const maxY = Math.max(minY, bounds.plotBottom - boxHeight - inset);
  return {
    x: Math.min(Math.max(x, minX), maxX),
    y: Math.min(Math.max(y, minY), maxY),
  };
}

export function computeChartViewport(
  candles: CandleItem[],
  engineOutput: EngineOutput | null,
  width: number,
  height: number,
  options: { includeSetupsInScale?: boolean; exportMode?: boolean } = {},
): PlotBounds {
  const safeW = Math.max(260, width);
  const safeH = Math.max(220, height);
  const isExport = Boolean(options.exportMode);

  const outerPadX = 14;
  const headerH = isExport ? 48 : 14;
  const footerH = isExport ? 40 : 28;
  const plotLeft = outerPadX;
  const plotTop = headerH;
  const plotRight = safeW - outerPadX;
  const plotBottom = safeH - footerH;
  const plotWidth = Math.max(80, plotRight - plotLeft);
  const plotHeight = Math.max(80, plotBottom - plotTop);

  let rawMin = Infinity;
  let rawMax = -Infinity;
  let minTs = Infinity;
  let maxTs = -Infinity;

  for (const c of candles) {
    if (Number.isFinite(c.low)) rawMin = Math.min(rawMin, c.low);
    if (Number.isFinite(c.high)) rawMax = Math.max(rawMax, c.high);
    const t = Date.parse(c.ts);
    if (Number.isFinite(t)) {
      minTs = Math.min(minTs, t);
      maxTs = Math.max(maxTs, t);
    }
  }

  if (options.includeSetupsInScale !== false && engineOutput?.setups?.length) {
    for (const setup of engineOutput.setups) {
      rawMin = Math.min(rawMin, setup.entry, setup.stop, ...setup.targets);
      rawMax = Math.max(rawMax, setup.entry, setup.stop, ...setup.targets);
    }
  }

  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
    rawMin = 0;
    rawMax = 100;
  }
  if (!Number.isFinite(minTs) || !Number.isFinite(maxTs)) {
    minTs = Date.now() - 86400000 * 7;
    maxTs = Date.now();
  }

  const span = rawMax - rawMin;
  const pad = span > 0 ? span * 0.1 : Math.max(Math.abs(rawMax) * 0.01, 1);

  return {
    width: safeW,
    height: safeH,
    plotLeft,
    plotTop,
    plotRight,
    plotBottom,
    plotWidth,
    plotHeight,
    minPrice: rawMin - pad,
    maxPrice: rawMax + pad,
    minTs,
    maxTs,
  };
}

export function priceToY(price: number, bounds: PlotBounds): number {
  const span = bounds.maxPrice - bounds.minPrice;
  if (span <= 0) return bounds.plotTop + bounds.plotHeight / 2;
  const ratio = (price - bounds.minPrice) / span;
  return bounds.plotBottom - ratio * bounds.plotHeight;
}

export function indexToX(index: number, total: number, bounds: PlotBounds): number {
  if (total <= 1) return bounds.plotLeft + bounds.plotWidth / 2;
  const step = bounds.plotWidth / total;
  return bounds.plotLeft + index * step + step / 2;
}

export function timeToX(ts: string, bounds: PlotBounds): number {
  const t = Date.parse(ts);
  if (!Number.isFinite(t)) return bounds.plotLeft + bounds.plotWidth / 2;
  const span = bounds.maxTs - bounds.minTs;
  if (span <= 0) return bounds.plotLeft + bounds.plotWidth / 2;
  const ratio = (t - bounds.minTs) / span;
  return bounds.plotLeft + ratio * bounds.plotWidth;
}

function findCandleIndexByTs(candles: CandleItem[], isoTs: string): number {
  const targetMs = Date.parse(isoTs);
  if (!Number.isFinite(targetMs) || candles.length === 0) return 0;
  for (let i = 0; i < candles.length; i += 1) {
    const ms = Date.parse(candles[i].ts);
    if (Number.isFinite(ms) && ms >= targetMs) {
      return i;
    }
  }
  return candles.length - 1;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  desiredX: number,
  desiredY: number,
  bounds: PlotBounds,
  colors: { bg: string; border: string; text: string },
  placedBoxes: { x: number; y: number; w: number; h: number }[],
): void {
  ctx.font = '600 10px Inter, system-ui, sans-serif';
  const textWidth = ctx.measureText(text).width;
  const boxW = Math.ceil(textWidth + 12);
  const boxH = 18;

  let pos = clampLabelBox(desiredX, desiredY, boxW, boxH, bounds, 6);

  // De-overlap vertically inside bounds when labels stack near the same level
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const overlaps = placedBoxes.some(
      (b) =>
        pos.x < b.x + b.w + 4 &&
        pos.x + boxW + 4 > b.x &&
        pos.y < b.y + b.h + 2 &&
        pos.y + boxH + 2 > b.y,
    );
    if (!overlaps) break;
    const shiftedY = pos.y + (attempt % 2 === 0 ? -boxH - 3 : boxH + 3);
    pos = clampLabelBox(pos.x, shiftedY, boxW, boxH, bounds, 6);
  }

  placedBoxes.push({ x: pos.x, y: pos.y, w: boxW, h: boxH });

  ctx.save();
  ctx.fillStyle = colors.bg;
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1;
  const r = 4;
  ctx.beginPath();
  ctx.moveTo(pos.x + r, pos.y);
  ctx.lineTo(pos.x + boxW - r, pos.y);
  ctx.quadraticCurveTo(pos.x + boxW, pos.y, pos.x + boxW, pos.y + r);
  ctx.lineTo(pos.x + boxW, pos.y + boxH - r);
  ctx.quadraticCurveTo(pos.x + boxW, pos.y + boxH, pos.x + boxW - r, pos.y + boxH);
  ctx.lineTo(pos.x + r, pos.y + boxH);
  ctx.quadraticCurveTo(pos.x, pos.y + boxH, pos.x, pos.y + boxH - r);
  ctx.lineTo(pos.x, pos.y + r);
  ctx.quadraticCurveTo(pos.x, pos.y, pos.x + r, pos.y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = colors.text;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, pos.x + 6, pos.y + boxH / 2 + 0.5);
  ctx.restore();
}

function formatShortTime(isoTs: string, timeframe: string): string {
  const date = new Date(isoTs);
  if (Number.isNaN(date.getTime())) return '';
  if (timeframe === '1d') {
    return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
  }
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()} ${hh}:${mm}`;
}

function drawWatermark(ctx: CanvasRenderingContext2D, bounds: PlotBounds, prominent: boolean): void {
  ctx.save();
  ctx.fillStyle = prominent ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.03)';
  ctx.font = `700 ${Math.max(24, Math.round(bounds.plotWidth * 0.075))}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    'Arcametra',
    bounds.plotLeft + bounds.plotWidth / 2,
    bounds.plotTop + bounds.plotHeight / 2,
  );
  ctx.restore();
}

export function renderChartCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: RenderChartOptions,
): PlotBounds {
  const { candles, engineOutput, symbol, timeframe } = options;
  const overlays = options.overlays ?? DEFAULT_OVERLAYS;
  const exportMode = Boolean(options.exportMode);

  const bounds = computeChartViewport(candles, engineOutput, width, height, {
    includeSetupsInScale: overlays.setups,
    exportMode,
  });

  // Canvas background — pure black like TradingView
  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, bounds.width, bounds.height);

  // Inner plot frame — deep charcoal, thin subtle border
  ctx.fillStyle = '#0a0a0a';
  ctx.strokeStyle = '#1a1a1a';
  ctx.lineWidth = 1;
  ctx.fillRect(bounds.plotLeft, bounds.plotTop, bounds.plotWidth, bounds.plotHeight);
  ctx.strokeRect(bounds.plotLeft, bounds.plotTop, bounds.plotWidth, bounds.plotHeight);
  ctx.restore();

  if (exportMode) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 16px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const trendLabel = engineOutput ? ` • Trend: ${engineOutput.trend.toUpperCase()}` : '';
    ctx.fillText(`Arcametra — ${symbol} (${timeframe})${trendLabel}`, bounds.plotLeft, 23);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.font = '500 12px Inter, system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', bounds.plotRight, 23);
    ctx.restore();
  }

  // Horizontal grid — TradingView light white subtle lines
  ctx.save();
  ctx.font = '600 10px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  const gridSteps = 4;
  for (let i = 0; i <= gridSteps; i += 1) {
    const ratio = i / gridSteps;
    const price = bounds.minPrice + ratio * (bounds.maxPrice - bounds.minPrice);
    const y = priceToY(price, bounds);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bounds.plotLeft, y);
    ctx.lineTo(bounds.plotRight, y);
    ctx.stroke();

    const labelY = Math.min(Math.max(y, bounds.plotTop + 12), bounds.plotBottom - 12);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillText(formatPrice(price), bounds.plotRight - 8, labelY);
  }
  ctx.restore();

  drawWatermark(ctx, bounds, exportMode);

  if (candles.length === 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.font = '500 14px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      'No candles available yet. Run /tick or wait for the next 15m fetch.',
      bounds.plotLeft + bounds.plotWidth / 2,
      bounds.plotTop + bounds.plotHeight / 2 + 28,
    );
    ctx.restore();
  } else {
    const placedBoxes: { x: number; y: number; w: number; h: number }[] = [];

    // 1. Shaded FVG & OB zones (limit to 2 most recent to reduce crowding)
    if (overlays.zones && engineOutput?.zones?.length) {
      for (const zone of engineOutput.zones.slice(-2)) {
        const yTop = Math.max(bounds.plotTop + 1, priceToY(zone.top, bounds));
        const yBottom = Math.min(bounds.plotBottom - 1, priceToY(zone.bottom, bounds));
        if (yBottom <= bounds.plotTop || yTop >= bounds.plotBottom) continue;

        const startX = Math.max(
          bounds.plotLeft + 1,
          timeToX(zone.startTs, bounds) - 8,
        );
        const rectW = Math.max(12, bounds.plotRight - startX - 1);
        const rectH = Math.max(2, yBottom - yTop);

        const isBull = zone.direction === 'long';
        const isFvg = zone.type === 'fvg';
        const fillAlpha = zone.mitigated ? 0.08 : isFvg ? 0.14 : 0.16;
        const strokeAlpha = zone.mitigated ? 0.3 : 0.7;

        const rgb = isFvg
          ? isBull
            ? '52, 211, 153'
            : '248, 113, 113'
          : isBull
            ? '56, 189, 248'
            : '251, 146, 60';

        ctx.save();
        ctx.fillStyle = `rgba(${rgb}, ${fillAlpha})`;
        ctx.strokeStyle = `rgba(${rgb}, ${strokeAlpha})`;
        ctx.lineWidth = 1;
        if (!isFvg) ctx.setLineDash([4, 3]);
        ctx.fillRect(startX, yTop, rectW, rectH);
        ctx.strokeRect(startX, yTop, rectW, rectH);
        ctx.restore();

        if (!zone.mitigated) {
          drawPill(
            ctx,
            `${zone.type.toUpperCase()} ${isBull ? '↑' : '↓'}`,
            startX + 4,
            yTop + 2,
            bounds,
            {
              bg: 'rgba(0, 0, 0, 0.6)',
              border: `rgba(${rgb}, 0.6)`,
              text: `rgb(${rgb})`,
            },
            placedBoxes,
          );
        }
      }
    }

    // 2. Horizontal levels (equilibrium, support/resistance, PDH/PDL, PWH/PWL)
    if (overlays.levels && engineOutput?.levels?.length) {
      const levelStyle: Record<string, { label: string; color: string; dash: number[] }> = {
        equilibrium: { label: 'EQ 50%', color: '#a78bfa', dash: [5, 4] },
        support: { label: 'SUP', color: '#38bdf8', dash: [] },
        resistance: { label: 'RES', color: '#fb923c', dash: [] },
        pdh: { label: 'PDH', color: '#60a5fa', dash: [6, 3] },
        pdl: { label: 'PDL', color: '#60a5fa', dash: [6, 3] },
        pwh: { label: 'PWH', color: '#c084fc', dash: [2, 3] },
        pwl: { label: 'PWL', color: '#c084fc', dash: [2, 3] },
      };

      const priorityLevels = engineOutput.levels.filter((l) => levelStyle[l.type]).slice(-3);
      for (const level of priorityLevels) {
        const y = priceToY(level.price, bounds);
        if (y < bounds.plotTop + 4 || y > bounds.plotBottom - 4) continue;
        const style = levelStyle[level.type];

        ctx.save();
        ctx.strokeStyle = style.color;
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = 0.7;
        ctx.setLineDash(style.dash);
        ctx.beginPath();
        ctx.moveTo(bounds.plotLeft, y);
        ctx.lineTo(bounds.plotRight, y);
        ctx.stroke();
        ctx.restore();

        drawPill(
          ctx,
          `${style.label} ${formatPrice(level.price)}`,
          bounds.plotLeft + 8,
          y - 9,
          bounds,
          { bg: 'rgba(0, 0, 0, 0.6)', border: style.color, text: style.color },
          placedBoxes,
        );
      }
    }

    // 3. Liquidity lines
    if (overlays.liquidity && engineOutput?.liquidity?.length) {
      for (const liq of engineOutput.liquidity.slice(-2)) {
        const y = priceToY(liq.price, bounds);
        if (y < bounds.plotTop + 4 || y > bounds.plotBottom - 4) continue;
        const color = liq.swept ? '#94a3b8' : '#fbbf24';

        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = liq.swept ? 0.6 : 0.95;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(bounds.plotLeft, y);
        ctx.lineTo(bounds.plotRight, y);
        ctx.stroke();
        ctx.restore();

        drawPill(
          ctx,
          `${liq.swept ? 'SWEPT' : 'LIQ'} ${formatPrice(liq.price)}`,
          bounds.plotRight - 140,
          y - 9,
          bounds,
          { bg: 'rgba(0, 0, 0, 0.6)', border: color, text: color },
          placedBoxes,
        );
      }
    }

    // 4. Candlesticks (fixed width, time-based X positioning)
    const CANDLE_WIDTH = 8;
    const CANDLE_LINE_WIDTH = 1.5;

    for (let i = 0; i < candles.length; i += 1) {
      const c = candles[i];
      const x = timeToX(c.ts, bounds);
      const yHigh = priceToY(c.high, bounds);
      const yLow = priceToY(c.low, bounds);
      const yOpen = priceToY(c.open, bounds);
      const yClose = priceToY(c.close, bounds);
      const isBull = c.close >= c.open;
      const color = isBull ? '#22c55e' : '#ef4444';

      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = CANDLE_LINE_WIDTH;

      ctx.beginPath();
      ctx.moveTo(x, yHigh);
      ctx.lineTo(x, yLow);
      ctx.stroke();

      const bodyTop = Math.min(yOpen, yClose);
      const bodyHeight = Math.max(2, Math.abs(yClose - yOpen));
      ctx.fillRect(x - CANDLE_WIDTH / 2, bodyTop, CANDLE_WIDTH, bodyHeight);
      ctx.restore();
    }

    // 5. BOS / CHoCH structure labels
    if (overlays.structure && engineOutput?.structure?.length) {
      const visibleStartMs = Date.parse(candles[0].ts);
      for (const event of engineOutput.structure.slice(-3)) {
        const eventMs = Date.parse(event.ts);
        if (Number.isFinite(visibleStartMs) && Number.isFinite(eventMs) && eventMs < visibleStartMs) {
          continue;
        }
        const x = timeToX(event.ts, bounds);
        const y = priceToY(event.price, bounds);
        if (y < bounds.plotTop + 4 || y > bounds.plotBottom - 4) continue;

        const isChoch = event.type === 'CHoCH';
        const color = isChoch ? '#f472b6' : '#38bdf8';

        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(Math.max(bounds.plotLeft + 4, x - 24), y);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.restore();

        drawPill(
          ctx,
          event.type,
          x - 20,
          y - 24,
          bounds,
          { bg: 'rgba(0, 0, 0, 0.6)', border: color, text: color },
          placedBoxes,
        );
      }
    }

    // 6. Entry, Stop-Loss, Take-Profit markers
    if (overlays.setups && engineOutput?.setups?.length) {
      for (const setup of engineOutput.setups.slice(-1)) {
        const markers: { label: string; price: number; color: string }[] = [
          { label: `${setup.direction.toUpperCase()} ENTRY ${formatPrice(setup.entry)}`, price: setup.entry, color: '#38bdf8' },
          { label: `SL ${formatPrice(setup.stop)}`, price: setup.stop, color: '#f87171' },
          ...setup.targets.map((tp, idx) => ({
            label: `TP${setup.targets.length > 1 ? idx + 1 : ''} ${formatPrice(tp)} (${setup.rr}R)`,
            price: tp,
            color: '#34d399',
          })),
        ];

        for (const marker of markers) {
          const y = priceToY(marker.price, bounds);
          if (y < bounds.plotTop + 2 || y > bounds.plotBottom - 2) continue;

          ctx.save();
          ctx.strokeStyle = marker.color;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(bounds.plotLeft, y);
          ctx.lineTo(bounds.plotRight, y);
          ctx.stroke();
          ctx.restore();

          drawPill(
            ctx,
            marker.label,
            bounds.plotRight - 165,
            y - 9,
            bounds,
            { bg: 'rgba(0, 0, 0, 0.6)', border: marker.color, text: marker.color },
            placedBoxes,
          );
        }
      }
    }

    // Bottom inside-edge timestamps
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    const tickCount = Math.min(4, candles.length);
    for (let t = 0; t < tickCount; t += 1) {
      const idx =
        tickCount === 1
          ? 0
          : Math.round((t * (candles.length - 1)) / (tickCount - 1));
      const x = timeToX(candles[idx].ts, bounds);
      const label = formatShortTime(candles[idx].ts, timeframe);
      ctx.textAlign = t === 0 ? 'left' : t === tickCount - 1 ? 'right' : 'center';
      const clampedX = Math.min(Math.max(x, bounds.plotLeft + 4), bounds.plotRight - 4);
      ctx.fillText(label, clampedX, bounds.plotBottom + 8);
    }
    ctx.restore();
  }

  // Crosshair with OHLC readout
  if (options.crosshair && !exportMode) {
    const ch = options.crosshair;
    const y = priceToY(ch.ohlc.close, bounds);
    const candleX = ch.x;

    // Crosshair lines
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    // Vertical line
    ctx.beginPath();
    ctx.moveTo(candleX, bounds.plotTop);
    ctx.lineTo(candleX, bounds.plotBottom);
    ctx.stroke();
    // Horizontal line
    ctx.beginPath();
    ctx.moveTo(bounds.plotLeft, y);
    ctx.lineTo(bounds.plotRight, y);
    ctx.stroke();
    ctx.restore();

    // OHLC readout pill
    const readout = `O ${formatPrice(ch.ohlc.open)}  H ${formatPrice(ch.ohlc.high)}  L ${formatPrice(ch.ohlc.low)}  C ${formatPrice(ch.ohlc.close)}`;
    const text = `${ch.ohlc.ts.slice(5, 16)}  ${readout}`;

    ctx.save();
    ctx.font = '500 11px Inter, system-ui, sans-serif';
    const textWidth = ctx.measureText(text).width;
    const boxW = Math.ceil(textWidth + 16);
    const boxH = 22;
    const boxX = Math.min(Math.max(candleX - boxW / 2, bounds.plotLeft + 6), bounds.plotRight - boxW - 6);
    const boxY = Math.min(Math.max(y - boxH - 8, bounds.plotTop + 6), bounds.plotBottom - boxH - 6);

    ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1;
    const r = 4;
    ctx.beginPath();
    ctx.moveTo(boxX + r, boxY);
    ctx.lineTo(boxX + boxW - r, boxY);
    ctx.quadraticCurveTo(boxX + boxW, boxY, boxX + boxW, boxY + r);
    ctx.lineTo(boxX + boxW, boxY + boxH - r);
    ctx.quadraticCurveTo(boxX + boxW, boxY + boxH, boxX + boxW - r, boxY + boxH);
    ctx.lineTo(boxX + r, boxY + boxH);
    ctx.quadraticCurveTo(boxX, boxY + boxH, boxX, boxY + boxH - r);
    ctx.lineTo(boxX, boxY + r);
    ctx.quadraticCurveTo(boxX, boxY, boxX + r, boxY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(text, boxX + 8, boxY + boxH / 2 + 0.5);
    ctx.restore();
  }

  if (exportMode) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.font = '500 12px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(
      'Arcametra • Technical market-structure visualization only — Not financial advice.',
      bounds.width / 2,
      bounds.height - 17,
    );
    ctx.restore();
  }

  return bounds;
}

export function exportAnalysisPngDataUrl(options: RenderChartOptions): string {
  const exportWidth = 1200;
  const exportHeight = 760;
  const offscreen = document.createElement('canvas');
  offscreen.width = exportWidth;
  offscreen.height = exportHeight;
  const ctx = offscreen.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to create 2D canvas context for PNG export');
  }

  renderChartCanvas(ctx, exportWidth, exportHeight, {
    ...options,
    exportMode: true,
  });

  return offscreen.toDataURL('image/png');
}
