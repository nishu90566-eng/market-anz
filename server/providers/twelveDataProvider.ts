import { EXCHANGES } from '../../shared/markets.js';
import type {
  CandlePoint,
  ExchangeId,
  FeedHealthSnapshot,
  MarketScopeId,
  ProviderCapabilities,
  ShareDetailResponse,
  ShareRecord,
} from '../../shared/types.js';
import { computeRsi14, computeSma } from '../data/candles.js';
import { SEED_SHARES } from '../data/universe.js';
import type { MarketDataProvider } from './types.js';

interface TwelveQuoteResponse {
  symbol?: string;
  name?: string;
  exchange?: string;
  currency?: string;
  datetime?: string;
  open?: string;
  high?: string;
  low?: string;
  close?: string;
  volume?: string;
  previous_close?: string;
  change?: string;
  percent_change?: string;
  fifty_two_week?: { low?: string; high?: string };
  status?: string;
  code?: number;
  message?: string;
}

export class TwelveDataProvider implements MarketDataProvider {
  readonly id = 'twelvedata' as const;
  private apiKey: string;
  private shares = new Map<string, ShareRecord>();
  private listeners = new Set<(exchange: ExchangeId, shares: ShareRecord[]) => void>();
  private status: FeedHealthSnapshot['status'] = 'disconnected';
  private lastUpdated = new Date().toISOString();
  private errorDetail: string | null = null;
  private creditsLeft: number | null = null;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
    for (const spec of SEED_SHARES) {
      this.shares.set(spec.symbol, {
        symbol: spec.symbol,
        ticker: spec.ticker,
        name: spec.name,
        exchange: spec.exchange,
        country: EXCHANGES[spec.exchange].country,
        primaryVenue: spec.primaryVenue,
        sector: spec.sector,
        industry: spec.industry,
        indices: spec.indices,
        currency: EXCHANGES[spec.exchange].currency,
        price: 0,
        prevClose: 0,
        open: 0,
        dayHigh: 0,
        dayLow: 0,
        bid: null,
        ask: null,
        bidSize: null,
        askSize: null,
        volume: 0,
        avgVolume30d: spec.refAvgVolume,
        tradedValue: 0,
        marketCap: spec.refMarketCap,
        marketCapUsdApprox: Math.round(spec.refMarketCap * EXCHANGES[spec.exchange].fxToUsdApprox),
        tradedValueUsdApprox: 0,
        tradeCount: null,
        buyerCount: null,
        sellerCount: null,
        volatility30dPct: spec.volatility30dPct,
        rsi14: null,
        sma20: null,
        changes: {
          today: { delta: 0, pct: 0 },
          '1d': { delta: 0, pct: 0 },
          '1w': { delta: 0, pct: 0 },
          '1m': { delta: 0, pct: 0 },
          '1y': { delta: 0, pct: 0 },
        },
        watchCount: spec.watchCount,
        fundamentals: null,
        secFiling: null,
        analystRating: null,
        dataStatus: 'disconnected',
        providerName: 'Twelve Data API',
        lastUpdated: new Date().toISOString(),
        isSimulated: false,
        delayMinutes: spec.exchange === 'US' ? 0 : 15,
        missingFields: ['bid/ask', 'recentTrades (requires WS Pro plan)', 'analystRating', 'buySellOrderFlow'],
      });
    }
  }

  getCapabilities(): ProviderCapabilities {
    return {
      providerId: 'twelvedata',
      providerName: 'Twelve Data API',
      isDemo: false,
      supportsStreaming: true,
      supportedExchanges: ['US', 'NSE', 'LSE', 'TSE', 'XETRA', 'HKEX'],
      delayedExchanges: ['NSE', 'LSE', 'TSE', 'XETRA', 'HKEX'],
      delayMinutesByExchange: { NSE: 15, LSE: 15, TSE: 15, XETRA: 15, HKEX: 15 },
      providesBidAsk: false,
      providesRecentTrades: false,
      providesAnalystRatings: false,
      ratingsProviderName: null,
      providesBuySellOrderFlow: false,
      providesFundamentals: false,
      rateLimitNote: 'Basic free plan: 8 API credits/min, 800/day (1 credit/symbol). NSE/LSE require Grow/Pro plans.',
      licensingNote: 'International exchange data (NSE/LSE) requires paid Twelve Data subscription.',
      envVarsRequired: ['TWELVE_DATA_API_KEY'],
    };
  }

  getHealth(): FeedHealthSnapshot {
    return {
      status: this.status,
      providerId: 'twelvedata',
      providerName: 'Twelve Data API',
      isDemo: false,
      lastUpdated: this.lastUpdated,
      message:
        this.status === 'live' || this.status === 'delayed'
          ? 'Connected to Twelve Data REST API.'
          : this.errorDetail || 'Ready to query Twelve Data REST API.',
      errorDetail: this.errorDetail,
      rateLimitRemaining: this.creditsLeft,
      rateLimitResetAt: null,
      simulatedFault: 'none',
      capabilities: this.getCapabilities(),
    };
  }

  subscribe(listener: (exchange: ExchangeId, shares: ShareRecord[]) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private toTwelveSymbol(symbol: string): string {
    if (symbol.endsWith('.NS')) return `${symbol.replace('.NS', '')}:NSE`;
    if (symbol.endsWith('.L')) return `${symbol.replace('.L', '')}:LSE`;
    if (symbol.endsWith('.T')) return `${symbol.replace('.T', '')}:TSE`;
    if (symbol.endsWith('.DE')) return `${symbol.replace('.DE', '')}:XETR`;
    if (symbol.endsWith('.HK')) return `${symbol.replace('.HK', '')}:HKEX`;
    return symbol;
  }

  async getShares(scope: MarketScopeId): Promise<ShareRecord[]> {
    const candidates = Array.from(this.shares.values()).filter((s) =>
      scope === 'GLOBAL' ? true : s.exchange === scope
    );
    const batch = candidates.slice(0, 6);
    const mapped = batch.map((s) => this.toTwelveSymbol(s.symbol)).join(',');
    try {
      const res = await fetch(
        `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(mapped)}`,
        { headers: { Authorization: `apikey ${this.apiKey}` } }
      );
      const rem = res.headers.get('api-credits-left');
      if (rem !== null) this.creditsLeft = Number(rem);

      if (res.status === 429) {
        this.status = 'rate_limited';
        this.errorDetail = 'Twelve Data HTTP 429 — minutely or daily API credits exhausted.';
        throw new Error(this.errorDetail);
      }
      if (!res.ok) {
        this.status = 'error';
        this.errorDetail = `Twelve Data HTTP ${res.status} error.`;
        throw new Error(this.errorDetail);
      }

      const payload = (await res.json()) as Record<string, TwelveQuoteResponse> | TwelveQuoteResponse;
      if (typeof (payload as TwelveQuoteResponse).code === 'number' && (payload as TwelveQuoteResponse).code! >= 400) {
        const errPayload = payload as TwelveQuoteResponse;
        this.status = errPayload.code === 429 ? 'rate_limited' : 'error';
        const msg = errPayload.message || `Twelve Data error ${errPayload.code}`;
        this.errorDetail = msg;
        throw new Error(msg);
      }

      const entries: Array<[string, TwelveQuoteResponse]> =
        batch.length === 1
          ? [[this.toTwelveSymbol(batch[0].symbol), payload as TwelveQuoteResponse]]
          : Object.entries(payload as Record<string, TwelveQuoteResponse>);

      for (const [key, q] of entries) {
        if (!q || q.status === 'error' || !q.close) continue;
        const orig = batch.find((s) => this.toTwelveSymbol(s.symbol) === key);
        if (!orig) continue;
        orig.price = Number(Number(q.close).toFixed(2));
        orig.open = Number(Number(q.open || q.close).toFixed(2));
        orig.dayHigh = Number(Number(q.high || q.close).toFixed(2));
        orig.dayLow = Number(Number(q.low || q.close).toFixed(2));
        orig.prevClose = Number(Number(q.previous_close || q.close).toFixed(2));
        orig.volume = Number(q.volume || 0);
        orig.tradedValue = Math.round(orig.price * orig.volume);
        orig.tradedValueUsdApprox = Math.round(
          orig.tradedValue * EXCHANGES[orig.exchange].fxToUsdApprox
        );
        const delta = Number(Number(q.change || 0).toFixed(2));
        const pct = Number(Number(q.percent_change || 0).toFixed(2));
        orig.changes.today = { delta, pct };
        orig.changes['1d'] = { delta, pct };
        orig.dataStatus = orig.exchange === 'US' ? 'live' : 'delayed';
        orig.lastUpdated = q.datetime ? new Date(q.datetime).toISOString() : new Date().toISOString();
      }
      this.status = scope === 'US' || scope === 'GLOBAL' ? 'live' : 'delayed';
      this.errorDetail = null;
      this.lastUpdated = new Date().toISOString();
    } catch (err) {
      this.errorDetail = err instanceof Error ? err.message : String(err);
      if (this.status !== 'rate_limited') this.status = 'error';
      throw err;
    }

    return candidates.filter((s) => s.price > 0);
  }

  async getShareDetail(symbol: string): Promise<ShareDetailResponse | null> {
    const share = this.shares.get(symbol);
    if (!share) return null;

    const tsSymbol = this.toTwelveSymbol(symbol);
    const candlesByPeriod: Record<'1d' | '1w' | '1m' | '1y', CandlePoint[]> = {
      '1d': [],
      '1w': [],
      '1m': [],
      '1y': [],
    };

    try {
      const res = await fetch(
        `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(tsSymbol)}&interval=1day&outputsize=30`,
        { headers: { Authorization: `apikey ${this.apiKey}` } }
      );
      const data = (await res.json()) as {
        values?: Array<{ datetime: string; open: string; high: string; low: string; close: string; volume: string }>;
      };
      if (Array.isArray(data.values)) {
        candlesByPeriod['1m'] = [...data.values].reverse().map((v) => ({
          timestamp: v.datetime,
          label: v.datetime,
          open: Number(v.open),
          high: Number(v.high),
          low: Number(v.low),
          close: Number(v.close),
          volume: Number(v.volume || 0),
        }));
        const closes = candlesByPeriod['1m'].map((c) => c.close);
        share.rsi14 = computeRsi14(closes);
        share.sma20 = computeSma(closes, 20);
      }
    } catch (err) {
      this.errorDetail = err instanceof Error ? err.message : String(err);
    }

    return {
      share,
      health: this.getHealth(),
      candlesByPeriod,
      recentTrades: [],
    };
  }
}
