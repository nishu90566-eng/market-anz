import type { MarketScopeId, ShareRecord } from '../../shared/types.js';

export type SummaryGranularity = 'day' | 'month' | 'year';

export interface MarketPeriodSummaryRow {
  periodKey: string;
  label: string;
  totalVolume: number;
  totalTradedValue: number;
  advancingCount: number;
  decliningCount: number;
  topActiveSymbol: string;
  topActiveTurnover: number;
  isSimulated: boolean;
}

export interface MarketSummaryResponse {
  exchange: MarketScopeId;
  granularity: SummaryGranularity;
  source: string;
  isSimulated: boolean;
  note: string;
  rows: MarketPeriodSummaryRow[];
}

function deterministicFactor(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

export function buildDemoPeriodSummary(
  exchange: MarketScopeId,
  shares: ShareRecord[],
  granularity: SummaryGranularity
): MarketSummaryResponse {
  const useUsdApprox = exchange === 'GLOBAL';
  const baseVol = shares.reduce((acc, s) => acc + s.volume, 0);
  const baseVal = shares.reduce(
    (acc, s) => acc + (useUsdApprox ? s.tradedValueUsdApprox : s.tradedValue),
    0
  );
  const sortedByVal = [...shares].sort((a, b) =>
    useUsdApprox ? b.tradedValueUsdApprox - a.tradedValueUsdApprox : b.tradedValue - a.tradedValue
  );

  const count = granularity === 'day' ? 30 : granularity === 'month' ? 12 : 5;
  const rows: MarketPeriodSummaryRow[] = [];
  const now = new Date();

  for (let i = 0; i < count; i++) {
    const r1 = deterministicFactor(i + 1 + exchange.charCodeAt(0));
    const r2 = deterministicFactor((i + 7) * 3 + exchange.charCodeAt(0));
    const multiplier = granularity === 'day' ? 0.78 + r1 * 0.45 : granularity === 'month' ? 21 * (0.85 + r1 * 0.32) : 252 * (0.75 + r1 * 0.4);

    let label = '';
    let periodKey = '';
    const d = new Date(now);
    if (granularity === 'day') {
      d.setDate(d.getDate() - i);
      periodKey = d.toISOString().slice(0, 10);
      label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short' });
    } else if (granularity === 'month') {
      d.setMonth(d.getMonth() - i);
      periodKey = d.toISOString().slice(0, 7);
      label = d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    } else {
      const y = d.getFullYear() - i;
      periodKey = String(y);
      label = String(y);
    }

    const totalVolume = i === 0 && granularity === 'day' ? baseVol : Math.round(baseVol * multiplier);
    const totalTradedValue = i === 0 && granularity === 'day' ? baseVal : Math.round(baseVal * multiplier);
    const advRatio = i === 0 && granularity === 'day'
      ? shares.filter((s) => s.changes.today.pct >= 0).length / Math.max(1, shares.length)
      : 0.35 + r2 * 0.35;
    const advancingCount = Math.round(shares.length * advRatio);
    const decliningCount = Math.max(0, shares.length - advancingCount);
    const topShare = sortedByVal[i % Math.min(5, Math.max(1, sortedByVal.length))];

    rows.push({
      periodKey,
      label,
      totalVolume,
      totalTradedValue,
      advancingCount,
      decliningCount,
      topActiveSymbol: topShare?.ticker ?? '—',
      topActiveTurnover: Math.round(
        ((useUsdApprox ? topShare?.tradedValueUsdApprox : topShare?.tradedValue) ?? 0) *
          (granularity === 'day' ? 1 : multiplier / 21)
      ),
      isSimulated: true,
    });
  }

  return {
    exchange,
    granularity,
    source: 'Demo Reference Summary (Simulated Sample Data — Not Live Exchange History)',
    isSimulated: true,
    note:
      'Shows total session/period shares traded and turnover. Individual buyer/seller headcounts are not reported by stock exchanges and are never fabricated.',
    rows,
  };
}
