import type { CandlePoint, RecentTrade, ShareRecord } from '../../shared/types.js';

function hashSymbol(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seed: number) {
  let s = seed || 1;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function generateReferenceCandles(
  share: Pick<ShareRecord, 'symbol' | 'price' | 'open' | 'prevClose' | 'volume' | 'changes' | 'volatility30dPct'>
): Record<'1d' | '1w' | '1m' | '1y', CandlePoint[]> {
  const buildSeries = (
    count: number,
    endPrice: number,
    totalPctChange: number,
    stepMinutes: number,
    seedOffset: number,
    labelFormatter: (d: Date) => string
  ): CandlePoint[] => {
    const rng = createRng(hashSymbol(share.symbol) + seedOffset);
    const startPrice = Math.max(0.01, endPrice / (1 + totalPctChange / 100));
    const volScale = Math.max(0.002, (share.volatility30dPct / 100) * Math.sqrt(stepMinutes / (252 * 390)));
    const points: CandlePoint[] = [];
    const now = Date.now();

    let prev = startPrice;
    const rawWalk: number[] = [startPrice];
    for (let i = 1; i < count; i++) {
      const drift = (endPrice - prev) / Math.max(1, count - i);
      const shock = (rng() - 0.5) * 2 * volScale * prev;
      prev = Math.max(0.01, prev + drift * 0.55 + shock);
      rawWalk.push(prev);
    }
    rawWalk[count - 1] = endPrice;

    for (let i = 0; i < count; i++) {
      const open = i === 0 ? startPrice : rawWalk[i - 1];
      const close = rawWalk[i];
      const wickFactor = 1 + rng() * volScale * 0.85;
      const high = Math.max(open, close) * wickFactor;
      const low = Math.max(0.01, Math.min(open, close) / wickFactor);
      const t = new Date(now - (count - 1 - i) * stepMinutes * 60_000);
      const barVol = Math.max(100, Math.round((share.volume / count) * (0.65 + rng() * 0.85)));
      points.push({
        timestamp: t.toISOString(),
        label: labelFormatter(t),
        open: Number(open.toFixed(2)),
        high: Number(high.toFixed(2)),
        low: Number(low.toFixed(2)),
        close: Number(close.toFixed(2)),
        volume: barVol,
      });
    }
    return points;
  };

  return {
    '1d': buildSeries(48, share.price, share.changes.today.pct, 10, 11, (d) =>
      d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })
    ),
    '1w': buildSeries(35, share.price, share.changes['1w'].pct, 120, 23, (d) =>
      d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    ),
    '1m': buildSeries(30, share.price, share.changes['1m'].pct, 1440, 37, (d) =>
      d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    ),
    '1y': buildSeries(52, share.price, share.changes['1y'].pct, 7 * 1440, 53, (d) =>
      d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
    ),
  };
}

export function computeRsi14(closes: number[]): number | null {
  if (closes.length < 15) return null;
  let gains = 0;
  let losses = 0;
  const start = closes.length - 14;
  for (let i = start; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / 14;
  const avgLoss = losses / 14;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

export function computeSma(closes: number[], period = 20): number | null {
  if (closes.length < period) return null;
  const slice = closes.slice(closes.length - period);
  const sum = slice.reduce((a, b) => a + b, 0);
  return Number((sum / period).toFixed(2));
}

export function generateDemoTrades(share: ShareRecord, count = 12): RecentTrade[] {
  const rng = createRng(hashSymbol(share.symbol) + Math.floor(Date.now() / 5000));
  const trades: RecentTrade[] = [];
  const now = Date.now();
  for (let i = 0; i < count; i++) {
    const jitter = (rng() - 0.5) * 0.0024 * share.price;
    const price = Number(Math.max(0.01, share.price + jitter).toFixed(2));
    const size = Math.max(1, Math.round((10 + rng() * 240) / 5) * 5);
    trades.push({
      id: `${share.symbol}-demo-${i}-${now}`,
      price,
      size,
      timestamp: new Date(now - i * (2500 + Math.round(rng() * 4000))).toISOString(),
      venue: `${share.primaryVenue} (Simulated)`,
      simulated: true,
    });
  }
  return trades;
}
