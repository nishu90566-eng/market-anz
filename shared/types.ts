export type ExchangeId = 'US' | 'NSE' | 'LSE' | 'TSE' | 'XETRA' | 'HKEX';
export type MarketScopeId = ExchangeId | 'GLOBAL';

export type CurrencyCode = 'USD' | 'INR' | 'GBP' | 'JPY' | 'EUR' | 'HKD';

export type DataFeedStatus =
  | 'live'
  | 'delayed'
  | 'demo'
  | 'stale'
  | 'disconnected'
  | 'rate_limited'
  | 'error';

export type MarketSessionState = 'open' | 'pre_market' | 'after_hours' | 'closed';

export type ColorPeriod = 'today' | '1d' | '1w' | '1m' | '1y';
export type SizeMetric = 'marketCap' | 'tradedValue' | 'volume';
export type GroupByOption = 'sector' | 'industry' | 'index' | 'country';
export type ExperienceMode = 'guided' | 'pro';

export interface ExchangeConfig {
  id: ExchangeId;
  country: string;
  flag: string;
  name: string;
  shortName: string;
  currency: CurrencyCode;
  currencySymbol: '$' | '₹' | '£' | '¥' | '€' | 'HK$';
  fxToUsdApprox: number; // Used strictly for cross-country treemap area comparison
  timeZone: string;
  regularHoursLabel: string;
  openHour: number;
  openMinute: number;
  closeHour: number;
  closeMinute: number;
  preMarketOpenHour?: number;
  preMarketOpenMinute?: number;
  afterHoursCloseHour?: number;
  afterHoursCloseMinute?: number;
  indices: string[];
  notes: string;
}

export interface SecFilingSnapshot {
  cik: string;
  entityName: string;
  form: string;
  fiscalEndDate: string;
  filedDate: string;
  revenueUsd: number | null;
  revenuePrevUsd: number | null;
  netIncomeUsd: number | null;
  epsDilutedUsd: number | null;
  stockholdersEquityUsd: number | null;
  longTermDebtUsd: number | null;
  source: string;
}

export interface FxRatesSnapshot {
  base: 'USD';
  date: string;
  source: string;
  isLive: boolean;
  ratesPerUsd: Record<CurrencyCode, number>;
}

export interface FundamentalsSnapshot {
  peRatio: number | null;
  eps: number | null;
  dividendYieldPct: number | null;
  week52High: number | null;
  week52Low: number | null;
  beta: number | null;
  netMarginPct: number | null;
  debtToEquity: number | null;
  revenueGrowthYoYPct: number | null;
  source: string;
  asOfDate: string;
  isReferenceSample: boolean;
}

export interface AnalystRatingSnapshot {
  provider: string;
  asOfDate: string;
  strongBuy: number;
  buy: number;
  hold: number;
  sell: number;
  strongSell: number;
  consensusScore: number; // 1.0 (Sell) to 5.0 (Strong Buy)
  consensusLabel: 'Strong Buy' | 'Buy' | 'Hold' | 'Underperform' | 'Sell';
}

export interface RecentTrade {
  id: string;
  price: number;
  size: number;
  timestamp: string;
  venue: string;
  simulated: boolean;
}

export interface CandlePoint {
  timestamp: string;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ShareRecord {
  symbol: string;
  ticker: string; // Display ticker without exchange suffix
  name: string;
  exchange: ExchangeId;
  country: string;
  primaryVenue: string;
  sector: string;
  industry: string;
  indices: string[];
  currency: CurrencyCode;
  price: number;
  prevClose: number;
  open: number;
  dayHigh: number;
  dayLow: number;
  bid: number | null;
  ask: number | null;
  bidSize: number | null;
  askSize: number | null;
  volume: number;
  avgVolume30d: number;
  tradedValue: number;
  marketCap: number; // in local currency units
  marketCapUsdApprox: number; // normalized strictly for cross-country sizing
  tradedValueUsdApprox: number;
  tradeCount: number | null;
  buyerCount: number | null;
  sellerCount: number | null;
  volatility30dPct: number;
  rsi14: number | null;
  sma20: number | null;
  changes: Record<ColorPeriod, { delta: number; pct: number }>;
  watchCount: number;
  fundamentals: FundamentalsSnapshot | null;
  secFiling: SecFilingSnapshot | null;
  analystRating: AnalystRatingSnapshot | null;
  dataStatus: DataFeedStatus;
  providerName: string;
  lastUpdated: string;
  isSimulated: boolean;
  delayMinutes: number;
  missingFields: string[];
}

export interface ProviderCapabilities {
  providerId: 'demo' | 'finnhub' | 'twelvedata' | 'alpaca';
  providerName: string;
  isDemo: boolean;
  supportsStreaming: boolean;
  supportedExchanges: ExchangeId[];
  delayedExchanges: ExchangeId[];
  delayMinutesByExchange: Partial<Record<ExchangeId, number>>;
  providesBidAsk: boolean;
  providesRecentTrades: boolean;
  providesAnalystRatings: boolean;
  ratingsProviderName: string | null;
  providesBuySellOrderFlow: boolean;
  providesFundamentals: boolean;
  rateLimitNote: string;
  licensingNote: string;
  envVarsRequired: string[];
}

export interface FeedHealthSnapshot {
  status: DataFeedStatus;
  providerId: 'demo' | 'finnhub' | 'twelvedata' | 'alpaca';
  providerName: string;
  isDemo: boolean;
  lastUpdated: string;
  message: string;
  errorDetail: string | null;
  rateLimitRemaining: number | null;
  rateLimitResetAt: string | null;
  simulatedFault: 'none' | 'disconnected' | 'stale' | 'rate_limited' | 'error';
  capabilities: ProviderCapabilities;
}

export interface MarketOverviewResponse {
  scope: MarketScopeId;
  exchange: ExchangeConfig;
  allExchanges: ExchangeConfig[];
  fxRates: FxRatesSnapshot;
  session: {
    state: MarketSessionState;
    localTimeFormatted: string;
    nextTransitionLabel: string;
  };
  health: FeedHealthSnapshot;
  shares: ShareRecord[];
  lastSyncMs: number;
}

export interface ShareDetailResponse {
  share: ShareRecord;
  health: FeedHealthSnapshot;
  candlesByPeriod: Record<'1d' | '1w' | '1m' | '1y', CandlePoint[]>;
  recentTrades: RecentTrade[];
}

export interface Watchlist {
  id: string;
  name: string;
  symbols: string[];
  createdAt: string;
}

export interface ShareNote {
  id: string;
  symbol: string;
  text: string;
  updatedAt: string;
}

export interface PriceAlert {
  id: string;
  symbol: string;
  exchange: ExchangeId;
  condition: 'price_above' | 'price_below' | 'pct_above' | 'pct_below';
  threshold: number;
  active: boolean;
  triggeredAt: string | null;
  createdAt: string;
}
