import { Calendar, Info, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ExchangeConfig, MarketScopeId } from '@shared/types';
import { formatCompactMoney, formatCompactNumber } from '../utils/format';

type Granularity = 'day' | 'month' | 'year';

interface MarketPeriodSummaryRow {
  periodKey: string;
  label: string;
  totalVolume: number;
  totalTradedValue: number;
  advancingCount: number;
  decliningCount: number;
  topActiveSymbol: string;
  topActiveTurnover: number;
  isSimulated: boolean;
}

interface MarketSummaryResponse {
  exchange: MarketScopeId;
  granularity: Granularity;
  source: string;
  isSimulated: boolean;
  note: string;
  rows: MarketPeriodSummaryRow[];
}

interface MarketSummaryViewProps {
  scope: MarketScopeId;
  exchange: ExchangeConfig;
  colorBlindSafe: boolean;
}

export function MarketSummaryView({ scope, exchange, colorBlindSafe }: MarketSummaryViewProps) {
  const [granularity, setGranularity] = useState<Granularity>('day');
  const [data, setData] = useState<MarketSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/summary?exchange=${scope}&granularity=${granularity}`)
      .then((r) => r.json())
      .then((json: MarketSummaryResponse) => {
        if (!cancelled) setData(json);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scope, granularity]);

  const maxTurnover = Math.max(1, ...(data?.rows.map((r) => r.totalTradedValue) ?? [1]));

  return (
    <section
      aria-label="Day by Day, Month by Month, Year by Year Market Summary"
      className="terminal-panel rounded-xl p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-sky-400" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-bold text-white">
              {scope === 'GLOBAL' ? 'Global (All 6 Countries)' : exchange.shortName} — Day / Month / Year Market Turnover Summary
            </h2>
            <p className="text-[11px] text-slate-400">
              Total shares traded, turnover ({scope === 'GLOBAL' ? 'USD Eq' : exchange.currency}), advancing vs. declining breadth, and top active symbol per period.
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Summary time granularity"
          className="flex items-center rounded-lg border border-slate-700 bg-[#0b0f14] p-0.5 text-xs"
        >
          {(
            [
              { id: 'day', label: 'Day by Day (30D)' },
              { id: 'month', label: 'Month by Month (12M)' },
              { id: 'year', label: 'Year by Year (5Y)' },
            ] as const
          ).map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setGranularity(g.id)}
              aria-pressed={granularity === g.id}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                granularity === g.id ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      {/* Honest Data Source & Buyer/Seller Headcount Disclosure */}
      <div className="space-y-2">
        {data && (
          <div
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
              data.isSimulated
                ? 'border-amber-500/30 bg-amber-950/20 text-amber-200'
                : 'border-sky-500/30 bg-sky-950/20 text-sky-200'
            }`}
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Source: {data.source}</p>
              <p className="mt-0.5 opacity-90">{data.note}</p>
            </div>
          </div>
        )}

        <div className="flex items-start gap-2 rounded-lg border border-slate-800 bg-[#0d1219] px-3 py-2 text-[11px] text-slate-300">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          <p>
            <strong>Why individual buyer/seller headcounts are not shown:</strong> Public stock exchanges do not publish
            how many individual people bought vs. sold a share (every trade has both a buyer and a seller). Standard market
            APIs report <strong>total shares traded</strong> and <strong>traded value</strong>; separating aggressor
            buy-initiated vs. sell-initiated volume requires an institutional tick-level order-flow feed.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center text-xs text-slate-400">
          Loading {granularity} market summary...
        </div>
      ) : !data || data.rows.length === 0 ? (
        <div className="flex h-48 flex-col items-center justify-center gap-2 text-center text-xs text-slate-400">
          <p className="font-semibold text-slate-200">Historical {granularity}-by-{granularity} rollups unavailable</p>
          <p className="max-w-md">{data?.note}</p>
        </div>
      ) : (
        <div className="table-scroll-region max-h-[540px]" tabIndex={0} role="region" aria-label="Market turnover summary table">
          <table className="market-table text-xs">
            <caption className="visually-hidden">
              {exchange.name} {granularity}-by-{granularity} turnover and share volume summary
            </caption>
            <thead>
              <tr>
                <th scope="col" className="border-b border-slate-800 px-3 py-2.5 text-left font-semibold text-slate-300">
                  Period
                </th>
                <th scope="col" className="border-b border-slate-800 px-3 py-2.5 text-right font-semibold text-slate-300">
                  Total Shares Traded
                </th>
                <th scope="col" className="border-b border-slate-800 px-3 py-2.5 text-right font-semibold text-slate-300">
                  Total Turnover ({scope === 'GLOBAL' ? 'USD Eq' : exchange.currency})
                </th>
                <th scope="col" className="border-b border-slate-800 px-3 py-2.5 text-left font-semibold text-slate-300">
                  Relative Scale
                </th>
                <th scope="col" className="border-b border-slate-800 px-3 py-2.5 text-center font-semibold text-slate-300">
                  Adv / Dec
                </th>
                <th scope="col" className="border-b border-slate-800 px-3 py-2.5 text-right font-semibold text-slate-300">
                  Top Active Share
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {data.rows.map((row) => {
                const widthPct = Math.max(6, Math.round((row.totalTradedValue / maxTurnover) * 100));
                return (
                  <tr key={row.periodKey}>
                    <th scope="row" className="px-3 py-2 text-left font-semibold text-slate-100">
                      {row.label}
                      {row.isSimulated && (
                        <span className="ml-1.5 rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-medium text-amber-300">
                          SAMPLE
                        </span>
                      )}
                    </th>
                    <td data-label="Shares Traded" className="font-mono-num px-3 py-2 text-right text-slate-200">
                      {formatCompactNumber(row.totalVolume)}
                    </td>
                    <td data-label="Turnover" className="font-mono-num px-3 py-2 text-right font-semibold text-white">
                      {formatCompactMoney(row.totalTradedValue, exchange.currency)}
                    </td>
                    <td data-label="Scale" className="px-3 py-2">
                      <div className="h-2 w-28 overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-sky-500"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </td>
                    <td data-label="Adv / Dec" className="font-mono-num px-3 py-2 text-center">
                      <span className={colorBlindSafe ? 'text-sky-400' : 'text-emerald-400'}>
                        ▲ {row.advancingCount}
                      </span>{' '}
                      <span className="text-slate-600">/</span>{' '}
                      <span className={colorBlindSafe ? 'text-orange-400' : 'text-rose-400'}>
                        ▼ {row.decliningCount}
                      </span>
                    </td>
                    <td data-label="Top Share" className="font-mono-num px-3 py-2 text-right text-slate-200">
                      <span className="font-bold text-white">{row.topActiveSymbol}</span>{' '}
                      <span className="text-slate-400">
                        ({formatCompactMoney(row.topActiveTurnover, exchange.currency)})
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
