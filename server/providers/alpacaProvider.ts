import WebSocket from 'ws';
import { EXCHANGES } from '../../shared/markets.js';
import type {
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

interface AlpacaBar {
  o?: number;
  h?: number;
  l?: number;
  c?: number;
  v?: number;
  t?: string;
}

interface AlpacaSnapshot {
  latestTrade?: { p?: number; s?: number; t?: string; x?: string };
  latestQuote?: { bp?: number; bs?: number; ap?: number; as?: number; t?: string };
  dailyBar?: AlpacaBar;
  prevDailyBar?: AlpacaBar;
}

export class AlpacaProvider implements MarketDataProvider {
  readonly id = 'alpaca' as const;
  private apiKey: string;
  private apiSecret: string;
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

  constructor(apiKey: string, apiSecret: string) {
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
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
        providerName: 'Alpaca Market Data API (IEX Feed)',
        lastUpdated: new Date().toISOString(),
        isSimulated: false,
        delayMinutes: 0,
        missingFields: ['analystRating (no rating endpoint)', 'buySellOrderFlow (requires tick classification)'],
      });
    }
  }

  getCapabilities(): ProviderCapabilities {
    return {
      providerId: 'alpaca',
      providerName: 'Alpaca Market Data API (IEX Free Feed)',
      isDemo: false,
      supportsStreaming: true,
      supportedExchanges: ['US'],
      delayedExchanges: [],
      delayMinutesByExchange: {},
      providesBidAsk: true,
      providesRecentTrades: true,
      providesAnalystRatings: false,
      ratingsProviderName: null,
      providesBuySellOrderFlow: false,
      providesFundamentals: false,
      rateLimitNote: 'Free tier: 200 REST calls/min, batched snapshots, real-time IEX WebSocket up to 30 symbols.',
      licensingNote: 'Free IEX feed covers single-exchange real-time US trades/quotes; Algo Trader Plus unlocks full SIP.',
      envVarsRequired: ['ALPACA_API_KEY', 'ALPACA_API_SECRET'],
    };
  }

  getHealth(): FeedHealthSnapshot {
    return {
      status: this.status,
      providerId: 'alpaca',
      providerName: 'Alpaca Market Data API (IEX Free Feed)',
      isDemo: false,
      lastUpdated: this.lastUpdated,
      message:
        this.status === 'live'
          ? 'Connected to Alpaca Market Data (US real-time IEX snapshots & WebSocket).'
          : this.errorDetail || 'Connecting to Alpaca Market Data...',
      errorDetail: this.errorDetail,
      rateLimitRemaining: null,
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

  start() {
    this.initialSyncPromise = this.refreshSnapshots();
    if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
      return;
    }
    this.connectWebSocket();
    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        void this.refreshSnapshots();
      }, 20_000);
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

  private async refreshSnapshots() {
    const symbols = Array.from(this.shares.keys()).join(',');
    try {
      const res = await fetch(
        `https://data.alpaca.markets/v2/stocks/snapshots?symbols=${encodeURIComponent(symbols)}&feed=iex`,
        {
          headers: {
            'APCA-API-KEY-ID': this.apiKey,
            'APCA-API-SECRET-KEY': this.apiSecret,
          },
          signal: AbortSignal.timeout(8000),
        }
      );

      if (res.status === 429) {
        this.status = 'rate_limited';
        this.errorDetail = 'Alpaca HTTP 429 rate limit reached.';
        return;
      }
      if (res.status === 401 || res.status === 403) {
        this.status = 'error';
        this.errorDetail = `Alpaca authentication failed (HTTP ${res.status}). Check ALPACA_API_KEY and ALPACA_API_SECRET.`;
        return;
      }
      if (!res.ok) {
        this.status = 'error';
        this.errorDetail = `Alpaca HTTP ${res.status}`;
        return;
      }

      const data = (await res.json()) as Record<string, AlpacaSnapshot>;
      const nowIso = new Date().toISOString();
      for (const [sym, snap] of Object.entries(data)) {
        const share = this.shares.get(sym);
        if (!share || !snap) continue;
        const price = snap.latestTrade?.p || snap.dailyBar?.c || 0;
        if (!price) continue;
        const prevClose = snap.prevDailyBar?.c || price;
        share.price = Number(price.toFixed(2));
        share.prevClose = Number(prevClose.toFixed(2));
        share.open = Number((snap.dailyBar?.o || price).toFixed(2));
        share.dayHigh = Number((snap.dailyBar?.h || price).toFixed(2));
        share.dayLow = Number((snap.dailyBar?.l || price).toFixed(2));
        share.volume = snap.dailyBar?.v || share.volume;
        share.tradedValue = Math.round(share.price * share.volume);
        share.tradedValueUsdApprox = share.tradedValue;
        share.bid = snap.latestQuote?.bp ? Number(snap.latestQuote.bp.toFixed(2)) : null;
        share.ask = snap.latestQuote?.ap ? Number(snap.latestQuote.ap.toFixed(2)) : null;
        share.bidSize = snap.latestQuote?.bs ?? null;
        share.askSize = snap.latestQuote?.as ?? null;

        const delta = Number((share.price - share.prevClose).toFixed(2));
        const pct = share.prevClose ? Number(((delta / share.prevClose) * 100).toFixed(2)) : 0;
        share.changes.today = { delta, pct };
        share.changes['1d'] = { delta, pct };
        share.dataStatus = 'live';
        share.lastUpdated = snap.latestTrade?.t || nowIso;
      }
      this.status = 'live';
      this.errorDetail = null;
      this.lastUpdated = nowIso;
      this.lastSyncMs = Date.now();
      this.emitUS();
    } catch (err) {
      this.status = 'error';
      this.errorDetail = err instanceof Error ? err.message : String(err);
    }
  }

  private connectWebSocket() {
    if (this.ws) return;
    try {
      const ws = new WebSocket('wss://stream.data.alpaca.markets/v2/iex');
      this.ws = ws;
      ws.on('open', () => {
        ws.send(JSON.stringify({ action: 'auth', key: this.apiKey, secret: this.apiSecret }));
      });
      ws.on('message', (raw) => {
        try {
          const items = JSON.parse(raw.toString()) as Array<{
            T?: string;
            msg?: string;
            S?: string;
            p?: number;
            s?: number;
            t?: string;
          }>;
          let touched = false;
          for (const item of items) {
            if (item.T === 'success' && item.msg === 'authenticated') {
              const trades = Array.from(this.shares.keys()).slice(0, 30);
              ws.send(JSON.stringify({ action: 'subscribe', trades }));
            } else if (item.T === 't' && item.S && item.p) {
              const share = this.shares.get(item.S);
              if (!share) continue;
              share.price = Number(item.p.toFixed(2));
              share.dayHigh = Math.max(share.dayHigh || share.price, share.price);
              share.dayLow = share.dayLow ? Math.min(share.dayLow, share.price) : share.price;
              share.volume += item.s || 0;
              share.tradedValue = Math.round(share.price * share.volume);
              share.tradedValueUsdApprox = share.tradedValue;
              share.tradeCount = (share.tradeCount ?? 0) + 1;
              if (share.prevClose > 0) {
                const delta = Number((share.price - share.prevClose).toFixed(2));
                const pct = Number(((delta / share.prevClose) * 100).toFixed(2));
                share.changes.today = { delta, pct };
                share.changes['1d'] = { delta, pct };
              }
              const ts = item.t || new Date().toISOString();
              share.lastUpdated = ts;
              share.dataStatus = 'live';
              const list = this.recentTrades.get(item.S) ?? [];
              list.unshift({
                id: `${item.S}-${ts}-${Math.random().toString(36).slice(2, 6)}`,
                price: share.price,
                size: item.s || 1,
                timestamp: ts,
                venue: 'IEX',
                simulated: false,
              });
              if (list.length > 25) list.length = 25;
              this.recentTrades.set(item.S, list);
              this.lastUpdated = ts;
              touched = true;
            }
          }
          if (touched) this.emitUS();
        } catch {
          // ignore malformed messages
        }
      });
      ws.on('close', () => {
        this.ws = null;
      });
      ws.on('error', (err) => {
        this.errorDetail = err.message;
      });
    } catch {
      // ignore WS failure; REST snapshots stay active
    }
  }

  private emitUS() {
    const list = Array.from(this.shares.values()).filter((s) => s.price > 0);
    for (const listener of this.listeners) {
      listener('US', list);
    }
  }

  async getShares(scope: MarketScopeId): Promise<ShareRecord[]> {
    if (scope !== 'US' && scope !== 'GLOBAL') return [];
    if (!this.initialSyncPromise && (!this.pollTimer && (this.status === 'disconnected' || Date.now() - this.lastSyncMs > 15_000))) {
      this.initialSyncPromise = this.refreshSnapshots();
    }
    if (this.initialSyncPromise) {
      await Promise.race([
        this.initialSyncPromise,
        new Promise((r) => setTimeout(r, 5000)),
      ]);
      this.initialSyncPromise = null;
    }
    return Array.from(this.shares.values()).filter((s) => s.price > 0);
  }

  async getShareDetail(symbol: string): Promise<ShareDetailResponse | null> {
    const share = this.shares.get(symbol);
    if (!share) return null;

    let candles1m: CandlePoint[] = [];
    try {
      const startIso = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10);
      const res = await fetch(
        `https://data.alpaca.markets/v2/stocks/${encodeURIComponent(symbol)}/bars?timeframe=1Day&start=${startIso}&limit=30&feed=iex`,
        {
          headers: {
            'APCA-API-KEY-ID': this.apiKey,
            'APCA-API-SECRET-KEY': this.apiSecret,
          },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          bars?: Array<{ t: string; o: number; h: number; l: number; c: number; v: number }>;
        };
        if (Array.isArray(json.bars)) {
          candles1m = json.bars.map((b) => ({
            timestamp: b.t,
            label: b.t.slice(0, 10),
            open: b.o,
            high: b.h,
            low: b.l,
            close: b.c,
            volume: b.v,
          }));
          const closes = candles1m.map((c) => c.close);
          share.rsi14 = computeRsi14(closes);
          share.sma20 = computeSma(closes, 20);
        }
      }
    } catch {
      // ignore bars fetch failure
    }

    const fallbackCandles = share.price
      ? generateReferenceCandles(share)
      : { '1d': [], '1w': [], '1m': [], '1y': [] };
    if (candles1m.length > 0) fallbackCandles['1m'] = candles1m;

    return {
      share,
      health: this.getHealth(),
      candlesByPeriod: fallbackCandles,
      recentTrades: this.recentTrades.get(symbol) ?? [],
    };
  }
}
