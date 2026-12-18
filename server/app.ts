import fs from 'node:fs/promises';
import path from 'node:path';
import express, { type Express } from 'express';
import {
  EXCHANGE_ORDER,
  EXCHANGES,
  getExchangeSessionStatus,
  GLOBAL_OVERVIEW_EXCHANGE,
} from '../shared/markets.js';
import type { ExchangeId, MarketOverviewResponse, MarketScopeId } from '../shared/types.js';
import { buildDemoPeriodSummary, type SummaryGranularity } from './data/summary.js';
import { createMarketDataProvider } from './providers/index.js';
import { AlpacaProvider } from './providers/alpacaProvider.js';
import { DemoMarketProvider } from './providers/demoProvider.js';
import { FinnhubProvider } from './providers/finnhubProvider.js';
import { TwelveDataProvider } from './providers/twelveDataProvider.js';
import type { MarketDataProvider, SimulatedFault } from './providers/types.js';
import { LiveFxService } from './services/liveFxService.js';
import { SecEdgarService } from './services/secEdgarService.js';
import { IS_SERVERLESS, WorkspaceStore } from './storage/workspaceStore.js';

/** Creates the MarketTree API Express application (shared by local HTTP server and Vercel serverless handler). */
export async function createApiApp(options?: { port?: number }): Promise<{
  app: Express;
  getProviderId: () => string;
}> {
  const port = options?.port ?? Number(process.env.PORT || 3000);
  const app = express();
  app.use(express.json());

  let provider: MarketDataProvider = createMarketDataProvider();
  const store = new WorkspaceStore();
  const fxService = new LiveFxService();
  const secService = new SecEdgarService();
  await store.init();
  void fxService.getRates();
  if (!IS_SERVERLESS) {
    provider.start?.();
  }

  const parseScope = (raw: unknown): MarketScopeId => {
    const val = String(raw || 'US').toUpperCase();
    if (val === 'GLOBAL') return 'GLOBAL';
    if (val === 'NSE' || val === 'LSE' || val === 'TSE' || val === 'XETRA' || val === 'HKEX') {
      return val;
    }
    return 'US';
  };

  const enrichShares = async (scope: MarketScopeId) => {
    const shares = await provider.getShares(scope);
    const workspace = await store.getAll();
    return shares.map((s) => {
      const savedByUser = workspace.watchlists.filter((w) => w.symbols.includes(s.symbol)).length;
      const usdMult = fxService.toUsdMultiplier(s.currency);
      return {
        ...s,
        marketCapUsdApprox: Math.round(s.marketCap * usdMult),
        tradedValueUsdApprox: Math.round(s.tradedValue * usdMult),
        watchCount: s.watchCount + savedByUser,
      };
    });
  };

  const sseClients = new Set<{
    scope: MarketScopeId;
    sendEvent: (event: string, data: unknown) => void;
  }>();

  const bindProviderEvents = (p: MarketDataProvider) => {
    p.subscribe((ex, shares) => {
      for (const client of sseClients) {
        if (client.scope === ex) {
          client.sendEvent('tick', {
            exchange: ex,
            health: p.getHealth(),
            session: getExchangeSessionStatus(EXCHANGES[ex]),
            shares,
            ts: Date.now(),
          });
        } else if (client.scope === 'GLOBAL') {
          void p
            .getShares('GLOBAL')
            .then((all) => {
              client.sendEvent('tick', {
                exchange: 'GLOBAL',
                health: p.getHealth(),
                session: getExchangeSessionStatus(GLOBAL_OVERVIEW_EXCHANGE),
                shares: all,
                ts: Date.now(),
              });
            })
            .catch(() => {});
        }
      }
    });
  };
  bindProviderEvents(provider);

  app.get('/api/market', async (req, res) => {
    const scope = parseScope(req.query.exchange);
    const exchange = scope === 'GLOBAL' ? GLOBAL_OVERVIEW_EXCHANGE : EXCHANGES[scope];
    const session = getExchangeSessionStatus(exchange);
    const allExchanges = EXCHANGE_ORDER.map((id) => EXCHANGES[id]);
    const fxRates = await fxService.getRates();

    try {
      const enriched = await enrichShares(scope);
      const payload: MarketOverviewResponse = {
        scope,
        exchange,
        allExchanges,
        fxRates,
        session,
        health: provider.getHealth(),
        shares: enriched,
        lastSyncMs: Date.now(),
      };
      res.json(payload);
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Unable to fetch market data',
        scope,
        exchange,
        allExchanges,
        fxRates,
        session,
        health: provider.getHealth(),
        shares: [],
        lastSyncMs: Date.now(),
      });
    }
  });

  app.get('/api/share/:symbol', async (req, res) => {
    const symbol = decodeURIComponent(req.params.symbol);
    try {
      const detail = await provider.getShareDetail(symbol);
      if (!detail) {
        res.status(404).json({ error: `Unknown symbol "${symbol}"` });
        return;
      }
      if (detail.share.exchange === 'US') {
        const secFiling = await secService.getFilingFacts(detail.share.symbol);
        if (secFiling) {
          detail.share.secFiling = secFiling;
          detail.share.fundamentals = secService.mergeIntoFundamentals(
            secFiling,
            detail.share.price,
            detail.share.fundamentals
          );
        }
      }
      res.json(detail);
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Failed to load share detail',
        health: provider.getHealth(),
      });
    }
  });

  app.get('/api/summary', async (req, res) => {
    const scope = parseScope(req.query.exchange);
    const rawGran = String(req.query.granularity || 'day').toLowerCase();
    const granularity: SummaryGranularity =
      rawGran === 'month' || rawGran === 'year' ? rawGran : 'day';

    try {
      const shares = await provider.getShares(scope);
      if (provider.id === 'demo') {
        res.json(buildDemoPeriodSummary(scope, shares, granularity));
        return;
      }

      const todayVol = shares.reduce((acc, s) => acc + s.volume, 0);
      const todayVal = shares.reduce(
        (acc, s) => acc + (scope === 'GLOBAL' ? s.tradedValueUsdApprox : s.tradedValue),
        0
      );
      const adv = shares.filter((s) => s.changes.today.pct >= 0).length;
      const sorted = [...shares].sort((a, b) =>
        scope === 'GLOBAL' ? b.tradedValueUsdApprox - a.tradedValueUsdApprox : b.tradedValue - a.tradedValue
      );
      res.json({
        exchange: scope,
        granularity,
        source: provider.getHealth().providerName,
        isSimulated: false,
        note:
          granularity === 'day'
            ? 'Showing live current-session aggregate across loaded symbols. Multi-day/month/year full-market historical rollups require an enterprise historical market-data plan.'
            : 'Historical month-by-month and year-by-year full-exchange turnover rollups are unavailable on standard quote tiers without bulk historical entitlements.',
        rows:
          granularity === 'day' && shares.length > 0
            ? [
                {
                  periodKey: new Date().toISOString().slice(0, 10),
                  label: 'Current Session (Live)',
                  totalVolume: todayVol,
                  totalTradedValue: todayVal,
                  advancingCount: adv,
                  decliningCount: Math.max(0, shares.length - adv),
                  topActiveSymbol: sorted[0]?.ticker ?? '—',
                  topActiveTurnover:
                    (scope === 'GLOBAL' ? sorted[0]?.tradedValueUsdApprox : sorted[0]?.tradedValue) ?? 0,
                  isSimulated: false,
                },
              ]
            : [],
      });
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Unable to build summary',
      });
    }
  });

  app.get('/api/stream', async (req, res) => {
    const scope = parseScope(req.query.exchange);
    const activeExConfig = scope === 'GLOBAL' ? GLOBAL_OVERVIEW_EXCHANGE : EXCHANGES[scope];

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    if (IS_SERVERLESS) {
      // Short-lived SSE snapshot + retry hint so serverless functions exit cleanly without timing out
      res.write('retry: 12000\n\n');
      sendEvent('health', provider.getHealth());
      try {
        await fxService.getRates();
        const enriched = await enrichShares(scope);
        sendEvent('tick', {
          exchange: scope,
          health: provider.getHealth(),
          session: getExchangeSessionStatus(activeExConfig),
          shares: enriched,
          ts: Date.now(),
        });
      } catch {
        // health event already sent
      }
      res.end();
      return;
    }

    const clientEntry = { scope, sendEvent };
    sseClients.add(clientEntry);
    sendEvent('health', provider.getHealth());

    const heartbeat = setInterval(() => {
      sendEvent('heartbeat', {
        ts: Date.now(),
        health: provider.getHealth(),
        session: getExchangeSessionStatus(activeExConfig),
      });
    }, 15_000);
    heartbeat.unref?.();

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(clientEntry);
    });
  });

  app.post('/api/provider/connect', async (req, res) => {
    const { providerId, apiKey, apiSecret, persistToEnv } = req.body as {
      providerId?: 'demo' | 'finnhub' | 'twelvedata' | 'alpaca';
      apiKey?: string;
      apiSecret?: string;
      persistToEnv?: boolean;
    };
    const trimmedKey = apiKey?.trim() || '';
    const trimmedSecret = apiSecret?.trim() || '';

    if (
      providerId !== 'demo' &&
      providerId !== 'finnhub' &&
      providerId !== 'twelvedata' &&
      providerId !== 'alpaca'
    ) {
      res.status(400).json({ error: 'providerId must be "demo", "finnhub", "twelvedata", or "alpaca".' });
      return;
    }
    if (providerId === 'finnhub' && !trimmedKey) {
      res.status(400).json({ error: 'FINNHUB_API_KEY is required for Finnhub.' });
      return;
    }
    if (providerId === 'twelvedata' && !trimmedKey) {
      res.status(400).json({ error: 'TWELVE_DATA_API_KEY is required for Twelve Data.' });
      return;
    }
    if (providerId === 'alpaca' && (!trimmedKey || !trimmedSecret)) {
      res.status(400).json({ error: 'Both ALPACA_API_KEY and ALPACA_API_SECRET are required for Alpaca.' });
      return;
    }

    let persistedToEnv = false;
    let note: string | undefined;
    if (persistToEnv) {
      if (IS_SERVERLESS) {
        note =
          'Connected on the active serverless instance. Vercel filesystems are read-only — add these keys under Vercel Project Settings → Environment Variables to persist across deployments.';
      } else {
        try {
          const envPath = path.resolve(process.cwd(), '.env');
          const lines = [`MARKET_DATA_PROVIDER=${providerId}`];
          if (providerId === 'finnhub') lines.push(`FINNHUB_API_KEY=${trimmedKey}`);
          if (providerId === 'twelvedata') lines.push(`TWELVE_DATA_API_KEY=${trimmedKey}`);
          if (providerId === 'alpaca') {
            lines.push(`ALPACA_API_KEY=${trimmedKey}`);
            lines.push(`ALPACA_API_SECRET=${trimmedSecret}`);
          }
          lines.push(`PORT=${port}`);
          await fs.writeFile(envPath, lines.join('\n') + '\n', { mode: 0o600 });
          persistedToEnv = true;
        } catch {
          note = 'Connected in memory; could not write local .env file.';
        }
      }
    }

    provider.stop?.();
    if (providerId === 'alpaca') {
      provider = new AlpacaProvider(trimmedKey, trimmedSecret);
    } else if (providerId === 'finnhub') {
      provider = new FinnhubProvider(trimmedKey);
    } else if (providerId === 'twelvedata') {
      provider = new TwelveDataProvider(trimmedKey);
    } else {
      provider = new DemoMarketProvider();
    }
    bindProviderEvents(provider);
    if (!IS_SERVERLESS) {
      provider.start?.();
    }

    for (const client of sseClients) {
      client.sendEvent('health', provider.getHealth());
    }

    res.json({ health: provider.getHealth(), persistedToEnv, note });
  });

  app.get('/api/health', (_req, res) => {
    res.json(provider.getHealth());
  });

  app.post('/api/health/control', (req, res) => {
    const { fault, paused } = req.body as {
      fault?: SimulatedFault;
      paused?: boolean;
    };
    if (fault && provider.setSimulatedFault) {
      provider.setSimulatedFault(fault);
    }
    if (typeof paused === 'boolean' && provider.setSimulationPaused) {
      provider.setSimulationPaused(paused);
    }
    res.json({
      health: provider.getHealth(),
      paused: provider.isSimulationPaused?.() ?? false,
    });
  });

  app.get('/api/workspace', async (_req, res) => {
    res.json(await store.getAll());
  });

  app.post('/api/watchlists', async (req, res) => {
    const { name, symbol } = req.body as { name?: string; symbol?: string };
    if (!name || !name.trim()) {
      res.status(400).json({ error: 'Watchlist name is required' });
      return;
    }
    res.status(201).json(await store.createWatchlist(name, symbol));
  });

  app.post('/api/watchlists/:id/toggle', async (req, res) => {
    const { symbol } = req.body as { symbol?: string };
    if (!symbol) {
      res.status(400).json({ error: 'Symbol is required' });
      return;
    }
    const updated = await store.toggleSymbolInWatchlist(req.params.id, symbol);
    if (!updated) {
      res.status(404).json({ error: 'Watchlist not found' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/watchlists/:id', async (req, res) => {
    const ok = await store.deleteWatchlist(req.params.id);
    res.json({ deleted: ok });
  });

  app.post('/api/notes', async (req, res) => {
    const { symbol, text } = req.body as { symbol?: string; text?: string };
    if (!symbol || !text?.trim()) {
      res.status(400).json({ error: 'Symbol and note text are required' });
      return;
    }
    res.status(201).json(await store.saveNote(symbol, text));
  });

  app.delete('/api/notes/:id', async (req, res) => {
    res.json({ deleted: await store.deleteNote(req.params.id) });
  });

  app.post('/api/alerts', async (req, res) => {
    const { symbol, exchange, condition, threshold } = req.body as {
      symbol?: string;
      exchange?: ExchangeId;
      condition?: 'price_above' | 'price_below' | 'pct_above' | 'pct_below';
      threshold?: number;
    };
    if (!symbol || !exchange || !condition || typeof threshold !== 'number' || Number.isNaN(threshold)) {
      res.status(400).json({ error: 'Valid symbol, exchange, condition, and numeric threshold required' });
      return;
    }
    res.status(201).json(await store.createAlert({ symbol, exchange, condition, threshold }));
  });

  app.delete('/api/alerts/:id', async (req, res) => {
    res.json({ deleted: await store.deleteAlert(req.params.id) });
  });

  return {
    app,
    getProviderId: () => provider.id,
  };
}
