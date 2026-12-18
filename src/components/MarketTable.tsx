import { ArrowDown, ArrowUp, ArrowUpDown, Download, Star } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ColorPeriod, ExchangeConfig, MarketScopeId, ShareRecord } from '@shared/types';
import { computeGapPct, computeRvol } from '../utils/analytics';
import {
  formatCompactMoney,
  formatCompactNumber,
  formatPrice,
  formatSignedPct,
  getChangeTextClass,
} from '../utils/format';

interface MarketTableProps {
  scope: MarketScopeId;
  shares: ShareRecord[];
  exchange: ExchangeConfig;
  colorPeriod: ColorPeriod;
  selectedSymbol: string | null;
  onSelectShare: (share: ShareRecord) => void;
  colorBlindSafe: boolean;
  watchlistSymbols: Set<string>;
}

type SortKey =
  | 'ticker'
  | 'country'
  | 'sector'
  | 'price'
  | 'change'
  | 'gap'
  | 'rvol'
  | 'volume'
  | 'tradedValue'
  | 'marketCap'
  | 'volatility';

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function MarketTable({
  scope,
  shares,
  exchange,
  colorPeriod,
  selectedSymbol,
  onSelectShare,
  colorBlindSafe,
  watchlistSymbols,
}: MarketTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('marketCap');
  const [direction, setDirection] = useState<'ascending' | 'descending'>('descending');
  const [statusMessage, setStatusMessage] = useState('');

  const handleSort = (key: SortKey, label: string) => {
    const nextDir: 'ascending' | 'descending' =
      sortKey === key ? (direction === 'ascending' ? 'descending' : 'ascending') : key === 'ticker' || key === 'sector' ? 'ascending' : 'descending';
    setSortKey(key);
    setDirection(nextDir);
    setStatusMessage(`Sorted by ${label}, ${nextDir}, ${shares.length} shares`);
  };

  const sortedShares = useMemo(() => {
    const factor = direction === 'ascending' ? 1 : -1;
    return [...shares].sort((a, b) => {
      switch (sortKey) {
        case 'ticker':
          return factor * collator.compare(a.ticker, b.ticker);
        case 'country':
          return factor * collator.compare(a.country, b.country);
        case 'sector':
          return factor * collator.compare(a.sector, b.sector);
        case 'price':
          return factor * (a.price - b.price);
        case 'change':
          return factor * (a.changes[colorPeriod].pct - b.changes[colorPeriod].pct);
        case 'gap':
          return factor * (computeGapPct(a) - computeGapPct(b));
        case 'rvol':
          return factor * (computeRvol(a) - computeRvol(b));
        case 'volume':
          return factor * (a.volume - b.volume);
        case 'tradedValue':
          return factor * (scope === 'GLOBAL' ? a.tradedValueUsdApprox - b.tradedValueUsdApprox : a.tradedValue - b.tradedValue);
        case 'marketCap':
          return factor * (scope === 'GLOBAL' ? a.marketCapUsdApprox - b.marketCapUsdApprox : a.marketCap - b.marketCap);
        case 'volatility':
          return factor * (a.volatility30dPct - b.volatility30dPct);
      }
    });
  }, [shares, sortKey, direction, colorPeriod, scope]);

  const renderHeaderButton = (key: SortKey, label: string, alignRight = true) => {
    const active = sortKey === key;
    return (
      <th
        scope="col"
        aria-sort={active ? direction : undefined}
        className={`border-b border-slate-800 p-0 text-xs font-semibold text-slate-300 ${
          alignRight ? 'text-right' : 'text-left'
        }`}
      >
        <button
          type="button"
          onClick={() => handleSort(key, label)}
          aria-description="Sortable"
          className={`flex min-h-[38px] w-full items-center gap-1 px-3 py-2 transition hover:bg-slate-800/70 hover:text-white ${
            alignRight ? 'justify-end' : 'justify-start'
          }`}
        >
          <span>{label}</span>
          {active ? (
            direction === 'ascending' ? (
              <ArrowUp className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            ) : (
              <ArrowDown className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            )
          ) : (
            <ArrowUpDown className="h-3 w-3 text-slate-500" aria-hidden="true" />
          )}
        </button>
      </th>
    );
  };

  const exportCsv = () => {
    const csvSafe = (raw: string | number) => {
      const s = String(raw);
      const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    const header = [
      'Ticker',
      'Name',
      'Country',
      'Exchange',
      'Sector',
      'Currency',
      'Price',
      `${colorPeriod.toUpperCase()} %`,
      'Gap %',
      'RVOL',
      'Volume',
      'Traded Value',
      'Market Cap',
      '30D Vol %',
    ];
    const lines = sortedShares.map((s) =>
      [
        csvSafe(s.ticker),
        csvSafe(s.name),
        csvSafe(s.country),
        csvSafe(s.exchange),
        csvSafe(s.sector),
        csvSafe(s.currency),
        s.price,
        s.changes[colorPeriod].pct,
        computeGapPct(s),
        computeRvol(s),
        s.volume,
        s.tradedValue,
        s.marketCap,
        s.volatility30dPct,
      ].join(',')
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${scope.toLowerCase()}-market-screen.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="terminal-panel rounded-xl">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2 text-xs">
        <span className="text-slate-400">
          Showing <strong className="text-slate-200">{sortedShares.length}</strong> shares · Click any column to sort
        </span>
        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0b0f14] px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Export CSV</span>
        </button>
      </div>
      <p role="status" className="visually-hidden">
        {statusMessage}
      </p>
      <div
        tabIndex={0}
        role="region"
        aria-labelledby="market-table-caption"
        className="table-scroll-region max-h-[580px]"
      >
        <table className="market-table text-sm">
          <caption id="market-table-caption" className="visually-hidden">
            {exchange.name} shares table sorted by {sortKey} ({direction})
          </caption>
          <thead>
            <tr>
              {renderHeaderButton('ticker', 'Share', false)}
              {scope === 'GLOBAL' && renderHeaderButton('country', 'Country', false)}
              {renderHeaderButton('sector', 'Sector', false)}
              {renderHeaderButton('price', scope === 'GLOBAL' ? 'Price (Local)' : `Price (${exchange.currency})`)}
              {renderHeaderButton('change', `${colorPeriod.toUpperCase()} %`)}
              {renderHeaderButton('gap', 'Gap %')}
              {renderHeaderButton('rvol', 'RVOL')}
              {renderHeaderButton('volume', 'Volume')}
              {renderHeaderButton('tradedValue', 'Traded Value')}
              {renderHeaderButton('marketCap', 'Market Cap')}
              {renderHeaderButton('volatility', '30D Vol')}
            </tr>
          </thead>
          <tbody>
            {sortedShares.map((share) => {
              const chg = share.changes[colorPeriod];
              const isSelected = selectedSymbol === share.symbol;
              const watched = watchlistSymbols.has(share.symbol);
              const arrow = chg.pct > 0.04 ? '▲' : chg.pct < -0.04 ? '▼' : '▬';

              return (
                <tr
                  key={share.symbol}
                  onClick={() => onSelectShare(share)}
                  className={`cursor-pointer transition ${
                    isSelected ? 'bg-sky-950/40' : ''
                  }`}
                >
                  <th scope="row" className="border-b border-slate-800/70 px-3 py-2.5 text-left font-normal">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectShare(share);
                      }}
                      className="flex items-center gap-2 text-left"
                    >
                      <Star
                        className={`h-3.5 w-3.5 shrink-0 ${
                          watched ? 'fill-amber-400 text-amber-400' : 'text-slate-600'
                        }`}
                        aria-hidden="true"
                      />
                        <span>
                          <span className="font-bold text-slate-100">{share.ticker}</span>
                          <span className="ml-2 hidden text-xs text-slate-400 md:inline">
                            {share.name}
                          </span>
                        </span>
                      </button>
                  </th>
                  {scope === 'GLOBAL' && (
                    <td data-label="Country" className="border-b border-slate-800/70 px-3 py-2.5 text-xs text-slate-300">
                      {share.country} <span className="text-[10px] text-slate-500">({share.exchange})</span>
                    </td>
                  )}
                  <td data-label="Sector" className="border-b border-slate-800/70 px-3 py-2.5 text-xs text-slate-300">
                    {share.sector}
                  </td>
                  <td
                    data-label="Price"
                    data-value={share.price}
                    className="font-mono-num border-b border-slate-800/70 px-3 py-2.5 text-right font-medium text-slate-100"
                  >
                    {formatPrice(share.price, share.currency)}
                  </td>
                  <td
                    data-label={`${colorPeriod.toUpperCase()} %`}
                    data-value={chg.pct}
                    className={`font-mono-num border-b border-slate-800/70 px-3 py-2.5 text-right font-semibold ${getChangeTextClass(
                      chg.pct,
                      colorBlindSafe
                    )}`}
                  >
                    <span aria-hidden="true" className="mr-1 text-[10px]">
                      {arrow}
                    </span>
                    {formatSignedPct(chg.pct)}
                  </td>
                  <td
                    data-label="Gap %"
                    data-value={computeGapPct(share)}
                    className={`font-mono-num border-b border-slate-800/70 px-3 py-2.5 text-right text-xs ${getChangeTextClass(
                      computeGapPct(share),
                      colorBlindSafe
                    )}`}
                  >
                    {formatSignedPct(computeGapPct(share))}
                  </td>
                  <td
                    data-label="RVOL"
                    data-value={computeRvol(share)}
                    className={`font-mono-num border-b border-slate-800/70 px-3 py-2.5 text-right text-xs ${
                      computeRvol(share) >= 1.2 ? 'font-semibold text-amber-300' : 'text-slate-300'
                    }`}
                  >
                    {computeRvol(share).toFixed(2)}x
                  </td>
                  <td
                    data-label="Volume"
                    data-value={share.volume}
                    className="font-mono-num border-b border-slate-800/70 px-3 py-2.5 text-right text-slate-300"
                  >
                    {formatCompactNumber(share.volume)}
                  </td>
                  <td
                    data-label="Traded Value"
                    data-value={scope === 'GLOBAL' ? share.tradedValueUsdApprox : share.tradedValue}
                    className="font-mono-num border-b border-slate-800/70 px-3 py-2.5 text-right text-slate-300"
                  >
                    {formatCompactMoney(share.tradedValue, share.currency)}
                  </td>
                  <td
                    data-label="Market Cap"
                    data-value={scope === 'GLOBAL' ? share.marketCapUsdApprox : share.marketCap}
                    className="font-mono-num border-b border-slate-800/70 px-3 py-2.5 text-right text-slate-300"
                  >
                    {formatCompactMoney(share.marketCap, share.currency)}
                  </td>
                  <td
                    data-label="30D Vol"
                    data-value={share.volatility30dPct}
                    className="font-mono-num border-b border-slate-800/70 px-3 py-2.5 text-right text-xs text-slate-400"
                  >
                    {share.volatility30dPct.toFixed(1)}%
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
