import { EXCHANGE_ORDER, EXCHANGES } from '../../shared/markets.js';
import type {
  ColorPeriod,
  ExchangeId,
  FeedHealthSnapshot,
  MarketScopeId,
  ProviderCapabilities,
  RecentTrade,
  ShareDetailResponse,
  ShareRecord,
} from '../../shared/types.js';
import { computeRsi14, computeSma, generateDemoTrades, generateReferenceCandles } from '../data/candles.js';
import { SEED_SHARES, type SeedShareSpec } from '../data/universe.js';
import type { MarketDataProvider, SimulatedFault } from './types.js';

function roundPrice(p: number, currency?: string): number {
  if (currency === 'JPY') return Math.max(1, Math.round(p));
  return Number(p.toFixed(2));
}

function buildInitialShare(spec: SeedShareSpec): ShareRecord {
  const exConfig = EXCHANGES[spec.exchange];
  const currency = exConfig.currency;
  const fx = exConfig.fxToUsdApprox;
  const prevClose = roundPrice(spec.refPrice / (1 + spec.refTodayPct / 100), currency);
  const open = roundPrice(prevClose * (1 + (spec.refTodayPct * 0.32) / 100), currency);
  const price = roundPrice(spec.refPrice, currency);
  const spreadBps = spec.refMarketCap > 200e9 ? 0.0003 : 0.0008;
  const halfSpread = Math.max(currency === 'JPY' ? 1 : 0.01, roundPrice((price * spreadBps) / 2, currency));
  const dayHigh = roundPrice(Math.max(price, open, prevClose) * (1 + Math.min(0.018, spec.volatility30dPct / 1800)), currency);
  const dayLow = roundPrice(Math.min(price, open, prevClose) * (1 - Math.min(0.018, spec.volatility30dPct / 1800)), currency);
  const volume = Math.round(spec.refAvgVolume * (0.85 + Math.abs(spec.refTodayPct) * 0.14));

  const makeChange = (pct: number) => {
    const base = price / (1 + pct / 100);
    return {
      delta: Number((price - base).toFixed(2)),
      pct: Number(pct.toFixed(2)),
    };
  };

  const changes: Record<ColorPeriod, { delta: number; pct: number }> = {
    today: makeChange(spec.refTodayPct),
    '1d': makeChange(spec.refTodayPct),
    '1w': makeChange(spec.ref1wPct),
    '1m': makeChange(spec.ref1mPct),
    '1y': makeChange(spec.ref1yPct),
  };

  const candles = generateReferenceCandles({
    symbol: spec.symbol,
    price,
    open,
    prevClose,
    volume,
    changes,
    volatility30dPct: spec.volatility30dPct,
  });
  const closes1m = candles['1m'].map((c) => c.close);

  return {
    symbol: spec.symbol,
    ticker: spec.ticker,
    name: spec.name,
    exchange: spec.exchange,
    country: exConfig.country,
    primaryVenue: spec.primaryVenue,
    sector: spec.sector,
    industry: spec.industry,
    indices: spec.indices,
    currency,
    price,
    prevClose,
    open,
    dayHigh,
    dayLow,
    bid: roundPrice(price - halfSpread, currency),
    ask: roundPrice(price + halfSpread, currency),
    bidSize: 300,
    askSize: 200,
    volume,
    avgVolume30d: spec.refAvgVolume,
    tradedValue: Math.round(price * volume),
    marketCap: spec.refMarketCap,
    marketCapUsdApprox: Math.round(spec.refMarketCap * fx),
    tradedValueUsdApprox: Math.round(price * volume * fx),
    tradeCount: Math.round(volume / 180),
    buyerCount: null, // Public exchanges & standard APIs do not publish unique buyer/seller headcounts
    sellerCount: null,
    volatility30dPct: spec.volatility30dPct,
    rsi14: computeRsi14(closes1m),
    sma20: computeSma(closes1m, 20),
    changes,
    watchCount: spec.watchCount,
    fundamentals: {
      peRatio: spec.peRatio,
      eps: spec.eps,
      dividendYieldPct: spec.dividendYieldPct,
      week52High: roundPrice(price * (spec.ref1yPct > 0 ? 1.07 : 1.24)),
      week52Low: roundPrice(price / Math.max(1.06, 1 + Math.max(0.08, spec.ref1yPct / 100))),
      beta: spec.beta,
      netMarginPct: spec.netMarginPct,
      debtToEquity: spec.debtToEquity,
      revenueGrowthYoYPct: spec.revenueGrowthYoYPct,
      source: 'Demo Reference Snapshot (Sample Fundamentals)',
      asOfDate: '2026-12-15',
      isReferenceSample: true,
    },
    secFiling: null,
    analystRating: null, // Never fabricate analyst ratings in Demo Mode
    dataStatus: 'demo',
    providerName: 'Demo Reference Feed (Sample Data — Not Live)',
    lastUpdated: new Date().toISOString(),
    isSimulated: true,
    delayMinutes: 0,
    missingFields: ['analystRating (requires named rating provider)', 'buySellOrderFlow (requires exchange order-flow feed)'],
  };
}

