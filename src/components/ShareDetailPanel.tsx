import {
  Bell,
  BookOpen,
  Calculator,
  ChevronDown,
  ChevronUp,
  Plus,
  ShieldCheck,
  Star,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  ColorPeriod,
  ExchangeConfig,
  PriceAlert,
  ShareDetailResponse,
  ShareNote,
  ShareRecord,
  Watchlist,
} from '@shared/types';
import {
  computeDurabilityBreakdown,
  computeGapPct,
  computeRvol,
  getMomentumContext,
} from '../utils/analytics';
import {
  formatCompactMoney,
  formatCompactNumber,
  formatPrice,
  formatRelativeTime,
  formatSignedDelta,
  formatSignedPct,
  getChangeTextClass,
} from '../utils/format';
import { PriceChart } from './PriceChart';

interface ShareDetailPanelProps {
  share: ShareRecord;
  detail: ShareDetailResponse | null;
  loadingDetail: boolean;
  colorBlindSafe: boolean;
  guidedMode: boolean;
  watchlists: Watchlist[];
  notes: ShareNote[];
  alerts: PriceAlert[];
  onClose: () => void;
  onToggleWatchlist: (watchlistId: string, symbol: string) => Promise<void>;
  onCreateWatchlist: (name: string, symbol?: string) => Promise<void>;
  onDeleteWatchlist: (watchlistId: string) => Promise<void>;
  onSaveNote: (symbol: string, text: string) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
  onCreateAlert: (input: {
    symbol: string;
    exchange: ExchangeConfig['id'];
    condition: PriceAlert['condition'];
    threshold: number;
  }) => Promise<void>;
  onDeleteAlert: (id: string) => Promise<void>;
}

const PERIOD_LABELS: Array<{ key: ColorPeriod; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: '1d', label: '1D' },
  { key: '1w', label: '1W' },
  { key: '1m', label: '1M' },
  { key: '1y', label: '1Y' },
];

