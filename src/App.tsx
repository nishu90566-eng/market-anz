import {
  AlertTriangle,
  Bell,
  Calendar,
  Clock,
  Eye,
  Filter,
  GitFork,
  Grid2X2,
  HelpCircle,
  Radio,
  RefreshCw,
  Search,
  Server,
  SlidersHorizontal,
  Table2,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  EXCHANGE_ORDER,
  EXCHANGES,
  getExchangeSessionStatus,
  GLOBAL_OVERVIEW_EXCHANGE,
} from '@shared/markets';
import type {
  ColorPeriod,
  ExchangeId,
  ExperienceMode,
  FeedHealthSnapshot,
  GroupByOption,
  MarketOverviewResponse,
  MarketScopeId,
  PriceAlert,
  ShareDetailResponse,
  ShareNote,
  ShareRecord,
  SizeMetric,
  Watchlist,
} from '@shared/types';
import { HierarchyTree } from './components/HierarchyTree';
import { MarketActivityPanel } from './components/MarketActivityPanel';
import { MarketSummaryView } from './components/MarketSummaryView';
import { MarketTable } from './components/MarketTable';
import { MarketTree } from './components/MarketTree';
import { ProviderDialog } from './components/ProviderDialog';
import { ShareDetailPanel } from './components/ShareDetailPanel';
import { WorldMarketsStrip } from './components/WorldMarketsStrip';
import { DEFAULT_SCREENER_FILTERS, matchesScreener, type ScreenerFilters } from './utils/analytics';
import { formatCompactMoney, formatPrice, formatRelativeTime } from './utils/format';