export class DemoMarketProvider implements MarketDataProvider {
  readonly id = 'demo' as const;
  private shares = new Map<string, ShareRecord>();
  private recentTrades = new Map<string, RecentTrade[]>();
  private listeners = new Set<(exchange: ExchangeId, shares: ShareRecord[]) => void>();
  private timer: NodeJS.Timeout | null = null;
  private paused = false;
  private simulatedFault: SimulatedFault = 'none';
  private lastUpdated = new Date().toISOString();
  private lastStepMs = Date.now();

  constructor() {
    for (const spec of SEED_SHARES) {
      const share = buildInitialShare(spec);
      this.shares.set(share.symbol, share);
      this.recentTrades.set(share.symbol, generateDemoTrades(share, 12));
    }
  }

  getCapabilities(): ProviderCapabilities {
    return {
      providerId: 'demo',
      providerName: 'Demo Reference Feed (Sample Data — Not Live)',
      isDemo: true,
      supportsStreaming: true,
      supportedExchanges: ['US', 'NSE', 'LSE', 'TSE', 'XETRA', 'HKEX'],
      delayedExchanges: [],
      delayMinutesByExchange: {},
      providesBidAsk: true,
      providesRecentTrades: true,
      providesAnalystRatings: false,
      ratingsProviderName: null,
      providesBuySellOrderFlow: false,
      providesFundamentals: true,
      rateLimitNote: 'Local simulated tick stream across 6 countries (no external API quota consumed).',
      licensingNote:
        'Demo Mode displays sample reference data for UI exploration and research workflow testing. Configure FINNHUB_API_KEY or TWELVE_DATA_API_KEY on the server for licensed market data.',
      envVarsRequired: ['FINNHUB_API_KEY (for US NASDAQ/NYSE)', 'TWELVE_DATA_API_KEY (for Global Exchanges)'],
    };
  }

  getHealth(): FeedHealthSnapshot {
    const statusMap: Record<SimulatedFault, FeedHealthSnapshot['status']> = {
      none: 'demo',
      disconnected: 'disconnected',
      stale: 'stale',
      rate_limited: 'rate_limited',
      error: 'error',
    };

    const messageMap: Record<SimulatedFault, string> = {
      none: this.paused
        ? 'Demo Mode (Simulation Paused) — Sample reference data only, not live exchange quotes.'
        : 'Demo Mode (Simulated Ticks Active) — Sample reference data only, not live exchange quotes.',
      disconnected: 'Simulated disconnection active — live stream halted until reconnected.',
      stale: 'Simulated stale feed — last quote timestamp is older than threshold.',
      rate_limited: 'Simulated HTTP 429 rate-limit response — polling paused during backoff window.',
      error: 'Simulated provider error — unable to refresh quote snapshot.',
    };

    return {
      status: statusMap[this.simulatedFault],
      providerId: 'demo',
      providerName: 'Demo Reference Feed (Sample Data — Not Live)',
      isDemo: true,
      lastUpdated:
        this.simulatedFault === 'stale'
          ? new Date(Date.now() - 18 * 60_000).toISOString()
          : this.lastUpdated,
      message: messageMap[this.simulatedFault],
      errorDetail:
        this.simulatedFault === 'error'
          ? 'Test fault injected: Upstream provider returned 503 Service Unavailable.'
          : this.simulatedFault === 'rate_limited'
            ? 'Test fault injected: 60 calls/min quota exceeded (HTTP 429).'
            : null,
      rateLimitRemaining: this.simulatedFault === 'rate_limited' ? 0 : null,
      rateLimitResetAt:
        this.simulatedFault === 'rate_limited'
          ? new Date(Date.now() + 45_000).toISOString()
          : null,
      simulatedFault: this.simulatedFault,
      capabilities: this.getCapabilities(),
    };
  }

  setSimulatedFault(fault: SimulatedFault) {
    this.simulatedFault = fault;
    const mappedStatus = fault === 'none' ? 'demo' : fault;
    for (const share of this.shares.values()) {
      share.dataStatus = mappedStatus;
    }
    this.emitAllExchanges();
  }

  setSimulationPaused(paused: boolean) {
    this.paused = paused;
  }

