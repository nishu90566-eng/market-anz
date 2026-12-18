import {
  Activity,
  ArrowDownUp,
  BarChart3,
  Eye,
  Flame,
  Info,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  ColorPeriod,
  ExchangeConfig,
  FeedHealthSnapshot,
  MarketScopeId,
  ShareRecord,
} from '@shared/types';
import {
  formatCompactMoney,
  formatCompactNumber,
  formatPrice,
  formatRelativeTime,
  formatSignedPct,
  getChangeTextClass,
} from '../utils/format';

export type ActivityTab =
  | 'active'
  | 'volume_value'
  | 'movers'
  | 'extremes'
  | 'watched'
  | 'rated'
  | 'order_flow';

interface MarketActivityPanelProps {
  scope: MarketScopeId;
  shares: ShareRecord[];
  exchange: ExchangeConfig;
  health: FeedHealthSnapshot;
  colorPeriod: ColorPeriod;
  selectedSymbol: string | null;
  onSelectShare: (share: ShareRecord) => void;
  colorBlindSafe: boolean;
  guidedMode: boolean;
}

const TABS: Array<{ id: ActivityTab; label: string }> = [
  { id: 'active', label: 'Most Active' },
  { id: 'volume_value', label: 'Vol / Value' },
  { id: 'movers', label: 'Gainers & Losers' },
  { id: 'extremes', label: 'Near High / Low' },
  { id: 'watched', label: 'Most Watched' },
  { id: 'rated', label: 'Ratings' },
  { id: 'order_flow', label: 'Buy / Sell Flow' },
];

