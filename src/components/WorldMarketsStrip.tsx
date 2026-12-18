import { Globe } from 'lucide-react';
import { EXCHANGE_ORDER, EXCHANGES, getExchangeSessionStatus } from '@shared/markets';
import type { ColorPeriod, FxRatesSnapshot, MarketScopeId, ShareRecord } from '@shared/types';
import { formatPrice, formatSignedPct, getChangeTextClass } from '../utils/format';

interface WorldMarketsStripProps {
  scope: MarketScopeId;
  onSelectScope: (scope: MarketScopeId) => void;
  nowTick: Date;
  shares: ShareRecord[];
  fxRates?: FxRatesSnapshot;
  colorPeriod: ColorPeriod;
  colorBlindSafe: boolean;
  onSelectShare: (share: ShareRecord) => void;
}

export function WorldMarketsStrip({
  scope,
  onSelectScope,
  nowTick,
  shares,
  fxRates,
  colorPeriod,
  colorBlindSafe,
  onSelectShare,
}: WorldMarketsStripProps) {
  const tickerItems = [...shares]
    .sort((a, b) => b.tradedValueUsdApprox - a.tradedValueUsdApprox)
    .slice(0, 12);

  return (
    <div className="space-y-2">
      {/* Global Country Selector Cards */}
      <nav
        aria-label="Country and stock exchange selector"
        className="flex items-stretch gap-2 overflow-x-auto pb-1"
      >
        <button
          type="button"
          onClick={() => onSelectScope('GLOBAL')}
          aria-pressed={scope === 'GLOBAL'}
          className={`flex min-w-[152px] shrink-0 flex-col justify-between rounded-xl border px-3 py-2 text-left transition ${
            scope === 'GLOBAL'
              ? 'border-cyan-400/75 bg-gradient-to-br from-cyan-950/60 via-[#0a1426] to-[#08101f] shadow-[0_0_24px_-6px_rgba(34,211,238,0.55)]'
              : 'border-cyan-500/15 bg-[#080f1d]/85 hover:border-cyan-400/40 hover:bg-[#0d182d]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
              <Globe className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <span>All Countries</span>
            </span>
            <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-sky-300">
              6 Markets
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
            <span>Global Overview</span>
            <span className="font-mono-num text-[10px] text-slate-300">USD Eq</span>
          </div>
        </button>

        {EXCHANGE_ORDER.map((id) => {
          const ex = EXCHANGES[id];
          const sess = getExchangeSessionStatus(ex, nowTick);
          const active = scope === id;
          const isOpen = sess.state === 'open';
          const isExt = sess.state === 'pre_market' || sess.state === 'after_hours';

          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectScope(id)}
              aria-pressed={active}
              className={`flex min-w-[168px] shrink-0 flex-col justify-between rounded-xl border px-3 py-2 text-left transition ${
                active
                  ? 'border-cyan-400/75 bg-gradient-to-br from-cyan-950/55 via-[#0a1426] to-[#08101f] shadow-[0_0_24px_-6px_rgba(34,211,238,0.5)]'
                  : 'border-cyan-500/15 bg-[#080f1d]/85 hover:border-cyan-400/40 hover:bg-[#0d182d]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-white">
                  <span aria-hidden="true">{ex.flag}</span>
                  <span>{ex.country}</span>
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                    isOpen
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : isExt
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isOpen
                        ? 'animate-pulse bg-emerald-400'
                        : isExt
                          ? 'bg-sky-400'
                          : 'bg-slate-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{sess.state === 'open' ? 'OPEN' : isExt ? 'EXT' : 'CLOSED'}</span>
                </span>
              </div>

              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-400">
                  {ex.id} · {ex.currency}
                </span>
                <span className="font-mono-num text-[10px] text-slate-300">
                  {sess.localTimeFormatted.slice(4, 9)}
                </span>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Live Official FX Bar + Trading Tape Strip */}
      <div className="space-y-1.5">
        {fxRates && (
          <div className="terminal-panel flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-[11px]">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  fxRates.isLive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-300'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${fxRates.isLive ? 'bg-emerald-400' : 'bg-slate-400'}`} />
                {fxRates.isLive ? 'LIVE FX' : 'REF FX'}
              </span>
              <span className="text-slate-300">
                {fxRates.source} <span className="text-slate-500">({fxRates.date})</span>
              </span>
            </div>
            <div className="font-mono-num flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-200">
              <span>1 USD =</span>
              <span>₹{fxRates.ratesPerUsd.INR.toFixed(2)}</span>
              <span>£{fxRates.ratesPerUsd.GBP.toFixed(4)}</span>
              <span>¥{fxRates.ratesPerUsd.JPY.toFixed(2)}</span>
              <span>€{fxRates.ratesPerUsd.EUR.toFixed(4)}</span>
              <span>HK${fxRates.ratesPerUsd.HKD.toFixed(4)}</span>
            </div>
          </div>
        )}

        {tickerItems.length > 0 && (
        <div
          aria-label="Top active shares ticker strip"
          className="terminal-panel flex items-center gap-2 overflow-x-auto rounded-lg px-2.5 py-1.5 text-[11px]"
        >
          <span className="shrink-0 rounded border border-cyan-400/35 bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cyan-300">
            Live Tape
          </span>
          {tickerItems.map((s) => {
            const chg = s.changes[colorPeriod];
            const arrow = chg.pct > 0.04 ? '▲' : chg.pct < -0.04 ? '▼' : '▬';
            return (
              <button
                key={s.symbol}
                type="button"
                onClick={() => onSelectShare(s)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded px-2 py-0.5 transition hover:bg-slate-800/80"
              >
                <span className="font-bold text-slate-100">{s.ticker}</span>
                <span className="font-mono-num text-slate-300">{formatPrice(s.price, s.currency)}</span>
                <span className={`font-mono-num font-semibold ${getChangeTextClass(chg.pct, colorBlindSafe)}`}>
                  <span aria-hidden="true" className="mr-0.5 text-[9px]">
                    {arrow}
                  </span>
                  {formatSignedPct(chg.pct)}
                </span>
              </button>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
}
