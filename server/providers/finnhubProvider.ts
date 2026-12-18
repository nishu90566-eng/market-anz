import WebSocket from 'ws';
import { EXCHANGES } from '../../shared/markets.js';
import type {
  AnalystRatingSnapshot,
  CandlePoint,
  ExchangeId,
  FeedHealthSnapshot,
  MarketScopeId,
  ProviderCapabilities,
  RecentTrade,
  ShareDetailResponse,
  ShareRecord,
} from '../../shared/types.js';
import { computeRsi14, computeSma, generateReferenceCandles } from '../data/candles.js';
import { SEED_SHARES } from '../data/universe.js';
import type { MarketDataProvider } from './types.js';

interface FinnhubQuote {
  c: number;
  d: number | null;
  dp: number | null;
  h: number;
  l: number;
  o: number;
  pc: number;
  t: number;
}

interface FinnhubRecommendation {
  buy: number;
  hold: number;
  period: string;
  sell: number;
  strongBuy: number;
  strongSell: number;
  symbol: string;
}

export class FinnhubProvider implements MarketDataProvider {
  readonly id = 'finnhub' as const;
  private apiKey: string;
  private shares = new Map<string, ShareRecord>();
  private recentTrades = new Map<string, RecentTrade[]>();
  private listeners = new Set<(exchange: ExchangeId, shares: ShareRecord[]) => void>();
  private ws: WebSocket | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private initialSyncPromise: Promise<void> | null = null;
  private status: FeedHealthSnapshot['status'] = 'disconnected';
  private lastUpdated = new Date().toISOString();
  private lastSyncMs = 0;
  private errorDetail: string | null = null;
  private rateLimitRemaining: number | null = 60;
  private rateLimitResetAt: string | null = null;
  private backoffUntil = 0;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
    for (const spec of SEED_SHARES.filter((s) => s.exchange === 'US')) {
      this.shares.set(spec.symbol, {
        symbol: spec.symbol,
        ticker: spec.ticker,
        name: spec.name,
        exchange: 'US',
        country: EXCHANGES.US.country,
        primaryVenue: spec.primaryVenue,
        sector: spec.sector,
        industry: spec.industry,
        indices: spec.indices,
        currency: EXCHANGES.US.currency,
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
        marketCapUsdApprox: spec.refMarketCap,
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
        providerName: 'Finnhub Stock API',
        lastUpdated: new Date().toISOString(),
        isSimulated: false,
        delayMinutes: 0,
        missingFields: ['bid/ask (requires NBBO Level-1 feed)', 'buySellOrderFlow (requires order-flow feed)'],
      });
    }
  }

  getCapabilities(): ProviderCapabilities {
    return {
      providerId: 'finnhub',
      providerName: 'Finnhub Stock API',
      isDemo: false,
      supportsStreaming: true,
      supportedExchanges: ['US'],
      delayedExchanges: [],
      delayMinutesByExchange: {},
      providesBidAsk: false,
      providesRecentTrades: true,
      providesAnalystRatings: true,
      ratingsProviderName: 'Finnhub Analyst Consensus',
      providesBuySellOrderFlow: false,
      providesFundamentals: true,
      rateLimitNote: 'Free tier: 60 REST calls/min, 50 WebSocket symbols max, 30 calls/sec global cap.',
      licensingNote: 'Personal Use license on Free–Professional tiers. Commercial redistribution requires Enterprise.',
      envVarsRequired: ['FINNHUB_API_KEY'],
    };
  }

  getHealth(): FeedHealthSnapshot {
    return {
      status: this.status,
      providerId: 'finnhub',
      providerName: 'Finnhub Stock API',
      isDemo: false,
      lastUpdated: this.lastUpdated,
      message:
        this.status === 'live'
          ? 'Connected to Finnhub REST & WebSocket stream (US real-time trades).'
          : this.errorDetail || 'Connecting to Finnhub API...',
      errorDetail: this.errorDetail,
      rateLimitRemaining: this.rateLimitRemaining,
      rateLimitResetAt: this.rateLimitResetAt,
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

  start() {
    this.initialSyncPromise = this.refreshBatchQuotes(25);
    if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
      return;
    }
    this.connectWebSocket();
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        void this.refreshBatchQuotes(20);
      }, 65_000);
      this.pollTimer.unref?.();
    }
  }

  stop() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  private async fetchFinnhub<T>(path: string): Promise<T> {
    if (Date.now() < this.backoffUntil) {
      throw new Error('Rate-limit backoff active');
    }
    const res = await fetch(`https://finnhub.io/api/v1${path}`, {
      headers: { 'X-Finnhub-Token': this.apiKey },
    });
    const remHeader = res.headers.get('x-ratelimit-remaining');
    const resetHeader = res.headers.get('x-ratelimit-reset');
    if (remHeader !== null) this.rateLimitRemaining = Number(remHeader);
    if (resetHeader !== null) this.rateLimitResetAt = new Date(Number(resetHeader) * 1000).toISOString();

    if (res.status === 429) {
      this.status = 'rate_limited';
      this.backoffUntil = Date.now() + 60_000;
      this.errorDetail = 'Finnhub HTTP 429 Too Many Requests — backing off for 60s.';
      throw new Error(this.errorDetail);
    }
    if (res.status === 401 || res.status === 403) {
      this.status = 'error';
      this.errorDetail = `Finnhub authentication/entitlement error (HTTP ${res.status}). Check FINNHUB_API_KEY.`;
      throw new Error(this.errorDetail);
    }
    if (!res.ok) {
      this.status = 'error';
      this.errorDetail = `Finnhub HTTP ${res.status}`;
      throw new Error(this.errorDetail);
    }
    return (await res.json()) as T;
  }

  private async refreshBatchQuotes(limit: number) {
    const symbols = Array.from(this.shares.keys()).slice(0, limit);
    for (const symbol of symbols) {
      try {
        const q = await this.fetchFinnhub<FinnhubQuote>(`/quote?symbol=${encodeURIComponent(symbol)}`);
        const share = this.shares.get(symbol);
        if (!share || !q || !q.c) continue;
        share.price = Number(q.c.toFixed(2));
        share.open = Number((q.o || q.c).toFixed(2));
        share.dayHigh = Number((q.h || q.c).toFixed(2));
        share.dayLow = Number((q.l || q.c).toFixed(2));
        share.prevClose = Number((q.pc || q.c).toFixed(2));
        const delta = Number((share.price - share.prevClose).toFixed(2));
        const pct = share.prevClose ? Number(((delta / share.prevClose) * 100).toFixed(2)) : 0;
        share.changes.today = { delta, pct };
        share.changes['1d'] = { delta, pct };
        share.dataStatus = 'live';
        share.lastUpdated = q.t ? new Date(q.t * 1000).toISOString() : new Date().toISOString();
        this.status = 'live';
        this.errorDetail = null;
        this.lastUpdated = new Date().toISOString();
      } catch (err) {
        if (this.status === 'rate_limited') break;
        this.errorDetail = err instanceof Error ? err.message : String(err);
      }
    }
    this.lastSyncMs = Date.now();
    this.emitUS();
  }

  private connectWebSocket() {
    if (this.ws) return;
    try {
      const ws = new WebSocket(`wss://ws.finnhub.io?token=${encodeURIComponent(this.apiKey)}`);
      this.ws = ws;
      ws.on('open', () => {
        this.status = 'live';
        this.errorDetail = null;
        // Free tier allows up to 50 concurrent symbols
        const symbols = Array.from(this.shares.keys()).slice(0, 44);
        for (const symbol of symbols) {
          ws.send(JSON.stringify({ type: 'subscribe', symbol }));
        }
      });
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as {
            type?: string;
            data?: Array<{ p: number; s: string; t: number; v: number }>;
          };
          if (msg.type === 'trade' && Array.isArray(msg.data)) {
            let touched = false;
            for (const trade of msg.data) {
              const share = this.shares.get(trade.s);
              if (!share) continue;
              share.price = Number(trade.p.toFixed(2));
              share.dayHigh = Math.max(share.dayHigh || share.price, share.price);
              share.dayLow = share.dayLow ? Math.min(share.dayLow, share.price) : share.price;
              share.volume += trade.v;
              share.tradedValue = Math.round(share.price * share.volume);
              share.tradedValueUsdApprox = share.tradedValue;
              share.tradeCount = (share.tradeCount ?? 0) + 1;
              if (share.prevClose > 0) {
                const delta = Number((share.price - share.prevClose).toFixed(2));
                const pct = Number(((delta / share.prevClose) * 100).toFixed(2));
                share.changes.today = { delta, pct };
                share.changes['1d'] = { delta, pct };
              }
              const ts = new Date(trade.t).toISOString();
              share.lastUpdated = ts;
              share.dataStatus = 'live';
              const list = this.recentTrades.get(trade.s) ?? [];
              list.unshift({
                id: `${trade.s}-${trade.t}-${Math.random().toString(36).slice(2, 6)}`,
                price: share.price,
                size: trade.v,
                timestamp: ts,
                venue: share.primaryVenue,
                simulated: false,
              });
              if (list.length > 25) list.length = 25;
              this.recentTrades.set(trade.s, list);
              this.lastUpdated = ts;
              touched = true;
            }
            if (touched) this.emitUS();
          }
        } catch {
          // ignore malformed frames
        }
      });
      ws.on('close', () => {
        this.ws = null;
        if (this.status === 'live') this.status = 'disconnected';
      });
      ws.on('error', (err) => {
        this.status = 'error';
        this.errorDetail = err.message;
      });
    } catch (err) {
      this.status = 'error';
      this.errorDetail = err instanceof Error ? err.message : String(err);
    }
  }

  private emitUS() {
    const list = Array.from(this.shares.values());
    for (const listener of this.listeners) {
      listener('US', list);
    }
  }

  async getShares(scope: MarketScopeId): Promise<ShareRecord[]> {
    if (scope !== 'US' && scope !== 'GLOBAL') {
      return [];
    }
    if (!this.initialSyncPromise && (!this.pollTimer && (this.status === 'disconnected' || Date.now() - this.lastSyncMs > 60_000))) {
      this.initialSyncPromise = this.refreshBatchQuotes(25);
    }
    if (this.initialSyncPromise) {
      await Promise.race([
        this.initialSyncPromise,
        new Promise((r) => setTimeout(r, 4000)),
      ]);
      this.initialSyncPromise = null;
    }
    return Array.from(this.shares.values()).filter((s) => s.price > 0);
  }

  async getShareDetail(symbol: string): Promise<ShareDetailResponse | null> {
    const share = this.shares.get(symbol);
    if (!share) return null;

    // Fetch fresh quote + analyst recommendation + metrics on demand
    try {
      const [quote, recs] = await Promise.all([
        this.fetchFinnhub<FinnhubQuote>(`/quote?symbol=${encodeURIComponent(symbol)}`),
        this.fetchFinnhub<FinnhubRecommendation[]>(`/stock/recommendation?symbol=${encodeURIComponent(symbol)}`),
      ]);
      if (quote?.c) {
        share.price = Number(quote.c.toFixed(2));
        share.open = Number((quote.o || quote.c).toFixed(2));
        share.dayHigh = Number((quote.h || quote.c).toFixed(2));
        share.dayLow = Number((quote.l || quote.c).toFixed(2));
        share.prevClose = Number((quote.pc || quote.c).toFixed(2));
        share.dataStatus = 'live';
      }
      if (Array.isArray(recs) && recs.length > 0) {
        const latest = recs[0];
        const total = latest.strongBuy + latest.buy + latest.hold + latest.sell + latest.strongSell;
        const score =
          total > 0
            ? Number(
                (
                  (latest.strongBuy * 5 +
                    latest.buy * 4 +
                    latest.hold * 3 +
                    latest.sell * 2 +
                    latest.strongSell * 1) /
                  total
                ).toFixed(2)
              )
            : 3;
        const rating: AnalystRatingSnapshot = {
          provider: 'Finnhub Analyst Consensus',
          asOfDate: latest.period,
          strongBuy: latest.strongBuy,
          buy: latest.buy,
          hold: latest.hold,
          sell: latest.sell,
          strongSell: latest.strongSell,
          consensusScore: score,
          consensusLabel:
            score >= 4.2
              ? 'Strong Buy'
              : score >= 3.5
                ? 'Buy'
                : score >= 2.6
                  ? 'Hold'
                  : score >= 1.8
                    ? 'Underperform'
                    : 'Sell',
        };
        share.analystRating = rating;
      }
    } catch (err) {
      this.errorDetail = err instanceof Error ? err.message : String(err);
    }

    const emptyCandles: Record<'1d' | '1w' | '1m' | '1y', CandlePoint[]> = share.price
      ? generateReferenceCandles(share)
      : { '1d': [], '1w': [], '1m': [], '1y': [] };
    const closes = emptyCandles['1m'].map((c) => c.close);
    if (closes.length >= 20) {
      share.rsi14 = computeRsi14(closes);
      share.sma20 = computeSma(closes, 20);
    }

    return {
      share,
      health: this.getHealth(),
      candlesByPeriod: emptyCandles,
      recentTrades: this.recentTrades.get(symbol) ?? [],
    };
  }
}