export function ShareDetailPanel({
  share,
  detail,
  loadingDetail,
  colorBlindSafe,
  guidedMode,
  watchlists,
  notes,
  alerts,
  onClose,
  onToggleWatchlist,
  onCreateWatchlist,
  onDeleteWatchlist,
  onSaveNote,
  onDeleteNote,
  onCreateAlert,
  onDeleteAlert,
}: ShareDetailPanelProps) {
  const [showFormula, setShowFormula] = useState(guidedMode);
  const [noteText, setNoteText] = useState('');
  const [newWatchlistName, setNewWatchlistName] = useState('');
  const [alertCondition, setAlertCondition] = useState<PriceAlert['condition']>('price_above');
  const [alertThreshold, setAlertThreshold] = useState<string>(() =>
    String(Number((share.price * 1.03).toFixed(2)))
  );

  // Position Sizing & Risk/Reward Math Utility (Non-advisory)
  const [accountSize, setAccountSize] = useState<string>(() =>
    share.currency === 'INR' ? '500000' : '25000'
  );
  const [riskPct, setRiskPct] = useState<string>('1');
  const [stopPrice, setStopPrice] = useState<string>(() =>
    String(Number((share.dayLow * 0.99).toFixed(2)))
  );
  const [targetPrice, setTargetPrice] = useState<string>(() =>
    String(Number((share.price * 1.06).toFixed(2)))
  );

  const liveShare = detail?.share ?? share;
  const durability = useMemo(() => computeDurabilityBreakdown(liveShare), [liveShare]);
  const momentum = useMemo(() => getMomentumContext(liveShare), [liveShare]);
  const shareNotes = notes.filter((n) => n.symbol === liveShare.symbol);
  const shareAlerts = alerts.filter((a) => a.symbol === liveShare.symbol);

  const spreadAbs =
    liveShare.bid !== null && liveShare.ask !== null
      ? Number((liveShare.ask - liveShare.bid).toFixed(4))
      : null;
  const spreadBps =
    spreadAbs !== null && liveShare.price > 0
      ? Number(((spreadAbs / liveShare.price) * 10000).toFixed(1))
      : null;

  const statusBadge = (() => {
    if (liveShare.isSimulated || liveShare.dataStatus === 'demo') {
      return { label: 'DEMO (SIMULATED)', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' };
    }
    if (liveShare.dataStatus === 'live') {
      return { label: 'LIVE', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' };
    }
    if (liveShare.dataStatus === 'delayed') {
      return {
        label: `DELAYED ${liveShare.delayMinutes || 15}M`,
        cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      };
    }
    return {
      label: liveShare.dataStatus.toUpperCase(),
      cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    };
  })();

  const handleNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    await onSaveNote(liveShare.symbol, noteText);
    setNoteText('');
  };

  const handleAlertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(alertThreshold);
    if (Number.isNaN(num)) return;
    await onCreateAlert({
      symbol: liveShare.symbol,
      exchange: liveShare.exchange,
      condition: alertCondition,
      threshold: num,
    });
  };

  return (
    <section
      aria-label={`Research detail for ${liveShare.name}`}
      className="terminal-panel flex h-full flex-col overflow-hidden rounded-xl"
    >
      {/* Top Share Header */}
      <div className="flex items-start justify-between gap-3 border-b border-cyan-500/15 bg-[#091222]/90 px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold tracking-tight text-white">{liveShare.ticker}</h2>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] font-medium text-slate-300">
              {liveShare.primaryVenue}
            </span>
            <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${statusBadge.cls}`}>
              {statusBadge.label}
            </span>
          </div>
          <p className="truncate text-xs text-slate-300">{liveShare.name}</p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {liveShare.sector} · {liveShare.industry}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-700/80 p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          aria-label="Close share detail panel"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* Price & Period Strip */}
        <div className="rounded-xl border border-slate-800 bg-[#0d1219] p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div className="flex items-baseline gap-2">
                <span className="font-mono-num text-2xl font-bold text-white">
                  {formatPrice(liveShare.price, liveShare.currency)}
                </span>
                <span className="text-xs font-medium text-slate-400">
                  {liveShare.currency} · {liveShare.country}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Updated {formatRelativeTime(liveShare.lastUpdated)} ({new Date(liveShare.lastUpdated).toLocaleTimeString()}) ·{' '}
                {liveShare.providerName}
              </p>
            </div>
            <div className="text-right">
              <p
                className={`font-mono-num text-sm font-semibold ${getChangeTextClass(
                  liveShare.changes.today.pct,
                  colorBlindSafe
                )}`}
              >
                {formatSignedDelta(liveShare.changes.today.delta, liveShare.currency)} (
                {formatSignedPct(liveShare.changes.today.pct)})
              </p>
              <p className="text-[11px] text-slate-400">Session change vs prev close</p>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-5 gap-1.5 border-t border-slate-800/80 pt-2.5 text-center">
            {PERIOD_LABELS.map(({ key, label }) => {
              const c = liveShare.changes[key];
              return (
                <div key={key} className="rounded-md bg-[#131924] px-1.5 py-1.5">
                  <div className="text-[10px] font-medium text-slate-400">{label}</div>
                  <div
                    className={`font-mono-num mt-0.5 text-xs font-semibold ${getChangeTextClass(
                      c.pct,
                      colorBlindSafe
                    )}`}
                  >
                    {formatSignedPct(c.pct)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Interactive Chart */}
        {loadingDetail && !detail ? (
          <div className="flex h-[240px] items-center justify-center rounded-xl border border-slate-800 bg-[#0d1219] text-xs text-slate-400">
            Loading price series and recent trades...
          </div>
        ) : detail ? (
          <PriceChart
            candlesByPeriod={detail.candlesByPeriod}
            currency={liveShare.currency}
            colorBlindSafe={colorBlindSafe}
            isSimulated={liveShare.isSimulated}
          />
        ) : null}

        {/* Key Market Stats + Trader Telemetry (RVOL, Gap %, Day Range Bar) */}
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { label: 'Market Cap', value: formatCompactMoney(liveShare.marketCap, liveShare.currency) },
              { label: 'Volume', value: formatCompactNumber(liveShare.volume) },
              {
                label: 'RVOL (vs 30D)',
                value: `${computeRvol(liveShare).toFixed(2)}x`,
              },
              {
                label: 'Gap % (Open)',
                value: formatSignedPct(computeGapPct(liveShare)),
              },
              { label: 'Traded Value', value: formatCompactMoney(liveShare.tradedValue, liveShare.currency) },
              { label: 'Open / Prev Close', value: `${formatPrice(liveShare.open, liveShare.currency)} / ${formatPrice(liveShare.prevClose, liveShare.currency)}` },
              { label: '30D Volatility', value: `${liveShare.volatility30dPct.toFixed(1)}%` },
              { label: 'Trades', value: liveShare.tradeCount !== null ? formatCompactNumber(liveShare.tradeCount) : 'N/A' },
            ].map((stat) => (
              <div key={stat.label} className="rounded-lg border border-slate-800/90 bg-[#0e131b] px-2.5 py-2">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">{stat.label}</div>
                <div className="font-mono-num mt-0.5 text-xs font-semibold text-slate-100">{stat.value}</div>
              </div>
            ))}
          </div>

          {/* Intraday High-Low Position Bar */}
          <div className="rounded-lg border border-slate-800/90 bg-[#0e131b] px-3 py-2 text-[11px]">
            <div className="flex items-center justify-between text-slate-400">
              <span>Day Low: <strong className="font-mono-num text-slate-200">{formatPrice(liveShare.dayLow, liveShare.currency)}</strong></span>
              <span>Range Pos: <strong className="font-mono-num text-sky-300">{momentum.dayRangePct ?? 50}%</strong></span>
              <span>Day High: <strong className="font-mono-num text-slate-200">{formatPrice(liveShare.dayHigh, liveShare.currency)}</strong></span>
            </div>
            <div className="relative mt-1.5 h-2 w-full rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-rose-500/70 via-sky-500/70 to-emerald-500/70"
                style={{ width: `${Math.max(4, Math.min(100, momentum.dayRangePct ?? 50))}%` }}
              />
            </div>
          </div>
        </div>

        {/* Quote Depth & Recent Trades (Permission-Aware) */}
        <div className="rounded-xl border border-slate-800 bg-[#0d1219] p-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Order Book Top & Recent Trades
            </h3>
            <span className="text-[10px] text-slate-400">
              {liveShare.isSimulated ? 'Simulated Demo Quote' : 'Provider Permissions Applied'}
            </span>
          </div>

          {liveShare.bid !== null && liveShare.ask !== null ? (
            <div className="mb-3 grid grid-cols-3 gap-2 rounded-lg bg-[#131924] p-2 text-xs">
              <div>
                <span className="text-[10px] text-slate-400">Bid</span>
                <p className="font-mono-num font-semibold text-slate-100">
                  {formatPrice(liveShare.bid, liveShare.currency)}{' '}
                  <span className="text-[10px] text-slate-400">× {liveShare.bidSize ?? '—'}</span>
                </p>
              </div>
              <div>
                <span className="text-[10px] text-slate-400">Ask</span>
                <p className="font-mono-num font-semibold text-slate-100">
                  {formatPrice(liveShare.ask, liveShare.currency)}{' '}
                  <span className="text-[10px] text-slate-400">× {liveShare.askSize ?? '—'}</span>
                </p>
              </div>
              <div>
                <span className="text-[10px] text-slate-400">Spread</span>
                <p className="font-mono-num font-semibold text-slate-100">
                  {spreadAbs !== null ? `${formatPrice(spreadAbs, liveShare.currency)} (${spreadBps} bps)` : '—'}
                </p>
              </div>
            </div>
          ) : (
            <p className="mb-2 rounded-lg border border-slate-800 bg-[#131924] px-2.5 py-2 text-[11px] text-slate-400">
              Bid/Ask NBBO spread is unavailable on the active provider tier (requires Level-1 quote entitlement).
            </p>
          )}

          {detail && detail.recentTrades.length > 0 ? (
            <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-800/70">
              <table className="w-full text-[11px]">
                <thead className="bg-[#131924] text-slate-400">
                  <tr>
                    <th scope="col" className="px-2 py-1 text-left font-medium">Time</th>
                    <th scope="col" className="px-2 py-1 text-right font-medium">Price</th>
                    <th scope="col" className="px-2 py-1 text-right font-medium">Size</th>
                    <th scope="col" className="px-2 py-1 text-right font-medium">Venue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50 font-mono-num">
                  {detail.recentTrades.slice(0, 8).map((t) => (
                    <tr key={t.id}>
                      <td className="px-2 py-1 text-slate-400">
                        {new Date(t.timestamp).toLocaleTimeString()}
                      </td>
                      <td className="px-2 py-1 text-right text-slate-100">
                        {formatPrice(t.price, liveShare.currency)}
                      </td>
                      <td className="px-2 py-1 text-right text-slate-300">{t.size}</td>
                      <td className="px-2 py-1 text-right text-slate-400">{t.venue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500">
              Recent trade tape unavailable for this symbol on the current provider.
            </p>
          )}
        </div>

        {/* Company Fundamentals + Real SEC EDGAR 10-K Verification */}
        <div className="rounded-xl border border-slate-800 bg-[#0d1219] p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Company Fundamentals
              </h3>
              {liveShare.secFiling && (
                <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-300">
                  LIVE SEC {liveShare.secFiling.form}
                </span>
              )}
            </div>
            {liveShare.fundamentals && (
              <span className="text-[10px] text-slate-400">
                {liveShare.fundamentals.source} · {liveShare.fundamentals.asOfDate}
              </span>
            )}
          </div>

          {liveShare.secFiling && (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/15 p-2.5 text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-1 text-emerald-200">
                <span className="font-semibold">
                  {liveShare.secFiling.entityName} (CIK {liveShare.secFiling.cik})
                </span>
                <span className="font-mono-num text-[10px] text-emerald-300/90">
                  Period End: {liveShare.secFiling.fiscalEndDate} · Filed: {liveShare.secFiling.filedDate}
                </span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 font-mono-num sm:grid-cols-3">
                <div>
                  <span className="block text-[10px] text-slate-400">Audited Revenue</span>
                  <span className="font-semibold text-white">
                    {formatCompactMoney(liveShare.secFiling.revenueUsd, 'USD')}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-400">Net Income</span>
                  <span className="font-semibold text-white">
                    {formatCompactMoney(liveShare.secFiling.netIncomeUsd, 'USD')}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-400">Stockholders Equity</span>
                  <span className="font-semibold text-white">
                    {formatCompactMoney(liveShare.secFiling.stockholdersEquityUsd, 'USD')}
                  </span>
                </div>
              </div>
            </div>
          )}
          {liveShare.fundamentals ? (
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
              {[
                { label: 'P/E Ratio', value: liveShare.fundamentals.peRatio ? `${liveShare.fundamentals.peRatio.toFixed(1)}x` : 'N/A' },
                { label: 'EPS (TTM)', value: liveShare.fundamentals.eps !== null ? formatPrice(liveShare.fundamentals.eps, liveShare.currency) : 'N/A' },
                { label: 'Dividend Yield', value: liveShare.fundamentals.dividendYieldPct !== null ? `${liveShare.fundamentals.dividendYieldPct.toFixed(2)}%` : 'None' },
                { label: 'Net Margin', value: liveShare.fundamentals.netMarginPct !== null ? `${liveShare.fundamentals.netMarginPct.toFixed(1)}%` : 'N/A' },
                { label: 'Debt / Equity', value: liveShare.fundamentals.debtToEquity !== null ? `${liveShare.fundamentals.debtToEquity.toFixed(2)}x` : 'N/A' },
                { label: 'Rev Growth YoY', value: liveShare.fundamentals.revenueGrowthYoYPct !== null ? formatSignedPct(liveShare.fundamentals.revenueGrowthYoYPct) : 'N/A' },
                { label: 'Beta', value: liveShare.fundamentals.beta !== null ? liveShare.fundamentals.beta.toFixed(2) : 'N/A' },
                {
                  label: '52W Range',
                  value:
                    liveShare.fundamentals.week52Low && liveShare.fundamentals.week52High
                      ? `${formatPrice(liveShare.fundamentals.week52Low, liveShare.currency)} – ${formatPrice(liveShare.fundamentals.week52High, liveShare.currency)}`
                      : 'N/A',
                },
              ].map((item) => (
                <div key={item.label} className="rounded bg-[#131924] px-2 py-1.5">
                  <div className="text-[10px] text-slate-400">{item.label}</div>
                  <div className="font-mono-num font-medium text-slate-100">{item.value}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Fundamental ratios are unavailable on this provider tier.
            </p>
          )}

          {/* Analyst Ratings (Only if named provider exists) */}
          <div className="mt-3 border-t border-slate-800/80 pt-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-medium text-slate-300">Analyst Consensus</span>
              {liveShare.analystRating ? (
                <span className="rounded bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-300">
                  {liveShare.analystRating.consensusLabel} ({liveShare.analystRating.consensusScore}/5)
                </span>
              ) : (
                <span className="text-[11px] text-slate-500">Unavailable (no rating provider active)</span>
              )}
            </div>
            {liveShare.analystRating && (
              <p className="mt-1 text-[11px] text-slate-400">
                Source: {liveShare.analystRating.provider} ({liveShare.analystRating.asOfDate}) — SB:{' '}
                {liveShare.analystRating.strongBuy}, B: {liveShare.analystRating.buy}, H:{' '}
                {liveShare.analystRating.hold}, S: {liveShare.analystRating.sell}
              </p>
            )}
          </div>
        </div>

        {/* Transparent Indicators & Durability Explanation */}
        <div className="rounded-xl border border-slate-800 bg-[#0d1219] p-3 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Research Indicators & Methodology
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowFormula((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-400 hover:text-sky-300"
            >
              <span>{showFormula ? 'Hide inputs' : 'Inspect formula'}</span>
              {showFormula ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>

          {/* Durability Summary */}
          <div className="rounded-lg border border-slate-800 bg-[#131924] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-200">Measured Business & Liquidity Profile</span>
              <span className="font-mono-num text-xs font-bold text-sky-300">
                {durability.available && durability.compositeScore !== null
                  ? `${durability.compositeScore}/100 · ${durability.label}`
                  : 'Unavailable'}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">{durability.disclaimer}</p>

            {showFormula && durability.available && (
              <div className="mt-2.5 space-y-1.5 border-t border-slate-800 pt-2">
                <p className="text-[10px] text-slate-400">
                  Source: {durability.source} · Date: {durability.asOfDate}
                </p>
                {durability.inputs.map((inp) => (
                  <div key={inp.name} className="rounded bg-[#0d1219] px-2 py-1.5 text-[11px]">
                    <div className="flex items-center justify-between font-medium text-slate-200">
                      <span>
                        {inp.name} ({inp.weightPct}% weight)
                      </span>
                      <span className="font-mono-num text-sky-300">
                        {inp.rawValue} → {inp.subScore}/100
                      </span>
                    </div>
                    <p className="mt-0.5 text-[10px] text-slate-400">{inp.rationale}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Momentum / Technical Context */}
          <div className="rounded-lg border border-slate-800 bg-[#131924] p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-200">Momentum & Price Context</span>
              <span className="text-xs font-semibold text-slate-200">{momentum.summary}</span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-3 font-mono-num text-[11px] text-slate-300">
              <span>RSI-14: {liveShare.rsi14 ?? 'N/A'}</span>
              <span>
                20D SMA: {liveShare.sma20 ? formatPrice(liveShare.sma20, liveShare.currency) : 'N/A'}
                {momentum.smaSpreadPct !== null ? ` (${formatSignedPct(momentum.smaSpreadPct)})` : ''}
              </span>
              <span>Day Range Pos: {momentum.dayRangePct !== null ? `${momentum.dayRangePct}%` : 'N/A'}</span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">{momentum.explanation}</p>
          </div>
        </div>

        {/* Position Sizing & Risk/Reward Math Calculator */}
        <div className="rounded-xl border border-slate-800 bg-[#0d1219] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Calculator className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Position Size & Risk/Reward Calculator
              </h3>
            </div>
            <span className="text-[10px] text-slate-400">Math Utility Only</span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <label className="space-y-1">
              <span className="block text-[10px] text-slate-400">Account ({liveShare.currency})</span>
              <input
                type="number"
                value={accountSize}
                onChange={(e) => setAccountSize(e.target.value)}
                className="font-mono-num w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] text-slate-400">Risk %</span>
              <input
                type="number"
                step="0.25"
                value={riskPct}
                onChange={(e) => setRiskPct(e.target.value)}
                className="font-mono-num w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] text-slate-400">Stop Price</span>
              <input
                type="number"
                step="0.01"
                value={stopPrice}
                onChange={(e) => setStopPrice(e.target.value)}
                className="font-mono-num w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] text-slate-400">Target Price</span>
              <input
                type="number"
                step="0.01"
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
                className="font-mono-num w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              />
            </label>
          </div>

          {(() => {
            const acct = Math.max(0, Number(accountSize) || 0);
            const rPct = Math.max(0, Number(riskPct) || 0);
            const stop = Number(stopPrice) || 0;
            const target = Number(targetPrice) || 0;
            const riskBudget = acct * (rPct / 100);
            const perShareRisk = Math.abs(liveShare.price - stop);
            const sharesQty = perShareRisk > 0.001 ? Math.floor(riskBudget / perShareRisk) : 0;
            const posCost = sharesQty * liveShare.price;
            const rewardPerShare = Math.abs(target - liveShare.price);
            const rMultiple = perShareRisk > 0.001 ? rewardPerShare / perShareRisk : 0;

            return (
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#131924] p-2.5 text-xs sm:grid-cols-4">
                <div>
                  <span className="text-[10px] text-slate-400">Max Risk</span>
                  <p className="font-mono-num font-semibold text-rose-300">
                    {formatPrice(riskBudget, liveShare.currency)}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400">Max Shares</span>
                  <p className="font-mono-num font-semibold text-white">{sharesQty.toLocaleString()}</p>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400">Position Size</span>
                  <p className="font-mono-num font-semibold text-slate-200">
                    {formatCompactMoney(posCost, liveShare.currency)}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400">Reward : Risk</span>
                  <p className="font-mono-num font-semibold text-sky-300">{rMultiple.toFixed(2)}R</p>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Watchlists, Notes & Alerts */}
        <div className="rounded-xl border border-slate-800 bg-[#0d1219] p-3 space-y-4">
          {/* Watchlists */}
          <div>
            <div className="mb-2 flex items-center gap-1.5">
              <Star className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">Watchlists</h3>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {watchlists.map((wl) => {
                const active = wl.symbols.includes(liveShare.symbol);
                return (
                  <div key={wl.id} className="inline-flex items-center overflow-hidden rounded-md border border-slate-700">
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => void onToggleWatchlist(wl.id, liveShare.symbol)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium transition ${
                        active
                          ? 'bg-amber-500/20 text-amber-200'
                          : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <Star className={`h-3 w-3 ${active ? 'fill-amber-400 text-amber-400' : ''}`} aria-hidden="true" />
                      <span>{wl.name}</span>
                    </button>
                    {watchlists.length > 1 && (
                      <button
                        type="button"
                        onClick={() => void onDeleteWatchlist(wl.id)}
                        aria-label={`Delete watchlist ${wl.name}`}
                        className="border-l border-slate-700 bg-slate-900 px-1.5 py-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <form
              className="mt-2 flex gap-1.5"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newWatchlistName.trim()) return;
                await onCreateWatchlist(newWatchlistName, liveShare.symbol);
                setNewWatchlistName('');
              }}
            >
              <label htmlFor="new-wl-input" className="visually-hidden">
                New watchlist name
              </label>
              <input
                id="new-wl-input"
                type="text"
                value={newWatchlistName}
                onChange={(e) => setNewWatchlistName(e.target.value)}
                placeholder="New watchlist name..."
                className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add
              </button>
            </form>
          </div>

          {/* Price / % Alerts */}
          <div className="border-t border-slate-800 pt-3">
            <div className="mb-2 flex items-center gap-1.5">
              <Bell className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Price & % Move Alerts
              </h3>
            </div>
            <form onSubmit={handleAlertSubmit} className="flex flex-wrap gap-1.5">
              <select
                aria-label="Alert condition"
                value={alertCondition}
                onChange={(e) => {
                  const nextCond = e.target.value as PriceAlert['condition'];
                  setAlertCondition(nextCond);
                  if (nextCond === 'price_above') setAlertThreshold(String(Number((liveShare.price * 1.03).toFixed(2))));
                  else if (nextCond === 'price_below') setAlertThreshold(String(Number((liveShare.price * 0.97).toFixed(2))));
                  else if (nextCond === 'pct_above') setAlertThreshold('2.0');
                  else setAlertThreshold('-2.0');
                }}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
              >
                <option value="price_above">Price ≥</option>
                <option value="price_below">Price ≤</option>
                <option value="pct_above">Today % ≥</option>
                <option value="pct_below">Today % ≤</option>
              </select>
              <input
                type="number"
                step="0.01"
                aria-label="Alert threshold"
                value={alertThreshold}
                onChange={(e) => setAlertThreshold(e.target.value)}
                className="font-mono-num w-24 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-100"
              />
              <button
                type="submit"
                className="rounded-md bg-sky-600 px-3 py-1 text-xs font-semibold text-white hover:bg-sky-500"
              >
                Set Alert
              </button>
            </form>
            {shareAlerts.length > 0 && (
              <ul className="mt-2 space-y-1">
                {shareAlerts.map((a) => {
                  const isCrossed =
                    (a.condition === 'price_above' && liveShare.price >= a.threshold) ||
                    (a.condition === 'price_below' && liveShare.price <= a.threshold) ||
                    (a.condition === 'pct_above' && liveShare.changes.today.pct >= a.threshold) ||
                    (a.condition === 'pct_below' && liveShare.changes.today.pct <= a.threshold);
                  return (
                    <li
                      key={a.id}
                      className="flex items-center justify-between rounded bg-[#131924] px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num text-slate-200">
                          {a.condition.replace('_', ' ')} {a.condition.startsWith('pct') ? `${a.threshold}%` : formatPrice(a.threshold, liveShare.currency)}
                        </span>
                        {isCrossed && (
                          <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                            TRIGGERED
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void onDeleteAlert(a.id)}
                        aria-label="Delete alert"
                        className="text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Research Notes */}
          <div className="border-t border-slate-800 pt-3">
            <div className="mb-2 flex items-center gap-1.5">
              <StickyNote className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Research Notes
              </h3>
            </div>
            <form onSubmit={handleNoteSubmit} className="space-y-2">
              <label htmlFor="share-note-box" className="visually-hidden">
                Add research note for {liveShare.ticker}
              </label>
              <textarea
                id="share-note-box"
                rows={2}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder={`Record thesis, catalysts, or risk notes for ${liveShare.ticker}...`}
                className="w-full rounded-md border border-slate-700 bg-slate-950 p-2 text-xs text-slate-100 placeholder:text-slate-500"
              />
              <button
                type="submit"
                className="rounded-md bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-100 hover:bg-slate-700"
              >
                Save Note
              </button>
            </form>
            {shareNotes.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {shareNotes.map((n) => (
                  <li key={n.id} className="rounded bg-[#131924] p-2 text-xs text-slate-200">
                    <div className="flex items-start justify-between gap-2">
                      <p className="leading-relaxed">{n.text}</p>
                      <button
                        type="button"
                        onClick={() => void onDeleteNote(n.id)}
                        aria-label="Delete note"
                        className="shrink-0 text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <p className="mt-1 text-[10px] text-slate-500">
                      {new Date(n.updatedAt).toLocaleString()}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Non-Advisory Notice */}
        <div className="flex items-start gap-2 rounded-lg border border-slate-800 bg-[#0d1219] px-3 py-2 text-[11px] text-slate-400">
          <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
          <p>
            For independent research only. Does not constitute personalized financial advice or predict optimal buy/sell timing.
          </p>
        </div>
      </div>
    </section>
  );
}