export function MarketActivityPanel({
  scope,
  shares,
  exchange,
  health,
  colorPeriod,
  selectedSymbol,
  onSelectShare,
  colorBlindSafe,
  guidedMode,
}: MarketActivityPanelProps) {
  const [tab, setTab] = useState<ActivityTab>('active');
  const [sortAsc, setSortAsc] = useState(false);
  const [volMode, setVolMode] = useState<'tradedValue' | 'volume'>('tradedValue');
  const [moverMode, setMoverMode] = useState<'gainers' | 'losers'>('gainers');
  const [extremeMode, setExtremeMode] = useState<'high' | 'low'>('high');

  const meta = useMemo(() => {
    const sourceLabel = health.isDemo
      ? 'Demo Reference Feed (Simulated — Not Live)'
      : health.providerName;
    const updatedStr = formatRelativeTime(health.lastUpdated);

    switch (tab) {
      case 'active':
        return {
          title: 'Most Actively Traded Shares',
          definition:
            'Ranked by estimated intraday trade count when available, or relative turnover (Volume ÷ 30D Avg Volume).',
          period: 'Intraday session',
          source: sourceLabel,
          updated: updatedStr,
          note: shares.some((s) => s.tradeCount !== null)
            ? health.isDemo
              ? 'Estimate: trade counts are simulated proportionally in Demo Mode.'
              : 'Live trade tick counts from connected feed.'
            : 'Estimate: ranked by relative volume vs. 30-day average because tick count is unavailable.',
          available: true,
        };
      case 'volume_value':
        return {
          title: volMode === 'tradedValue' ? 'Highest Traded Value' : 'Highest Share Volume',
          definition:
            volMode === 'tradedValue'
              ? `Total notional turnover (${exchange.currency} = Last Price × Session Volume).`
              : 'Cumulative number of shares traded in the current session.',
          period: 'Current session',
          source: sourceLabel,
          updated: updatedStr,
          note: health.isDemo ? 'Simulated sample turnover for demonstration.' : 'Derived from exchange session volume.',
          available: true,
        };
      case 'movers':
        return {
          title: moverMode === 'gainers' ? 'Biggest Gainers' : 'Biggest Losers',
          definition: `Ranked by percentage price change over the selected ${colorPeriod.toUpperCase()} window.`,
          period: colorPeriod.toUpperCase(),
          source: sourceLabel,
          updated: updatedStr,
          note: health.isDemo ? 'Sample reference performance.' : 'Calculated against prior close / period baseline.',
          available: true,
        };
      case 'extremes':
        return {
          title: extremeMode === 'high' ? 'Shares Near Daily High' : 'Shares Near Daily Low',
          definition:
            extremeMode === 'high'
              ? 'Ranked by proximity of last price to intraday session high ((High - Price) / (High - Low)).'
              : 'Ranked by proximity of last price to intraday session low ((Price - Low) / (High - Low)).',
          period: 'Intraday High–Low range',
          source: sourceLabel,
          updated: updatedStr,
          note: 'Descriptive range position only; proximity to an intraday extreme does not imply breakout or reversal.',
          available: true,
        };
      case 'watched':
        return {
          title: 'Most Watched in App',
          definition: 'Shares sorted by local workspace watchlist saves plus baseline community watch counts.',
          period: 'Cumulative in-app saves',
          source: 'MarketTree Workspace Store + Reference Baseline',
          updated: updatedStr,
          note: 'Reflects research attention inside this app, not market order demand.',
          available: true,
        };
      case 'rated': {
        const hasNamedRatings =
          health.capabilities.providesAnalystRatings &&
          shares.some((s) => s.analystRating !== null);
        return {
          title: 'Highest-Rated Shares (Analyst Consensus)',
          definition:
            'Ranked by weighted analyst consensus score (1.0 Sell to 5.0 Strong Buy) from a named provider.',
          period: 'Latest reported analyst period',
          source: health.capabilities.ratingsProviderName ?? 'No rating provider connected',
          updated: updatedStr,
          note: hasNamedRatings
            ? `Sourced from ${health.capabilities.ratingsProviderName}. Consensus reflects analyst coverage, not guaranteed outcomes.`
            : 'Unavailable: no named, licensed analyst-rating provider is active in Demo Mode or current feed. We never fabricate ratings.',
          available: hasNamedRatings,
        };
      }
      case 'order_flow':
        return {
          title: 'Most Bought & Most Sold',
          definition:
            'Net aggressor buy vs. sell volume imbalance measured from tick-level bid/ask trade classification or broker flow.',
          period: 'N/A',
          source: 'Unavailable — No licensed order-flow feed connected',
          updated: updatedStr,
          note: 'Unavailable: standard quote feeds do not expose buyer- vs. seller-initiated order flow. This app will never guess buy/sell pressure from price direction or total volume.',
          available: false,
        };
    }
  }, [tab, volMode, moverMode, extremeMode, colorPeriod, health, exchange.currency, shares]);

  const rankedRows = useMemo(() => {
    if (!meta.available) return [];
    const list = [...shares];
    const dir = sortAsc ? 1 : -1;

    list.sort((a, b) => {
      switch (tab) {
        case 'active': {
          const scoreA = a.tradeCount ?? (a.avgVolume30d ? a.volume / a.avgVolume30d : 0);
          const scoreB = b.tradeCount ?? (b.avgVolume30d ? b.volume / b.avgVolume30d : 0);
          return dir * (scoreA - scoreB);
        }
        case 'volume_value':
          return (
            dir *
            (volMode === 'tradedValue'
              ? scope === 'GLOBAL'
                ? a.tradedValueUsdApprox - b.tradedValueUsdApprox
                : a.tradedValue - b.tradedValue
              : a.volume - b.volume)
          );
        case 'movers': {
          const pa = a.changes[colorPeriod].pct;
          const pb = b.changes[colorPeriod].pct;
          return moverMode === 'gainers' ? dir * (pa - pb) : -dir * (pa - pb);
        }
        case 'extremes': {
          const pos = (s: ShareRecord) => {
            const span = s.dayHigh - s.dayLow;
            if (span <= 0) return 0.5;
            return (s.price - s.dayLow) / span;
          };
          return extremeMode === 'high' ? dir * (pos(a) - pos(b)) : -dir * (pos(a) - pos(b));
        }
        case 'watched':
          return dir * (a.watchCount - b.watchCount);
        case 'rated':
          return dir * ((a.analystRating?.consensusScore ?? 0) - (b.analystRating?.consensusScore ?? 0));
        default:
          return 0;
      }
    });

    return list.slice(0, 12);
  }, [shares, tab, sortAsc, volMode, moverMode, extremeMode, colorPeriod, meta.available]);

  return (
    <aside
      aria-label="Market Activity Rankings"
      className="terminal-panel flex flex-col rounded-xl"
    >
      <div className="flex items-center justify-between border-b border-cyan-500/15 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-cyan-400" aria-hidden="true" />
          <h2 className="font-display text-sm font-semibold text-slate-100">Market Activity</h2>
        </div>
        {meta.available && (
          <button
            type="button"
            onClick={() => setSortAsc((v) => !v)}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
            aria-label={`Reverse ranking sort order (currently ${sortAsc ? 'ascending' : 'descending'})`}
          >
            <ArrowDownUp className="h-3 w-3" aria-hidden="true" />
            <span>{sortAsc ? 'Asc' : 'Desc'}</span>
          </button>
        )}
      </div>

      {/* Activity Tabs */}
      <div
        role="tablist"
        aria-label="Market activity categories"
        className="flex gap-1 overflow-x-auto border-b border-slate-800 px-2 py-1.5"
      >
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(t.id);
                setSortAsc(false);
              }}
              className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                active
                  ? 'hud-pill-active'
                  : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Sub-mode toggles */}
      {(tab === 'volume_value' || tab === 'movers' || tab === 'extremes') && (
        <div className="flex items-center gap-1.5 border-b border-slate-800/80 bg-[#0e131b] px-3 py-1.5 text-xs">
          {tab === 'volume_value' && (
            <>
              <button
                type="button"
                onClick={() => setVolMode('tradedValue')}
                aria-pressed={volMode === 'tradedValue'}
                className={`rounded px-2 py-0.5 font-medium ${
                  volMode === 'tradedValue' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Traded Value
              </button>
              <button
                type="button"
                onClick={() => setVolMode('volume')}
                aria-pressed={volMode === 'volume'}
                className={`rounded px-2 py-0.5 font-medium ${
                  volMode === 'volume' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Share Volume
              </button>
            </>
          )}
          {tab === 'movers' && (
            <>
              <button
                type="button"
                onClick={() => setMoverMode('gainers')}
                aria-pressed={moverMode === 'gainers'}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium ${
                  moverMode === 'gainers' ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <TrendingUp className="h-3 w-3" aria-hidden="true" />
                Gainers
              </button>
              <button
                type="button"
                onClick={() => setMoverMode('losers')}
                aria-pressed={moverMode === 'losers'}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium ${
                  moverMode === 'losers' ? 'bg-rose-500/20 text-rose-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <TrendingDown className="h-3 w-3" aria-hidden="true" />
                Losers
              </button>
            </>
          )}
          {tab === 'extremes' && (
            <>
              <button
                type="button"
                onClick={() => setExtremeMode('high')}
                aria-pressed={extremeMode === 'high'}
                className={`rounded px-2 py-0.5 font-medium ${
                  extremeMode === 'high' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Near Day High
              </button>
              <button
                type="button"
                onClick={() => setExtremeMode('low')}
                aria-pressed={extremeMode === 'low'}
                className={`rounded px-2 py-0.5 font-medium ${
                  extremeMode === 'low' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Near Day Low
              </button>
            </>
          )}
        </div>
      )}

      {/* Transparency Metadata Strip (Required for every ranking) */}
      <div className="border-b border-slate-800/80 bg-[#0d1219] px-3 py-2 text-[11px] text-slate-400">
        <div className="flex items-start gap-1.5">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-medium text-slate-200">{meta.title}</p>
            <p>{meta.definition}</p>
            <p className="text-slate-400">
              <strong className="text-slate-300">Period:</strong> {meta.period} ·{' '}
              <strong className="text-slate-300">Source:</strong> {meta.source} ·{' '}
              <strong className="text-slate-300">Updated:</strong> {meta.updated}
            </p>
            {guidedMode && <p className="text-amber-300/90">{meta.note}</p>}
            {!guidedMode && <p className="text-slate-500">{meta.note}</p>}
          </div>
        </div>
      </div>

      {/* Ranking Body or Honest Unavailable State */}
      {!meta.available ? (
        <div className="flex flex-col items-center justify-center gap-2 p-6 text-center">
          <ShieldAlert className="h-8 w-8 text-amber-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-slate-100">{meta.title} — Unavailable</h3>
          <p className="max-w-xs text-xs leading-relaxed text-slate-400">{meta.note}</p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-800/60 overflow-y-auto max-h-[430px]" aria-label={meta.title}>
          {rankedRows.map((share, idx) => {
            const chg = share.changes[colorPeriod];
            const isSelected = selectedSymbol === share.symbol;
            const arrow = chg.pct > 0.04 ? '▲' : chg.pct < -0.04 ? '▼' : '▬';

            let metricDisplay = '';
            if (tab === 'active') {
              metricDisplay =
                share.tradeCount !== null
                  ? `${formatCompactNumber(share.tradeCount)} trades`
                  : `${((share.volume / Math.max(1, share.avgVolume30d)) * 100).toFixed(0)}% avg vol`;
            } else if (tab === 'volume_value') {
              metricDisplay =
                volMode === 'tradedValue'
                  ? formatCompactMoney(share.tradedValue, share.currency)
                  : `${formatCompactNumber(share.volume)} sh`;
            } else if (tab === 'movers') {
              metricDisplay = formatCompactMoney(share.tradedValue, share.currency);
            } else if (tab === 'extremes') {
              const span = share.dayHigh - share.dayLow;
              const pctPos = span > 0 ? Math.round(((share.price - share.dayLow) / span) * 100) : 50;
              metricDisplay = `${pctPos}% of range`;
            } else if (tab === 'watched') {
              metricDisplay = `${share.watchCount.toLocaleString()} saves`;
            } else if (tab === 'rated') {
              metricDisplay = share.analystRating
                ? `${share.analystRating.consensusScore}/5 (${share.analystRating.consensusLabel})`
                : 'N/A';
            }

            return (
              <li key={share.symbol}>
                <button
                  type="button"
                  onClick={() => onSelectShare(share)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-slate-800/60 ${
                    isSelected ? 'bg-sky-950/40' : ''
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="font-mono-num w-5 shrink-0 text-[11px] text-slate-500">
                      {idx + 1}.
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-100">{share.ticker}</span>
                        {tab === 'active' && (
                          <Flame className="h-3 w-3 text-amber-400" aria-hidden="true" />
                        )}
                        {tab === 'watched' && (
                          <Eye className="h-3 w-3 text-sky-400" aria-hidden="true" />
                        )}
                        {tab === 'volume_value' && (
                          <BarChart3 className="h-3 w-3 text-slate-400" aria-hidden="true" />
                        )}
                      </div>
                      <p className="truncate text-[11px] text-slate-400">{share.name}</p>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <span className="font-mono-num text-xs font-medium text-slate-100">
                        {formatPrice(share.price, share.currency)}
                      </span>
                      <span
                        className={`font-mono-num text-xs font-semibold ${getChangeTextClass(
                          chg.pct,
                          colorBlindSafe
                        )}`}
                      >
                        <span aria-hidden="true" className="mr-0.5 text-[9px]">
                          {arrow}
                        </span>
                        {formatSignedPct(chg.pct)}
                      </span>
                    </div>
                    <p className="font-mono-num text-[10px] text-slate-400">{metricDisplay}</p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}
