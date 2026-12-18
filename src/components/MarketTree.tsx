import { ChevronRight, Layers, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ColorPeriod,
  ExchangeConfig,
  GroupByOption,
  MarketScopeId,
  ShareRecord,
  SizeMetric,
} from '@shared/types';
import { computeGapPct, computeRvol } from '../utils/analytics';
import {
  formatCompactMoney,
  formatCompactNumber,
  formatPrice,
  formatSignedPct,
  getChangeTextClass,
  getChangeTileColors,
} from '../utils/format';
import { layoutGroupedTreemap, type TreemapGroup, type TreemapNode } from '../utils/treemap';

interface MarketTreeProps {
  scope: MarketScopeId;
  shares: ShareRecord[];
  exchange: ExchangeConfig;
  sizeMetric: SizeMetric;
  colorPeriod: ColorPeriod;
  groupBy: GroupByOption;
  zoomedGroup: string | null;
  onZoomGroup: (group: string | null) => void;
  selectedSymbol: string | null;
  onSelectShare: (share: ShareRecord) => void;
  colorBlindSafe: boolean;
  guidedMode: boolean;
  watchlistSymbols: Set<string>;
}

function getMetricValue(share: ShareRecord, metric: SizeMetric, scope: MarketScopeId): number {
  if (metric === 'marketCap') {
    return Math.max(1, scope === 'GLOBAL' ? share.marketCapUsdApprox : share.marketCap);
  }
  if (metric === 'tradedValue') {
    return Math.max(1, scope === 'GLOBAL' ? share.tradedValueUsdApprox : share.tradedValue);
  }
  return Math.max(1, share.volume);
}

function formatMetricValue(share: ShareRecord, metric: SizeMetric): string {
  if (metric === 'marketCap') return formatCompactMoney(share.marketCap, share.currency);
  if (metric === 'tradedValue') return formatCompactMoney(share.tradedValue, share.currency);
  return `${formatCompactNumber(share.volume)} sh`;
}