export function App() {
  const [scope, setScope] = useState<MarketScopeId>('GLOBAL');
  const [marketData, setMarketData] = useState<MarketOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // View & customization state
  const [viewMode, setViewMode] = useState<'hierarchy' | 'tree' | 'table' | 'summary'>('tree');
  const [treeFocusOnly, setTreeFocusOnly] = useState(false);
  const [sizeMetric, setSizeMetric] = useState<SizeMetric>('marketCap');
  const [colorPeriod, setColorPeriod] = useState<ColorPeriod>('today');
  const [groupBy, setGroupBy] = useState<GroupByOption>('country');
  const [zoomedGroup, setZoomedGroup] = useState<string | null>(null);
  const [indexFilter, setIndexFilter] = useState<string>('ALL');
  const [watchlistFilter, setWatchlistFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [screenerOpen, setScreenerOpen] = useState(false);
  const [screener, setScreener] = useState<ScreenerFilters>(DEFAULT_SCREENER_FILTERS);
  const [experienceMode, setExperienceMode] = useState<ExperienceMode>('guided');
  const [colorBlindSafe, setColorBlindSafe] = useState(false);

  // Detail & Workspace state
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [shareDetail, setShareDetail] = useState<ShareDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [watchlists, setWatchlists] = useState<Watchlist[]>([]);
  const [notes, setNotes] = useState<ShareNote[]>([]);
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [dismissedAlertIds, setDismissedAlertIds] = useState<Set<string>>(new Set());

  // Provider Dialog & Live Clock
  const [providerDialogOpen, setProviderDialogOpen] = useState(false);
  const [simPaused, setSimPaused] = useState(false);
  const [nowTick, setNowTick] = useState(() => new Date());

  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastSseTickRef = useRef(0);

  // Live 1s exchange clock
  useEffect(() => {
    const id = setInterval(() => setNowTick(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const exchange = scope === 'GLOBAL' ? GLOBAL_OVERVIEW_EXCHANGE : EXCHANGES[scope];
  const liveSession = useMemo(() => getExchangeSessionStatus(exchange, nowTick), [exchange, nowTick]);

  // Fetch initial market overview
  const loadMarket = useCallback(async (targetScope: MarketScopeId) => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetch(`/api/market?exchange=${targetScope}`);
      const data = (await res.json()) as MarketOverviewResponse & { error?: string };
      if (!res.ok) {
        setFetchError(data.error || `HTTP ${res.status}`);
      }
      setMarketData(data);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Network error loading market');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    try {
      const res = await fetch('/api/workspace');
      if (!res.ok) return;
      const data = (await res.json()) as {
        watchlists: Watchlist[];
        notes: ShareNote[];
        alerts: PriceAlert[];
      };
      setWatchlists(data.watchlists);
      setNotes(data.notes);
      setAlerts(data.alerts);
    } catch {
      // ignore initial workspace fetch error
    }
  }, []);

  const handleSelectScope = useCallback((nextScope: MarketScopeId) => {
    setScope(nextScope);
    setGroupBy(nextScope === 'GLOBAL' ? 'country' : 'sector');
  }, []);

  useEffect(() => {
    setZoomedGroup(null);
    setIndexFilter('ALL');
    setSelectedSymbol(null);
    setShareDetail(null);
    void loadMarket(scope);
  }, [scope, loadMarket]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Subscribe to SSE live stream
  useEffect(() => {
    const es = new EventSource(`/api/stream?exchange=${scope}`);

    es.addEventListener('tick', (evt) => {
      try {
        lastSseTickRef.current = Date.now();
        const payload = JSON.parse(evt.data) as {
          health: FeedHealthSnapshot;
          shares: ShareRecord[];
          ts: number;
        };
        setMarketData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            health: payload.health,
            shares: payload.shares,
            lastSyncMs: payload.ts,
          };
        });
      } catch {
        // ignore malformed tick
      }
    });

    es.addEventListener('health', (evt) => {
      try {
        const health = JSON.parse(evt.data) as FeedHealthSnapshot;
        setMarketData((prev) => (prev ? { ...prev, health } : prev));
      } catch {
        // ignore
      }
    });

    es.addEventListener('heartbeat', (evt) => {
      try {
        const payload = JSON.parse(evt.data) as { health: FeedHealthSnapshot; ts: number };
        setMarketData((prev) =>
          prev ? { ...prev, health: payload.health, lastSyncMs: payload.ts } : prev
        );
      } catch {
        // ignore
      }
    });

    const pollId = setInterval(async () => {
      if (document.hidden || Date.now() - lastSseTickRef.current < 12_000) return;
      try {
        const res = await fetch(`/api/market?exchange=${scope}`);
        if (!res.ok) return;
        const data = (await res.json()) as MarketOverviewResponse;
        setMarketData(data);
        setFetchError(null);
      } catch {
        // retain last good snapshot on transient mobile network drop
      }
    }, 18_000);

    return () => {
      es.close();
      clearInterval(pollId);
    };
  }, [scope]);

  // Fetch share detail on selection
  const openShareDetail = useCallback(async (share: ShareRecord) => {
    setSelectedSymbol(share.symbol);
    setLoadingDetail(true);
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(share.symbol)}`);
      if (res.ok) {
        const detail = (await res.json()) as ShareDetailResponse;
        setShareDetail(detail);
      }
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  // Refresh selected share's live price in detail view when ticks arrive
  useEffect(() => {
    if (!selectedSymbol || !marketData) return;
    const latest = marketData.shares.find((s) => s.symbol === selectedSymbol);
    if (latest) {
      setShareDetail((prev) => (prev && prev.share.symbol === selectedSymbol ? { ...prev, share: latest } : prev));
    }
  }, [marketData, selectedSymbol]);

  // Keyboard shortcuts for Pro & keyboard-first users
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';
      if (isInput) return;

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape' && selectedSymbol && !providerDialogOpen) {
        setSelectedSymbol(null);
        setShareDetail(null);
      } else if (e.key.toLowerCase() === 't') {
        setViewMode((m) =>
          m === 'hierarchy' ? 'tree' : m === 'tree' ? 'table' : m === 'table' ? 'summary' : 'hierarchy'
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedSymbol, providerDialogOpen]);

  // Watchlist symbol set
  const watchlistSymbols = useMemo(() => {
    const set = new Set<string>();
    for (const wl of watchlists) {
      for (const s of wl.symbols) set.add(s);
    }
    return set;
  }, [watchlists]);

  // Filtered shares
  const filteredShares = useMemo(() => {
    const list = marketData?.shares ?? [];
    const q = searchQuery.trim().toLowerCase();
    const activeWatchlist =
      watchlistFilter !== 'ALL' ? watchlists.find((w) => w.id === watchlistFilter) : null;

    return list.filter((s) => {
      if (q && !s.ticker.toLowerCase().includes(q) && !s.name.toLowerCase().includes(q) && !s.sector.toLowerCase().includes(q)) {
        return false;
      }
      if (indexFilter !== 'ALL' && !s.indices.includes(indexFilter)) return false;
      if (activeWatchlist && !activeWatchlist.symbols.includes(s.symbol)) return false;
      return matchesScreener(s, screener);
    });
  }, [marketData?.shares, searchQuery, indexFilter, watchlistFilter, watchlists, screener]);

  // Triggered price alerts
  const triggeredAlerts = useMemo(() => {
    const sharesBySym = new Map((marketData?.shares ?? []).map((s) => [s.symbol, s]));
    return alerts.filter((a) => {
      if (dismissedAlertIds.has(a.id)) return false;
      const s = sharesBySym.get(a.symbol);
      if (!s) return false;
      if (a.condition === 'price_above') return s.price >= a.threshold;
      if (a.condition === 'price_below') return s.price <= a.threshold;
      if (a.condition === 'pct_above') return s.changes.today.pct >= a.threshold;
      return s.changes.today.pct <= a.threshold;
    });
  }, [alerts, marketData?.shares, dismissedAlertIds]);

  // Market summary stats
  const summaryStats = useMemo(() => {
    let totalCap = 0;
    let totalVal = 0;
    let advancers = 0;
    let decliners = 0;
    for (const s of filteredShares) {
      totalCap += scope === 'GLOBAL' ? s.marketCapUsdApprox : s.marketCap;
      totalVal += scope === 'GLOBAL' ? s.tradedValueUsdApprox : s.tradedValue;
      const pct = s.changes[colorPeriod].pct;
      if (pct > 0.04) advancers++;
      else if (pct < -0.04) decliners++;
    }
    return { totalCap, totalVal, advancers, decliners, flat: filteredShares.length - advancers - decliners };
  }, [filteredShares, colorPeriod, scope]);

  // Workspace mutation handlers
  const handleToggleWatchlist = async (watchlistId: string, symbol: string) => {
    const res = await fetch(`/api/watchlists/${encodeURIComponent(watchlistId)}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol }),
    });
    if (res.ok) await loadWorkspace();
  };

  const handleCreateWatchlist = async (name: string, symbol?: string) => {
    const res = await fetch('/api/watchlists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, symbol }),
    });
    if (res.ok) await loadWorkspace();
  };

  const handleDeleteWatchlist = async (watchlistId: string) => {
    const res = await fetch(`/api/watchlists/${encodeURIComponent(watchlistId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      if (watchlistFilter === watchlistId) setWatchlistFilter('ALL');
      await loadWorkspace();
    }
  };

  const handleSaveNote = async (symbol: string, text: string) => {
    const res = await fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol, text }),
    });
    if (res.ok) await loadWorkspace();
  };

  const handleDeleteNote = async (id: string) => {
    await fetch(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadWorkspace();
  };

  const handleCreateAlert = async (input: {
    symbol: string;
    exchange: ExchangeId;
    condition: PriceAlert['condition'];
    threshold: number;
  }) => {
    const res = await fetch('/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    if (res.ok) await loadWorkspace();
  };

  const handleDeleteAlert = async (id: string) => {
    await fetch(`/api/alerts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadWorkspace();
  };

  const handleControlFault = async (fault: FeedHealthSnapshot['simulatedFault']) => {
    const res = await fetch('/api/health/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fault }),
    });
    if (res.ok) {
      const data = (await res.json()) as { health: FeedHealthSnapshot; paused: boolean };
      setSimPaused(data.paused);
      await loadMarket(scope);
    }
  };

  const handleTogglePause = async () => {
    const res = await fetch('/api/health/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paused: !simPaused }),
    });
    if (res.ok) {
      const data = (await res.json()) as { health: FeedHealthSnapshot; paused: boolean };
      setSimPaused(data.paused);
      setMarketData((prev) => (prev ? { ...prev, health: data.health } : prev));
    }
  };

  const handleConnectProvider = async (
    providerId: 'demo' | 'finnhub' | 'twelvedata' | 'alpaca',
    apiKey?: string,
    apiSecret?: string,
    persistToEnv?: boolean
  ): Promise<{ ok: boolean; error?: string; persistedToEnv?: boolean; note?: string }> => {
    try {
      const res = await fetch('/api/provider/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId, apiKey, apiSecret, persistToEnv }),
      });
      const json = (await res.json()) as {
        health?: FeedHealthSnapshot;
        error?: string;
        persistedToEnv?: boolean;
        note?: string;
      };
      if (!res.ok) {
        return { ok: false, error: json.error || `HTTP ${res.status}` };
      }
      setTimeout(() => {
        void loadMarket(scope);
      }, 900);
      return { ok: true, persistedToEnv: json.persistedToEnv, note: json.note };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
    }
  };

  const health = marketData?.health;
  const selectedShareObj =
    marketData?.shares.find((s) => s.symbol === selectedSymbol) ?? shareDetail?.share ?? null;

  const feedBadge = (() => {
    if (!health || health.status === 'demo') {
      return {
        label: simPaused ? 'DEMO · PAUSED' : 'DEMO · SAMPLE DATA',
        cls: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
        dot: 'bg-amber-400',
      };
    }
    if (health.status === 'live') {
      return {
        label: 'LIVE FEED',
        cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
        dot: 'bg-emerald-400',
      };
    }
    if (health.status === 'delayed') {
      return {
        label: 'DELAYED FEED',
        cls: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
        dot: 'bg-sky-400',
      };
    }
    return {
      label: health.status.replace('_', ' ').toUpperCase(),
      cls: 'border-rose-500/40 bg-rose-500/15 text-rose-200',
      dot: 'bg-rose-400',
    };
  })();

  const availableIndices = useMemo(() => {
    if (scope === 'GLOBAL') {
      const set = new Set<string>();
      for (const id of EXCHANGE_ORDER) {
        for (const idx of EXCHANGES[id].indices) {
          if (!idx.startsWith('All ')) set.add(idx);
        }
      }
      return Array.from(set);
    }
    return exchange.indices.filter((idx) => !idx.startsWith('All '));
  }, [scope, exchange.indices]);

  const isUnsupportedExchange =
    scope !== 'GLOBAL' &&
    health !== undefined &&
    !health.capabilities.supportedExchanges.includes(scope);

  const hasActiveScreener =
    screener.minVolume > 0 ||
    screener.minRvol > 0 ||
    screener.maxVolatilityPct < 100 ||
    screener.marketCapTier !== 'all' ||
    screener.maxPeRatio !== null ||
    screener.minDividendPct !== null;

  return (
    <div className="min-h-dvh text-slate-100">
      <a
        href="#main-workspace"
        className="visually-hidden rounded bg-sky-600 px-3 py-2 text-xs font-semibold text-white focus:fixed focus:left-3 focus:top-3 focus:z-50"
      >
        Skip to market workspace
      </a>

      {/* Top Command Header */}
      <header className="sticky top-0 z-30 border-b border-cyan-500/20 bg-[#050a14]/88 backdrop-blur-xl shadow-[0_6px_30px_-15px_rgba(34,211,238,0.28)]">
        <div className="mx-auto flex max-w-[1640px] flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-300/40 bg-gradient-to-br from-cyan-400 via-teal-400 to-indigo-500 font-display text-slate-950 font-black text-sm shadow-[0_0_24px_-4px_rgba(34,211,238,0.75)]">
                MT
              </div>
              <div>
                <h1 className="font-display text-sm font-bold tracking-tight text-white">
                  MarketTree <span className="text-cyan-400">Quantum HUD</span>
                </h1>
                <p className="text-[11px] text-slate-400">
                  6-Country Orbital Desk · Independent Research · Not Financial Advice
                </p>
              </div>
            </div>

            {/* Active Market Clock & Session State */}
            <div className="flex items-center gap-2 rounded-lg border border-cyan-500/20 bg-[#081020]/90 px-2.5 py-1 text-xs">
              <span aria-hidden="true">{exchange.flag}</span>
              <span className="font-semibold text-cyan-100">{exchange.country}</span>
              <Clock className="ml-1 h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
              <span className="font-mono-num text-slate-200">{liveSession.localTimeFormatted}</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                  scope === 'GLOBAL'
                    ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-400/30'
                    : liveSession.state === 'open'
                      ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30'
                      : liveSession.state === 'pre_market' || liveSession.state === 'after_hours'
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'bg-slate-800/80 text-slate-300'
                }`}
              >
                {scope === 'GLOBAL' ? 'MULTI-SESSION' : liveSession.state.replace('_', ' ')}
              </span>
              <span className="hidden text-[11px] text-slate-400 xl:inline">
                {scope === 'GLOBAL' ? exchange.regularHoursLabel : liveSession.nextTransitionLabel}
              </span>
            </div>
          </div>

          {/* Right Utilities: Data Status, Experience Mode, Colorblind Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setProviderDialogOpen(true)}
              className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition hover:brightness-110 ${feedBadge.cls}`}
            >
              <span className={`h-2 w-2 rounded-full ${feedBadge.dot}`} aria-hidden="true" />
              <span>{feedBadge.label}</span>
              {health && (
                <span className="hidden font-normal opacity-80 sm:inline">
                  · {formatRelativeTime(health.lastUpdated)}
                </span>
              )}
              <Server className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
            </button>

            <div
              className="flex items-center rounded-lg border border-slate-800 bg-[#11161f] p-0.5 text-xs"
              role="group"
              aria-label="Trader experience level"
            >
              <button
                type="button"
                onClick={() => setExperienceMode('guided')}
                aria-pressed={experienceMode === 'guided'}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                  experienceMode === 'guided' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Guided</span>
              </button>
              <button
                type="button"
                onClick={() => setExperienceMode('pro')}
                aria-pressed={experienceMode === 'pro'}
                className={`rounded-md px-2 py-1 font-medium transition ${
                  experienceMode === 'pro' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Pro
              </button>
            </div>

            <button
              type="button"
              onClick={() => setColorBlindSafe((v) => !v)}
              aria-pressed={colorBlindSafe}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                colorBlindSafe
                  ? 'border-sky-500/50 bg-sky-500/15 text-sky-200'
                  : 'border-slate-800 bg-[#11161f] text-slate-300 hover:bg-slate-800'
              }`}
              title="Toggle Blue/Orange colorblind-safe palette"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{colorBlindSafe ? 'CB-Safe Palette' : 'Standard Colors'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Honest Data & Session Notices */}
      <div className="mx-auto max-w-[1640px] space-y-2 px-4 pt-3">
        {health?.isDemo && health.status === 'demo' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <span>
                <strong>Live Public Data + Demo Quotes:</strong> ECB FX rates &amp; US SEC EDGAR 10-K fundamentals are fetched live; share prices are simulated sample data until you connect an Alpaca, Finnhub, or Twelve Data key.{' '}
                {liveSession.state === 'closed' &&
                  `Note: ${exchange.shortName} regular market is currently closed (${exchange.regularHoursLabel}).`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setProviderDialogOpen(true)}
              className="rounded border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-100 hover:bg-amber-500/25"
            >
              Connect Live API / Test States
            </button>
          </div>
        )}

        {(fetchError || (health && ['disconnected', 'stale', 'rate_limited', 'error'].includes(health.status))) && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200"
          >
            <div className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
              <span>
                <strong>Data Feed Notice ({health?.status.toUpperCase() ?? 'ERROR'}):</strong>{' '}
                {fetchError || health?.errorDetail || health?.message}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadMarket(scope)}
                className="inline-flex items-center gap-1 rounded border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 font-semibold text-rose-100 hover:bg-rose-500/30"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Retry
              </button>
              <button
                type="button"
                onClick={() => setProviderDialogOpen(true)}
                className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 font-medium text-slate-200 hover:bg-slate-800"
              >
                Diagnostics
              </button>
            </div>
          </div>
        )}

        {/* Triggered Price Alerts Banner */}
        {triggeredAlerts.length > 0 && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/40 bg-sky-950/30 px-3 py-2 text-xs text-sky-100"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Bell className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <strong>Alert Triggered:</strong>
              {triggeredAlerts.map((a) => (
                <span key={a.id} className="rounded bg-sky-500/20 px-2 py-0.5 font-mono-num">
                  {a.symbol} ({a.condition.replace('_', ' ')} {a.condition.startsWith('pct') ? `${a.threshold}%` : formatPrice(a.threshold, EXCHANGES[a.exchange].currency)})
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                setDismissedAlertIds((prev) => {
                  const next = new Set(prev);
                  triggeredAlerts.forEach((a) => next.add(a.id));
                  return next;
                })
              }
              className="text-sky-300 underline hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* Main Workspace */}
      <main id="main-workspace" tabIndex={-1} className="mx-auto max-w-[1640px] px-4 py-3 space-y-3">
        {/* Global Country Cards & Live Tape */}
        <WorldMarketsStrip
          scope={scope}
          onSelectScope={handleSelectScope}
          nowTick={nowTick}
          shares={filteredShares}
          fxRates={marketData?.fxRates}
          colorPeriod={colorPeriod}
          colorBlindSafe={colorBlindSafe}
          onSelectShare={openShareDetail}
        />

        {/* Market Controls Toolbar */}
        <div className="terminal-panel flex flex-wrap items-center justify-between gap-2 rounded-xl p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Search */}
            <div className="relative w-full sm:w-auto">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <label htmlFor="share-search" className="visually-hidden">
                Search ticker, company, or sector
              </label>
              <input
                ref={searchInputRef}
                id="share-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ticker / company ( / )"
                className="w-full rounded-lg border border-slate-700 bg-[#0b0f14] py-1.5 pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 sm:w-60"
              />
            </div>

            {/* Index Filter */}
            <label className="flex items-center gap-1.5 text-xs text-slate-400">
              <span className="hidden sm:inline">Index:</span>
              <select
                aria-label="Filter by index"
                value={indexFilter}
                onChange={(e) => setIndexFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-[#0b0f14] px-2 py-1.5 text-xs text-slate-100"
              >
                <option value="ALL">{scope === 'GLOBAL' ? 'All 6 Markets' : `All ${scope}`}</option>
                {availableIndices.map((idx) => (
                  <option key={idx} value={idx}>
                    {idx}
                  </option>
                ))}
              </select>
            </label>

            {/* Watchlist Filter */}
            <label className="flex items-center gap-1.5 text-xs text-slate-400">
              <span className="hidden sm:inline">Watchlist:</span>
              <select
                aria-label="Filter by watchlist"
                value={watchlistFilter}
                onChange={(e) => setWatchlistFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-[#0b0f14] px-2 py-1.5 text-xs text-slate-100"
              >
                <option value="ALL">All Shares</option>
                {watchlists.map((wl) => (
                  <option key={wl.id} value={wl.id}>
                    ★ {wl.name} ({wl.symbols.length})
                  </option>
                ))}
              </select>
            </label>

            {/* Screener Toggle */}
            <button
              type="button"
              onClick={() => setScreenerOpen((v) => !v)}
              aria-expanded={screenerOpen}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                screenerOpen || hasActiveScreener
                  ? 'border-sky-500/50 bg-sky-500/15 text-sky-200'
                  : 'border-slate-700 bg-[#0b0f14] text-slate-300 hover:bg-slate-800'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Screener</span>
              {hasActiveScreener && <span className="h-1.5 w-1.5 rounded-full bg-sky-400" aria-hidden="true" />}
            </button>
          </div>

          {/* Right Tree Customization Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1 text-xs text-slate-400">
              <span>Group:</span>
              <select
                aria-label="Group market tree by"
                value={groupBy}
                onChange={(e) => {
                  setGroupBy(e.target.value as GroupByOption);
                  setZoomedGroup(null);
                }}
                className="rounded-lg border border-slate-700 bg-[#0b0f14] px-2 py-1.5 text-xs text-slate-100"
              >
                {scope === 'GLOBAL' && <option value="country">Country</option>}
                <option value="sector">Sector</option>
                <option value="industry">Industry</option>
                <option value="index">Index</option>
              </select>
            </label>

            <label className="flex items-center gap-1 text-xs text-slate-400">
              <span>Size:</span>
              <select
                aria-label="Tile size metric"
                value={sizeMetric}
                onChange={(e) => setSizeMetric(e.target.value as SizeMetric)}
                className="rounded-lg border border-slate-700 bg-[#0b0f14] px-2 py-1.5 text-xs text-slate-100"
              >
                <option value="marketCap">Market Cap</option>
                <option value="tradedValue">Traded Value</option>
                <option value="volume">Volume</option>
              </select>
            </label>

            {/* Color Period Buttons */}
            <div
              role="group"
              aria-label="Color performance period"
              className="flex items-center rounded-lg border border-slate-700 bg-[#0b0f14] p-0.5 text-xs"
            >
              {(['today', '1d', '1w', '1m', '1y'] as ColorPeriod[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setColorPeriod(p)}
                  aria-pressed={colorPeriod === p}
                  className={`rounded-md px-2 py-1 font-semibold uppercase transition ${
                    colorPeriod === p ? 'hud-pill-active' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            {/* Heatmap / Node Tree / Table / Summary Switch */}
            <div
              role="group"
              aria-label="Display mode"
              className="flex flex-wrap items-center gap-0.5 rounded-lg border border-cyan-500/20 bg-[#060b16] p-0.5 text-xs"
            >
              <button
                type="button"
                onClick={() => {
                  setViewMode('tree');
                  setTreeFocusOnly(false);
                }}
                aria-pressed={viewMode === 'tree'}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  viewMode === 'tree' ? 'hud-pill-active' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Grid2X2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Market Tree</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('hierarchy')}
                aria-pressed={viewMode === 'hierarchy'}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  viewMode === 'hierarchy' ? 'hud-pill-active' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <GitFork className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Node Tree</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('table');
                  setTreeFocusOnly(false);
                }}
                aria-pressed={viewMode === 'table'}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  viewMode === 'table' ? 'hud-pill-active' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Table</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('summary');
                  setTreeFocusOnly(false);
                }}
                aria-pressed={viewMode === 'summary'}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  viewMode === 'summary' ? 'hud-pill-active' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Day / Month / Year</span>
              </button>
            </div>
          </div>
        </div>

        {/* Transparent Screener Panel */}
        {screenerOpen && (
          <section
            aria-label="Transparent Stock Screener Filters"
            className="rounded-xl border border-slate-800 bg-[#11161f] p-3 text-xs space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Filter className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                <span className="font-semibold text-slate-100">Transparent Screener</span>
                {experienceMode === 'guided' && (
                  <span className="text-slate-400">
                    Filter by liquidity, price swing volatility, size tier, and valuation ratios.
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setScreener({
                      ...DEFAULT_SCREENER_FILTERS,
                      minRvol: 1.2,
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                >
                  Preset: High RVOL (≥1.2x)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setScreener({
                      ...DEFAULT_SCREENER_FILTERS,
                      marketCapTier: 'mega',
                      maxVolatilityPct: 30,
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                >
                  Preset: Steady Mega-Caps
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setScreener({
                      ...DEFAULT_SCREENER_FILTERS,
                      minDividendPct: 2.0,
                      maxPeRatio: 30,
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                >
                  Preset: Value & Dividend (≥2%)
                </button>
                <button
                  type="button"
                  onClick={() => setScreener(DEFAULT_SCREENER_FILTERS)}
                  className="rounded px-2 py-1 text-[11px] text-sky-400 hover:underline"
                >
                  Reset All
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
              <label className="space-y-1">
                <span className="block text-slate-400">Min Volume (Liquidity)</span>
                <select
                  value={screener.minVolume}
                  onChange={(e) => setScreener((s) => ({ ...s, minVolume: Number(e.target.value) }))}
                  className="w-full rounded border border-slate-700 bg-[#0b0f14] px-2 py-1.5 text-slate-100"
                >
                  <option value={0}>Any volume</option>
                  <option value={2_000_000}>≥ 2M shares</option>
                  <option value={10_000_000}>≥ 10M shares</option>
                  <option value={25_000_000}>≥ 25M shares</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-slate-400">Min RVOL (Unusual Vol)</span>
                <select
                  value={screener.minRvol}
                  onChange={(e) => setScreener((s) => ({ ...s, minRvol: Number(e.target.value) }))}
                  className="w-full rounded border border-slate-700 bg-[#0b0f14] px-2 py-1.5 text-slate-100"
                >
                  <option value={0}>Any RVOL</option>
                  <option value={1.1}>≥ 1.1x avg</option>
                  <option value={1.2}>≥ 1.2x avg</option>
                  <option value={1.5}>≥ 1.5x avg</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-slate-400">Max 30D Volatility</span>
                <select
                  value={screener.maxVolatilityPct}
                  onChange={(e) => setScreener((s) => ({ ...s, maxVolatilityPct: Number(e.target.value) }))}
                  className="w-full rounded border border-slate-700 bg-[#0b0f14] px-2 py-1.5 text-slate-100"
                >
                  <option value={100}>Any volatility</option>
                  <option value={20}>≤ 20% (Lower swing)</option>
                  <option value={30}>≤ 30% (Moderate)</option>
                  <option value={45}>≤ 45%</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-slate-400">Market Cap Tier</span>
                <select
                  value={screener.marketCapTier}
                  onChange={(e) =>
                    setScreener((s) => ({ ...s, marketCapTier: e.target.value as ScreenerFilters['marketCapTier'] }))
                  }
                  className="w-full rounded border border-slate-700 bg-[#0b0f14] px-2 py-1.5 text-slate-100"
                >
                  <option value="all">All Cap Tiers</option>
                  <option value="mega">Mega Cap</option>
                  <option value="large">Large Cap</option>
                  <option value="mid">Mid Cap</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-slate-400">Max P/E Ratio</span>
                <select
                  value={screener.maxPeRatio ?? ''}
                  onChange={(e) =>
                    setScreener((s) => ({ ...s, maxPeRatio: e.target.value ? Number(e.target.value) : null }))
                  }
                  className="w-full rounded border border-slate-700 bg-[#0b0f14] px-2 py-1.5 text-slate-100"
                >
                  <option value="">Any P/E</option>
                  <option value="20">≤ 20x</option>
                  <option value="30">≤ 30x</option>
                  <option value="45">≤ 45x</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-slate-400">Min Dividend Yield</span>
                <select
                  value={screener.minDividendPct ?? ''}
                  onChange={(e) =>
                    setScreener((s) => ({
                      ...s,
                      minDividendPct: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                  className="w-full rounded border border-slate-700 bg-[#0b0f14] px-2 py-1.5 text-slate-100"
                >
                  <option value="">Any yield</option>
                  <option value="1">≥ 1.0%</option>
                  <option value="2">≥ 2.0%</option>
                  <option value="3">≥ 3.0%</option>
                </select>
              </label>
            </div>
          </section>
        )}

        {/* Market Breadth Summary Strip (hidden in clean Tree-Only view) */}
        {!(treeFocusOnly && viewMode === 'hierarchy') && (
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="terminal-panel rounded-xl px-3 py-2">
              <span className="text-[10px] uppercase tracking-wider text-slate-400">Visible Shares</span>
              <p className="font-mono-num mt-0.5 text-sm font-bold text-white">
                {filteredShares.length} <span className="text-xs font-normal text-slate-400">/ {marketData?.shares.length ?? 0}</span>
              </p>
            </div>
            <div className="terminal-panel rounded-xl px-3 py-2">
              <span className="text-[10px] uppercase tracking-wider text-slate-400">
                Combined Market Cap {scope === 'GLOBAL' ? '(USD Eq)' : ''}
              </span>
              <p className="font-mono-num mt-0.5 text-sm font-bold text-white">
                {formatCompactMoney(summaryStats.totalCap, scope === 'GLOBAL' ? 'USD' : exchange.currency)}
              </p>
            </div>
            <div className="terminal-panel rounded-xl px-3 py-2">
              <span className="text-[10px] uppercase tracking-wider text-slate-400">
                Session Turnover {scope === 'GLOBAL' ? '(USD Eq)' : ''}
              </span>
              <p className="font-mono-num mt-0.5 text-sm font-bold text-white">
                {formatCompactMoney(summaryStats.totalVal, scope === 'GLOBAL' ? 'USD' : exchange.currency)}
              </p>
            </div>
            <div className="terminal-panel rounded-xl px-3 py-2">
              <span className="text-[10px] uppercase tracking-wider text-slate-400">
                Breadth ({colorPeriod.toUpperCase()})
              </span>
              <p className="font-mono-num mt-0.5 text-sm font-bold">
                <span className={colorBlindSafe ? 'text-sky-400' : 'text-emerald-400'}>
                  ▲ {summaryStats.advancers}
                </span>{' '}
                <span className="text-slate-500">·</span>{' '}
                <span className={colorBlindSafe ? 'text-orange-400' : 'text-rose-400'}>
                  ▼ {summaryStats.decliners}
                </span>
              </p>
            </div>
          </div>
        )}

        {/* Main Split Layout: Tree/Table + Right Rail (Detail or Activity) */}
        <div
          className={`grid gap-4 ${
            treeFocusOnly && viewMode === 'hierarchy'
              ? 'grid-cols-1'
              : selectedShareObj
                ? 'xl:grid-cols-[1fr_460px]'
                : 'xl:grid-cols-[1fr_380px]'
          }`}
        >
          <div className="min-w-0 space-y-4">
            {loading && !marketData ? (
              <div className="flex h-[520px] flex-col items-center justify-center gap-3 rounded-xl border border-slate-800 bg-[#11161f]">
                <div className="h-7 w-7 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
                <p className="text-xs text-slate-400">Loading {exchange.name} market universe...</p>
              </div>
            ) : isUnsupportedExchange ? (
              <div className="terminal-panel flex h-[420px] flex-col items-center justify-center gap-3 rounded-xl p-6 text-center">
                <AlertTriangle className="h-8 w-8 text-amber-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-white">
                  {exchange.country} ({exchange.id}) is not supported on {health?.providerName}
                </h2>
                <p className="max-w-md text-xs text-slate-400">
                  The active provider only supports: {health?.capabilities.supportedExchanges.join(', ')}. Switch to a
                  supported exchange or configure Twelve Data / Demo Mode in Provider Settings.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleSelectScope('US')}
                    className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
                  >
                    Switch to US (Supported)
                  </button>
                  <button
                    type="button"
                    onClick={() => setProviderDialogOpen(true)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                  >
                    Provider Settings
                  </button>
                </div>
              </div>
            ) : filteredShares.length === 0 ? (
              <div className="flex h-[420px] flex-col items-center justify-center gap-3 rounded-xl border border-slate-800 bg-[#11161f] p-6 text-center">
                <AlertTriangle className="h-8 w-8 text-amber-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-white">No shares match the active filters</h2>
                <p className="max-w-sm text-xs text-slate-400">
                  Adjust your search query, watchlist, index selection, or screener filters to display instruments.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setIndexFilter('ALL');
                    setWatchlistFilter('ALL');
                    setZoomedGroup(null);
                    setScreener(DEFAULT_SCREENER_FILTERS);
                  }}
                  className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
                >
                  Reset All Filters
                </button>
              </div>
            ) : viewMode === 'hierarchy' && health ? (
              <HierarchyTree
                scope={scope}
                shares={filteredShares}
                exchange={exchange}
                health={health}
                sizeMetric={sizeMetric}
                colorPeriod={colorPeriod}
                selectedSymbol={selectedSymbol}
                onSelectShare={(s) => {
                  setTreeFocusOnly(false);
                  void openShareDetail(s);
                }}
                colorBlindSafe={colorBlindSafe}
                focusOnly={treeFocusOnly}
                onToggleFocusOnly={() => setTreeFocusOnly((v) => !v)}
              />
            ) : viewMode === 'tree' ? (
              <MarketTree
                scope={scope}
                shares={filteredShares}
                exchange={exchange}
                sizeMetric={sizeMetric}
                colorPeriod={colorPeriod}
                groupBy={groupBy}
                zoomedGroup={zoomedGroup}
                onZoomGroup={setZoomedGroup}
                selectedSymbol={selectedSymbol}
                onSelectShare={openShareDetail}
                colorBlindSafe={colorBlindSafe}
                guidedMode={experienceMode === 'guided'}
                watchlistSymbols={watchlistSymbols}
              />
            ) : viewMode === 'summary' ? (
              <MarketSummaryView scope={scope} exchange={exchange} colorBlindSafe={colorBlindSafe} />
            ) : (
              <MarketTable
                scope={scope}
                shares={filteredShares}
                exchange={exchange}
                colorPeriod={colorPeriod}
                selectedSymbol={selectedSymbol}
                onSelectShare={openShareDetail}
                colorBlindSafe={colorBlindSafe}
                watchlistSymbols={watchlistSymbols}
              />
            )}

            {/* When a share detail is open on the right, keep Market Activity visible right beneath the Market Tree */}
            {!(treeFocusOnly && viewMode === 'hierarchy') && selectedShareObj && health && (
              <MarketActivityPanel
                scope={scope}
                shares={filteredShares}
                exchange={exchange}
                health={health}
                colorPeriod={colorPeriod}
                selectedSymbol={selectedSymbol}
                onSelectShare={openShareDetail}
                colorBlindSafe={colorBlindSafe}
                guidedMode={experienceMode === 'guided'}
              />
            )}
          </div>

          {/* Right Rail: Share Detail (when selected) or Market Activity */}
          {!(treeFocusOnly && viewMode === 'hierarchy') && (
            <div className="min-w-0">
              {selectedShareObj ? (
                <ShareDetailPanel
                  key={selectedShareObj.symbol}
                  share={selectedShareObj}
                  detail={shareDetail}
                  loadingDetail={loadingDetail}
                  colorBlindSafe={colorBlindSafe}
                  guidedMode={experienceMode === 'guided'}
                  watchlists={watchlists}
                  notes={notes}
                  alerts={alerts}
                  onClose={() => {
                    setSelectedSymbol(null);
                    setShareDetail(null);
                  }}
                  onToggleWatchlist={handleToggleWatchlist}
                  onCreateWatchlist={handleCreateWatchlist}
                  onDeleteWatchlist={handleDeleteWatchlist}
                  onSaveNote={handleSaveNote}
                  onDeleteNote={handleDeleteNote}
                  onCreateAlert={handleCreateAlert}
                  onDeleteAlert={handleDeleteAlert}
                />
              ) : health ? (
                <MarketActivityPanel
                  scope={scope}
                  shares={filteredShares}
                  exchange={exchange}
                  health={health}
                  colorPeriod={colorPeriod}
                  selectedSymbol={selectedSymbol}
                  onSelectShare={openShareDetail}
                  colorBlindSafe={colorBlindSafe}
                  guidedMode={experienceMode === 'guided'}
                />
              ) : null}
            </div>
          )}
        </div>
      </main>

      {/* Native <dialog> for Provider Setup & Fault Testing */}
      {health && (
        <ProviderDialog
          open={providerDialogOpen}
          health={health}
          paused={simPaused}
          onClose={() => setProviderDialogOpen(false)}
          onControlFault={handleControlFault}
          onTogglePause={handleTogglePause}
          onConnectProvider={handleConnectProvider}
        />
      )}
    </div>
  );
}

export default App;