  isSimulationPaused() {
    return this.paused;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      if (this.paused || this.simulatedFault !== 'none') return;
      this.stepSimulation();
    }, 2500);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  subscribe(listener: (exchange: ExchangeId, shares: ShareRecord[]) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitAllExchanges() {
    for (const ex of EXCHANGE_ORDER) {
      const list = Array.from(this.shares.values()).filter((s) => s.exchange === ex);
      for (const listener of this.listeners) {
        listener(ex, list);
      }
    }
  }

  private stepSimulation() {
    this.lastStepMs = Date.now();
    const nowIso = new Date().toISOString();
    this.lastUpdated = nowIso;
    const updatedExchanges = new Set<ExchangeId>();

    for (const share of this.shares.values()) {
      // Update ~40% of symbols per tick to feel organic without noisy flicker
      if (Math.random() > 0.42) continue;
      const maxMove = Math.max(0.0004, share.volatility30dPct / 24000);
      const shock = (Math.random() - 0.495) * 2 * maxMove;
      const nextPrice = roundPrice(Math.max(0.5, share.price * (1 + shock)), share.currency);
      const minStep = share.currency === 'JPY' ? 1 : 0.01;
      const halfSpread = Math.max(
        minStep,
        roundPrice(((share.ask ?? nextPrice) - (share.bid ?? nextPrice)) / 2 || nextPrice * 0.0002, share.currency)
      );
      const volInc = Math.max(100, Math.round(share.avgVolume30d * 0.00018 * (0.4 + Math.random() * 1.4)));

      share.price = nextPrice;
      share.dayHigh = Math.max(share.dayHigh, nextPrice);
      share.dayLow = Math.min(share.dayLow, nextPrice);
      share.bid = roundPrice(nextPrice - halfSpread, share.currency);
      share.ask = roundPrice(nextPrice + halfSpread, share.currency);
      share.bidSize = 100 * (1 + Math.floor(Math.random() * 7));
      share.askSize = 100 * (1 + Math.floor(Math.random() * 7));
      share.volume += volInc;
      share.tradedValue = Math.round(share.price * share.volume);
      share.tradedValueUsdApprox = Math.round(share.tradedValue * EXCHANGES[share.exchange].fxToUsdApprox);
      if (share.tradeCount !== null) share.tradeCount += Math.max(1, Math.round(volInc / 160));
      share.lastUpdated = nowIso;

      const todayDelta = Number((nextPrice - share.prevClose).toFixed(2));
      const todayPct = Number(((todayDelta / share.prevClose) * 100).toFixed(2));
      share.changes.today = { delta: todayDelta, pct: todayPct };
      share.changes['1d'] = { delta: todayDelta, pct: todayPct };

      const trades = this.recentTrades.get(share.symbol) ?? [];
      trades.unshift({
        id: `${share.symbol}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        price: nextPrice,
        size: Math.max(5, Math.round((15 + Math.random() * 180) / 5) * 5),
        timestamp: nowIso,
        venue: `${share.primaryVenue} (Simulated)`,
        simulated: true,
      });
      if (trades.length > 20) trades.length = 20;
      this.recentTrades.set(share.symbol, trades);

      updatedExchanges.add(share.exchange);
    }

    for (const ex of updatedExchanges) {
      const list = Array.from(this.shares.values()).filter((s) => s.exchange === ex);
      for (const listener of this.listeners) {
        listener(ex, list);
      }
    }
  }

  async getShares(scope: MarketScopeId): Promise<ShareRecord[]> {
    if (this.simulatedFault === 'error') {
      throw new Error('Demo simulated fault: Provider returned 503 Service Unavailable.');
    }
    if (this.simulatedFault === 'rate_limited') {
      throw new Error('Demo simulated fault: Provider rate limit exceeded (HTTP 429).');
    }
    // In serverless mode (where background timer is skipped), step once on demand when >= 2.5s elapsed
    if (!this.timer && !this.paused && Date.now() - this.lastStepMs >= 2500) {
      this.stepSimulation();
    }
    return Array.from(this.shares.values())
      .filter((s) => (scope === 'GLOBAL' ? true : s.exchange === scope))
      .map((s) => ({ ...s, changes: { ...s.changes } }));
  }

  async getShareDetail(symbol: string): Promise<ShareDetailResponse | null> {
    const share = this.shares.get(symbol);
    if (!share) return null;
    const candlesByPeriod = generateReferenceCandles(share);
    return {
      share: { ...share, changes: { ...share.changes } },
      health: this.getHealth(),
      candlesByPeriod,
      recentTrades: [...(this.recentTrades.get(symbol) ?? [])],
    };
  }
}