export function MarketTree({
  scope,
  shares,
  exchange,
  sizeMetric,
  colorPeriod,
  groupBy,
  zoomedGroup,
  onZoomGroup,
  selectedSymbol,
  onSelectShare,
  colorBlindSafe,
  guidedMode,
  watchlistSymbols,
}: MarketTreeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [bounds, setBounds] = useState({ width: 920, height: 540 });
  const [hoveredNode, setHoveredNode] = useState<TreemapNode<ShareRecord> | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.floor(entry.contentRect.width));
        const h = w < 640 ? 440 : Math.max(480, Math.min(620, Math.floor(w * 0.56)));
        setBounds({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const groupedInput = useMemo(() => {
    const map = new Map<string, ShareRecord[]>();
    for (const share of shares) {
      let keys: string[];
      if (groupBy === 'country') keys = [share.country];
      else if (groupBy === 'sector') keys = [share.sector];
      else if (groupBy === 'industry') keys = [share.industry];
      else {
        const nonAll = share.indices.filter((i) => !i.startsWith('All '));
        keys = nonAll.length > 0 ? [nonAll[0]] : [share.indices[0] ?? 'Other'];
      }
      for (const key of keys) {
        const arr = map.get(key) ?? [];
        arr.push(share);
        map.set(key, arr);
      }
    }

    const groups = Array.from(map.entries()).map(([name, list]) => ({
      name,
      items: list.map((s) => ({
        id: s.symbol,
        value: getMetricValue(s, sizeMetric, scope),
        data: s,
      })),
    }));

    if (zoomedGroup) {
      return groups.filter((g) => g.name === zoomedGroup);
    }
    return groups;
  }, [shares, groupBy, sizeMetric, zoomedGroup, scope]);

  const groupStats = useMemo(() => {
    const map = new Map<string, { weightedSum: number; capSum: number }>();
    for (const s of shares) {
      let key: string;
      if (groupBy === 'country') key = s.country;
      else if (groupBy === 'sector') key = s.sector;
      else if (groupBy === 'industry') key = s.industry;
      else {
        const nonAll = s.indices.filter((i) => !i.startsWith('All '));
        key = nonAll[0] ?? s.indices[0] ?? 'Other';
      }
      const entry = map.get(key) ?? { weightedSum: 0, capSum: 0 };
      const w = Math.max(1, s.marketCapUsdApprox || s.marketCap);
      entry.weightedSum += s.changes[colorPeriod].pct * w;
      entry.capSum += w;
      map.set(key, entry);
    }
    return Array.from(map.entries())
      .map(([name, agg]) => ({
        name,
        avgPct: Number((agg.weightedSum / agg.capSum).toFixed(2)),
      }))
      .sort((a, b) => b.avgPct - a.avgPct);
  }, [shares, groupBy, colorPeriod]);

  const layoutGroups: TreemapGroup<ShareRecord>[] = useMemo(() => {
    return layoutGroupedTreemap(
      groupedInput,
      { x: 0, y: 0, width: bounds.width, height: bounds.height },
      24,
      5
    );
  }, [groupedInput, bounds]);

  const legendStops = colorBlindSafe
    ? [
        { label: '≤ -3%', color: '#c2410c', symbol: '▼' },
        { label: '-1.5%', color: '#9a3412', symbol: '▼' },
        { label: '0%', color: '#1f2937', symbol: '▬' },
        { label: '+1.5%', color: '#075985', symbol: '▲' },
        { label: '≥ +3%', color: '#0369a1', symbol: '▲' },
      ]
    : [
        { label: '≤ -3%', color: '#be123c', symbol: '▼' },
        { label: '-1.5%', color: '#9f1239', symbol: '▼' },
        { label: '0%', color: '#131d2e', symbol: '▬' },
        { label: '+1.5%', color: '#065f46', symbol: '▲' },
        { label: '≥ +3%', color: '#057a55', symbol: '▲' },
      ];

  return (
    <section aria-label="Interactive Market Tree" className="flex flex-col gap-3">
      {/* Breadcrumb + Legend + Sector Quick-Jump */}
      <div className="terminal-panel flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2">
        <nav aria-label="Market tree drill-down breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => onZoomGroup(null)}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 font-medium transition ${
              zoomedGroup === null
                ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{exchange.shortName}</span>
          </button>
          {zoomedGroup && (
            <>
              <ChevronRight className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <span className="inline-flex items-center gap-1.5 rounded bg-slate-800 px-2 py-1 font-semibold text-slate-100">
                <span>{zoomedGroup}</span>
                <button
                  type="button"
                  onClick={() => onZoomGroup(null)}
                  className="ml-1 rounded p-0.5 text-slate-400 hover:bg-slate-700 hover:text-white"
                  aria-label="Zoom out to full market"
                >
                  <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </span>
            </>
          )}
          {guidedMode && !zoomedGroup && (
            <span className="ml-1 hidden text-slate-400 sm:inline">
              Tip: Click a sector header to zoom in, or click any tile to research the share.
            </span>
          )}
        </nav>

        {/* Accessible Color + Symbol Legend */}
        <div className="flex items-center gap-1.5 text-[11px]" role="img" aria-label="Heatmap color and direction legend">
          <span className="mr-1 hidden text-slate-400 sm:inline">Performance ({colorPeriod.toUpperCase()}):</span>
          {legendStops.map((stop) => (
            <span
              key={stop.label}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono-num font-medium text-slate-100"
              style={{ backgroundColor: stop.color }}
            >
              <span aria-hidden="true" className="text-[9px]">
                {stop.symbol}
              </span>
              <span>{stop.label}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Sector Rotation & Quick-Jump Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1" role="region" aria-label="Sector rotation and quick navigation">
        <button
          type="button"
          onClick={() => onZoomGroup(null)}
          className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition ${
            zoomedGroup === null
              ? 'hud-pill-active'
              : 'border border-cyan-500/15 bg-[#08101f] text-slate-300 hover:border-cyan-400/40 hover:bg-[#0e1a30]'
          }`}
        >
          All ({shares.length})
        </button>
        {groupStats.map((g) => (
          <button
            key={g.name}
            type="button"
            onClick={() => onZoomGroup(zoomedGroup === g.name ? null : g.name)}
            aria-pressed={zoomedGroup === g.name}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              zoomedGroup === g.name
                ? 'hud-pill-active'
                : 'border border-cyan-500/15 bg-[#08101f] text-slate-300 hover:border-cyan-400/40 hover:bg-[#0e1a30]'
            }`}
          >
            <span>{g.name}</span>
            <span
              className={`font-mono-num text-[11px] font-semibold ${
                zoomedGroup === g.name ? 'text-white' : getChangeTextClass(g.avgPct, colorBlindSafe)
              }`}
            >
              {formatSignedPct(g.avgPct)}
            </span>
          </button>
        ))}
      </div>

      {/* Zero-Occlusion Live Tile Inspector Bar */}
      <div
        role="status"
        aria-live="off"
        className="terminal-panel flex min-h-[34px] flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs"
      >
        {hoveredNode ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-white">{hoveredNode.data.ticker}</span>
              <span className="text-slate-300">{hoveredNode.data.name}</span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                {hoveredNode.data.sector}
              </span>
            </div>
            <div className="font-mono-num flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
              <span className="font-semibold text-white">
                {formatPrice(hoveredNode.data.price, hoveredNode.data.currency)}
              </span>
              <span className={`font-semibold ${getChangeTextClass(hoveredNode.data.changes[colorPeriod].pct, colorBlindSafe)}`}>
                {colorPeriod.toUpperCase()}: {formatSignedPct(hoveredNode.data.changes[colorPeriod].pct)}
              </span>
              <span>Gap: {formatSignedPct(computeGapPct(hoveredNode.data))}</span>
              <span>RVOL: {computeRvol(hoveredNode.data).toFixed(2)}x</span>
              <span>Vol: {formatCompactNumber(hoveredNode.data.volume)}</span>
              <span>MCap: {formatCompactMoney(hoveredNode.data.marketCap, hoveredNode.data.currency)}</span>
            </div>
          </>
        ) : (
          <span className="text-[11px] text-slate-400">
            Hover or focus any tile for live Price, Gap %, RVOL, Volume, and Market Cap without obscuring the tree.
          </span>
        )}
      </div>

      {/* Interactive Treemap Canvas Container */}
      <div
        ref={containerRef}
        className="hud-grid-bg relative w-full overflow-hidden rounded-xl border border-cyan-500/25 shadow-[0_0_35px_-18px_rgba(34,211,238,0.4)]"
        style={{ height: `${bounds.height}px` }}
        onMouseLeave={() => setHoveredNode(null)}
      >
        {layoutGroups.map((group) => {
          const canShowHeader = group.width > 56 && group.height > 44;
          return (
            <div
              key={group.name}
              className="absolute overflow-hidden rounded-md border border-cyan-500/20 bg-[#091120]/90"
              style={{
                left: `${group.x}px`,
                top: `${group.y}px`,
                width: `${group.width}px`,
                height: `${group.height}px`,
              }}
            >
              {canShowHeader && (
                <button
                  type="button"
                  onClick={() => onZoomGroup(zoomedGroup === group.name ? null : group.name)}
                  className="flex h-[24px] w-full items-center justify-between border-b border-slate-800 bg-[#151d29] px-2 text-left text-[11px] font-semibold tracking-wide text-slate-200 transition hover:bg-slate-800"
                  aria-label={
                    zoomedGroup === group.name
                      ? `Zoom out from ${group.name}`
                      : `Zoom into ${group.name} sector (${group.items.length} shares)`
                  }
                >
                  <span className="truncate">{group.name}</span>
                  <span className="ml-1 inline-flex shrink-0 items-center gap-0.5 text-[10px] font-normal text-slate-400">
                    {zoomedGroup === group.name ? (
                      <ZoomOut className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <ZoomIn className="h-3 w-3" aria-hidden="true" />
                    )}
                  </span>
                </button>
              )}

              {group.items.map((node) => {
                const share = node.data;
                const chg = share.changes[colorPeriod];
                const palette = getChangeTileColors(chg.pct, colorBlindSafe);
                const isSelected = selectedSymbol === share.symbol;
                const isWatched = watchlistSymbols.has(share.symbol);
                const relX = node.x - group.x;
                const relY = node.y - group.y;
                const w = node.width;
                const h = node.height;
                const showTicker = w > 38 && h > 24;
                const showPct = w > 48 && h > 38;
                const showName = w > 110 && h > 68;
                const showPrice = w > 92 && h > 56;

                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => onSelectShare(share)}
                    onMouseEnter={() => setHoveredNode(node)}
                    onFocus={() => setHoveredNode(node)}
                    aria-label={`${share.ticker} ${share.name} (${share.country}), price ${formatPrice(share.price, share.currency)}, ${colorPeriod} change ${formatSignedPct(chg.pct)}, ${sizeMetric} ${formatMetricValue(share, sizeMetric)}`}
                    className={`group absolute flex flex-col items-center justify-center overflow-hidden p-1 text-center transition-[filter,transform] hover:z-10 hover:brightness-110 focus-visible:z-20 ${
                      isSelected ? 'z-20 ring-2 ring-white ring-inset' : ''
                    }`}
                    style={{
                      left: `${relX}px`,
                      top: `${relY}px`,
                      width: `${Math.max(1, w - 1)}px`,
                      height: `${Math.max(1, h - 1)}px`,
                      backgroundColor: palette.bg,
                      border: `1px solid ${isSelected ? '#ffffff' : palette.border}`,
                      color: palette.text,
                    }}
                  >
                    {isWatched && w > 28 && h > 24 && (
                      <span
                        className="absolute right-1 top-0.5 text-[10px] text-amber-300"
                        aria-hidden="true"
                      >
                        ★
                      </span>
                    )}

                    {showTicker && (
                      <span
                        className="max-w-full truncate font-bold leading-tight tracking-tight"
                        style={{
                          fontSize: w > 120 && h > 80 ? '15px' : w > 72 ? '12px' : '10px',
                        }}
                      >
                        {share.ticker}
                      </span>
                    )}

                    {showName && (
                      <span className="mt-0.5 max-w-full truncate px-1 text-[10px] opacity-85">
                        {share.name}
                      </span>
                    )}

                    {showPct && (
                      <span
                        className="font-mono-num mt-0.5 inline-flex items-center gap-0.5 rounded px-1 py-0.5 font-semibold leading-none"
                        style={{
                          backgroundColor: palette.badgeBg,
                          fontSize: w > 110 && h > 72 ? '12px' : '10px',
                        }}
                      >
                        <span aria-hidden="true" className="text-[9px]">
                          {palette.directionSymbol}
                        </span>
                        <span>{formatSignedPct(chg.pct)}</span>
                      </span>
                    )}

                    {showPrice && (
                      <span className="font-mono-num mt-1 text-[10px] opacity-90">
                        {formatPrice(share.price, share.currency)} · {formatMetricValue(share, sizeMetric)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}

      </div>
    </section>
  );
}
