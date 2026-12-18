import { useId, useMemo, useState } from 'react';
import type { CandlePoint, CurrencyCode } from '@shared/types';
import { formatCompactNumber, formatPrice } from '../utils/format';

interface PriceChartProps {
  candlesByPeriod: Record<'1d' | '1w' | '1m' | '1y', CandlePoint[]>;
  currency: CurrencyCode;
  colorBlindSafe: boolean;
  isSimulated: boolean;
}

export function PriceChart({ candlesByPeriod, currency, colorBlindSafe, isSimulated }: PriceChartProps) {
  const gradId = useId();
  const [period, setPeriod] = useState<'1d' | '1w' | '1m' | '1y'>('1m');
  const [showSma, setShowSma] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const candles = candlesByPeriod[period] ?? [];

  const geometry = useMemo(() => {
    if (candles.length === 0) return null;
    const width = 620;
    const priceHeight = 190;
    const volHeight = 48;
    const padL = 8;
    const padR = 54;
    const padT = 12;
    const plotW = width - padL - padR;

    const minP = Math.min(...candles.map((c) => c.low));
    const maxP = Math.max(...candles.map((c) => c.high));
    const spanP = Math.max(0.01, maxP - minP);
    const maxVol = Math.max(1, ...candles.map((c) => c.volume));

    const xFor = (i: number) =>
      candles.length === 1 ? padL + plotW / 2 : padL + (i / (candles.length - 1)) * plotW;
    const yFor = (p: number) => padT + ((maxP - p) / spanP) * (priceHeight - padT * 2);

    const points = candles.map((c, i) => ({
      x: xFor(i),
      y: yFor(c.close),
      candle: c,
    }));

    const linePath = points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${priceHeight} L ${points[0].x.toFixed(1)} ${priceHeight} Z`;

    // 10-point rolling SMA for chart clarity across 30-52 points
    const smaWindow = Math.min(10, Math.max(3, Math.floor(candles.length / 4)));
    const smaPoints: Array<{ x: number; y: number }> = [];
    for (let i = smaWindow - 1; i < candles.length; i++) {
      let sum = 0;
      for (let j = i - smaWindow + 1; j <= i; j++) sum += candles[j].close;
      smaPoints.push({ x: xFor(i), y: yFor(sum / smaWindow) });
    }
    const smaPath = smaPoints
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');

    const isUp = candles[candles.length - 1].close >= candles[0].open;
    const strokeColor = colorBlindSafe
      ? isUp
        ? '#38bdf8'
        : '#fb923c'
      : isUp
        ? '#2dd4bf'
        : '#fb7185';

    return {
      width,
      priceHeight,
      volHeight,
      totalHeight: priceHeight + volHeight + 16,
      padL,
      padR,
      plotW,
      minP,
      maxP,
      maxVol,
      points,
      linePath,
      areaPath,
      smaPath,
      smaWindow,
      strokeColor,
      yFor,
      xFor,
    };
  }, [candles, colorBlindSafe]);

  const activePoint =
    geometry && hoverIdx !== null && geometry.points[hoverIdx]
      ? geometry.points[hoverIdx]
      : geometry
        ? geometry.points[geometry.points.length - 1]
        : null;

  return (
    <div className="rounded-xl border border-slate-800 bg-[#0d1219] p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {(['1d', '1w', '1m', '1y'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                setPeriod(p);
                setHoverIdx(null);
              }}
              aria-pressed={period === p}
              className={`rounded px-2.5 py-1 text-xs font-semibold uppercase transition ${
                period === p
                  ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 text-[11px]">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-300">
            <input
              type="checkbox"
              checked={showSma}
              onChange={(e) => setShowSma(e.target.checked)}
              className="rounded border-slate-600 accent-amber-400"
            />
            <span>Moving Avg</span>
          </label>
          <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
            {isSimulated ? 'Sample/Ref Candles' : 'Provider Series'}
          </span>
        </div>
      </div>

      {activePoint && (
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300 font-mono-num">
          <span className="text-slate-400">{activePoint.candle.label}</span>
          <span>O: {formatPrice(activePoint.candle.open, currency)}</span>
          <span>H: {formatPrice(activePoint.candle.high, currency)}</span>
          <span>L: {formatPrice(activePoint.candle.low, currency)}</span>
          <span className="font-semibold text-white">C: {formatPrice(activePoint.candle.close, currency)}</span>
          <span className="text-slate-400">Vol: {formatCompactNumber(activePoint.candle.volume)}</span>
        </div>
      )}

      {!geometry ? (
        <div className="flex h-[220px] items-center justify-center text-xs text-slate-500">
          Historical candles unavailable for this period on current provider tier.
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${geometry.width} ${geometry.totalHeight}`}
          className="h-auto w-full select-none overflow-visible"
          role="img"
          aria-label={`Price and volume chart over ${period.toUpperCase()}`}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={geometry.strokeColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={geometry.strokeColor} stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal Grid + Price Labels */}
          {[0, 0.5, 1].map((t) => {
            const p = geometry.minP + (geometry.maxP - geometry.minP) * t;
            const y = geometry.yFor(p);
            return (
              <g key={t}>
                <line
                  x1={geometry.padL}
                  y1={y}
                  x2={geometry.width - geometry.padR}
                  y2={y}
                  stroke="#1e293b"
                  strokeDasharray="3 3"
                />
                <text
                  x={geometry.width - geometry.padR + 6}
                  y={y + 3}
                  fill="#94a3b8"
                  fontSize="10"
                  className="font-mono-num"
                >
                  {formatPrice(p, currency)}
                </text>
              </g>
            );
          })}

          {/* Area & Price Path */}
          <path d={geometry.areaPath} fill={`url(#${gradId})`} />
          <path
            d={geometry.linePath}
            fill="none"
            stroke={geometry.strokeColor}
            strokeWidth="2.2"
            style={{ filter: `drop-shadow(0 0 6px ${geometry.strokeColor}66)` }}
          />

          {/* Optional Moving Average */}
          {showSma && geometry.smaPath && (
            <path d={geometry.smaPath} fill="none" stroke="#f59e0b" strokeWidth="1.4" strokeDasharray="4 3" />
          )}

          {/* Volume Bars */}
          {geometry.points.map((pt, i) => {
            const barH = (pt.candle.volume / geometry.maxVol) * (geometry.volHeight - 6);
            const barW = Math.max(3, geometry.plotW / geometry.points.length - 2);
            const up = pt.candle.close >= pt.candle.open;
            const barColor = colorBlindSafe
              ? up
                ? 'rgba(56, 189, 248, 0.45)'
                : 'rgba(251, 146, 60, 0.45)'
              : up
                ? 'rgba(34, 197, 94, 0.45)'
                : 'rgba(239, 68, 68, 0.45)';
            return (
              <rect
                key={i}
                x={pt.x - barW / 2}
                y={geometry.priceHeight + geometry.volHeight - barH}
                width={barW}
                height={Math.max(2, barH)}
                fill={barColor}
                rx="1"
              />
            );
          })}

          {/* Hover Crosshair & Hit Targets */}
          {activePoint && (
            <g>
              <line
                x1={activePoint.x}
                y1={8}
                x2={activePoint.x}
                y2={geometry.priceHeight + geometry.volHeight}
                stroke="#64748b"
                strokeDasharray="2 2"
              />
              <circle cx={activePoint.x} cy={activePoint.y} r="4" fill={geometry.strokeColor} stroke="#0b0f14" strokeWidth="2" />
            </g>
          )}

          {geometry.points.map((pt, i) => {
            const sliceW = geometry.plotW / geometry.points.length;
            return (
              <rect
                key={`hit-${i}`}
                x={pt.x - sliceW / 2}
                y={0}
                width={Math.max(8, sliceW)}
                height={geometry.priceHeight + geometry.volHeight}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            );
          })}
        </svg>
      )}
    </div>
  );
}
