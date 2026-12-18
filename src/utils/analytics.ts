import type { ShareRecord } from '@shared/types';

export interface ScreenerFilters {
  minVolume: number;
  minRvol: number;
  maxVolatilityPct: number;
  marketCapTier: 'all' | 'mega' | 'large' | 'mid';
  maxPeRatio: number | null;
  minDividendPct: number | null;
}

export const DEFAULT_SCREENER_FILTERS: ScreenerFilters = {
  minVolume: 0,
  minRvol: 0,
  maxVolatilityPct: 100,
  marketCapTier: 'all',
  maxPeRatio: null,
  minDividendPct: null,
};

export function computeRvol(share: ShareRecord): number {
  if (!share.avgVolume30d || share.avgVolume30d <= 0) return 1;
  return Number((share.volume / share.avgVolume30d).toFixed(2));
}

export function computeGapPct(share: ShareRecord): number {
  if (!share.prevClose || share.prevClose <= 0) return 0;
  return Number((((share.open - share.prevClose) / share.prevClose) * 100).toFixed(2));
}

export function matchesScreener(share: ShareRecord, filters: ScreenerFilters): boolean {
  if (filters.minVolume > 0 && share.volume < filters.minVolume) return false;
  if (filters.minRvol > 0 && computeRvol(share) < filters.minRvol) return false;
  if (filters.maxVolatilityPct < 100 && share.volatility30dPct > filters.maxVolatilityPct) return false;

  // Normalized thresholds using approximate USD equivalents across all 6 currencies
  const usdCap = share.marketCapUsdApprox || share.marketCap;
  const megaCutoff = 200e9;
  const largeCutoff = 50e9;

  if (filters.marketCapTier === 'mega' && usdCap < megaCutoff) return false;
  if (filters.marketCapTier === 'large' && (usdCap < largeCutoff || usdCap >= megaCutoff)) return false;
  if (filters.marketCapTier === 'mid' && usdCap >= largeCutoff) return false;

  if (filters.maxPeRatio !== null) {
    if (!share.fundamentals?.peRatio || share.fundamentals.peRatio > filters.maxPeRatio) return false;
  }

  if (filters.minDividendPct !== null) {
    if (!share.fundamentals?.dividendYieldPct || share.fundamentals.dividendYieldPct < filters.minDividendPct) {
      return false;
    }
  }

  return true;
}

export interface DurabilityBreakdown {
  available: boolean;
  compositeScore: number | null; // 0-100
  label: string;
  source: string;
  asOfDate: string;
  inputs: Array<{
    name: string;
    rawValue: string;
    weightPct: number;
    subScore: number;
    rationale: string;
  }>;
  disclaimer: string;
}

/**
 * Computes a transparent, inspectable "Business & Liquidity Durability" summary.
 * Not a buy/sell signal or prediction; strictly reflects observable balance-sheet,
 * margin, volatility, and turnover inputs when available.
 */
export function computeDurabilityBreakdown(share: ShareRecord): DurabilityBreakdown {
  const f = share.fundamentals;
  if (!f || (f.netMarginPct === null && f.debtToEquity === null)) {
    return {
      available: false,
      compositeScore: null,
      label: 'Unavailable from active feed',
      source: f?.source ?? share.providerName,
      asOfDate: f?.asOfDate ?? share.lastUpdated.slice(0, 10),
      inputs: [],
      disclaimer:
        'Underlying profitability and leverage statements are not provided by the active data feed for this instrument.',
    };
  }

  // 1. Profitability (Net Margin %, weight 35%)
  const margin = f.netMarginPct ?? 0;
  const marginScore = Math.max(0, Math.min(100, Math.round(((margin + 5) / 35) * 100)));

  // 2. Balance Sheet Leverage (Debt/Equity, weight 25%) — null for banks where D/E isn't standard
  const de = f.debtToEquity;
  const deScore =
    de === null
      ? 60
      : Math.max(0, Math.min(100, Math.round(100 - Math.min(de, 3.0) * 30)));

  // 3. Price Stability (Inverse 30d Volatility, weight 20%)
  const volScore = Math.max(0, Math.min(100, Math.round(100 - Math.max(0, share.volatility30dPct - 12) * 1.9)));

  // 4. Market Liquidity (Volume vs 30d Avg & Turnover, weight 20%)
  const relVol = share.avgVolume30d > 0 ? share.volume / share.avgVolume30d : 1;
  const liqScore = Math.max(20, Math.min(100, Math.round(65 + (relVol - 0.8) * 35)));

  const composite = Math.round(marginScore * 0.35 + deScore * 0.25 + volScore * 0.2 + liqScore * 0.2);

  return {
    available: true,
    compositeScore: composite,
    label: composite >= 75 ? 'High Measured Stability' : composite >= 55 ? 'Moderate Profile' : 'Elevated Variability',
    source: f.source,
    asOfDate: f.asOfDate,
    inputs: [
      {
        name: 'Net Profit Margin',
        rawValue: f.netMarginPct !== null ? `${f.netMarginPct.toFixed(1)}%` : 'N/A',
        weightPct: 35,
        subScore: marginScore,
        rationale: 'Higher net margin offers greater operating buffer during revenue slowdowns.',
      },
      {
        name: 'Debt-to-Equity',
        rawValue: f.debtToEquity !== null ? `${f.debtToEquity.toFixed(2)}x` : 'N/A (Sector standard)',
        weightPct: 25,
        subScore: deScore,
        rationale: 'Lower non-financial leverage reduces refinancing sensitivity (neutral 60/100 assigned when N/A for banks).',
      },
      {
        name: '30D Price Volatility',
        rawValue: `${share.volatility30dPct.toFixed(1)}%`,
        weightPct: 20,
        subScore: volScore,
        rationale: 'Lower realized swing range indicates steadier recent trading behavior.',
      },
      {
        name: 'Relative Liquidity',
        rawValue: `${(relVol * 100).toFixed(0)}% of 30d avg`,
        weightPct: 20,
        subScore: liqScore,
        rationale: 'Active turnover supports tighter execution spreads.',
      },
    ],
    disclaimer:
      'Transparent weighted summary of historical financial & trading figures. It is NOT a rating, return forecast, or guarantee of future safety.',
  };
}

export function getMomentumContext(share: ShareRecord): {
  summary: string;
  smaSpreadPct: number | null;
  dayRangePct: number | null;
  explanation: string;
} {
  const smaSpreadPct =
    share.sma20 && share.sma20 > 0
      ? Number((((share.price - share.sma20) / share.sma20) * 100).toFixed(2))
      : null;

  const rangeSpan = share.dayHigh - share.dayLow;
  const dayRangePct =
    rangeSpan > 0 ? Math.round(((share.price - share.dayLow) / rangeSpan) * 100) : null;

  let summary = 'Neutral Trend Context';
  if (share.rsi14 !== null) {
    if (share.rsi14 >= 70) summary = 'Extended Short-Term Gains (RSI ≥ 70)';
    else if (share.rsi14 <= 30) summary = 'Recent Pullback / Weak Momentum (RSI ≤ 30)';
    else if (smaSpreadPct !== null && smaSpreadPct > 1.5) summary = 'Trading Above 20D Average';
    else if (smaSpreadPct !== null && smaSpreadPct < -1.5) summary = 'Trading Below 20D Average';
  }

  return {
    summary,
    smaSpreadPct,
    dayRangePct,
    explanation:
      'RSI-14 measures the speed of recent 14-period closing gains vs. losses (0–100). 20D SMA compares current price to its 20-day mean. Both are backward-looking descriptive statistics—they do not predict reversals or optimal entry timing.',
  };
}
