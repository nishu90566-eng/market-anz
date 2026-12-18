import { ArrowDown, GitFork, Info, Maximize2, Minimize2, ShieldAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  ColorPeriod,
  ExchangeConfig,
  FeedHealthSnapshot,
  MarketScopeId,
  ShareRecord,
  SizeMetric,
} from '@shared/types';
import { computeRvol } from '../utils/analytics';
import {
  formatCompactMoney,
  formatCompactNumber,
  formatPrice,
  formatSignedPct,
  getChangeTileColors,
} from '../utils/format';

interface HierarchyTreeProps {
  scope: MarketScopeId;
  shares: ShareRecord[];
  exchange: ExchangeConfig;
  health: FeedHealthSnapshot;
  sizeMetric: SizeMetric;
  colorPeriod: ColorPeriod;
  selectedSymbol: string | null;
  onSelectShare: (share: ShareRecord) => void;
  colorBlindSafe: boolean;
  focusOnly: boolean;
  onToggleFocusOnly: () => void;
}

type TreeStructureMode = 'direction_flow' | 'sector_tree' | 'order_flow';

function metricValue(share: ShareRecord, metric: SizeMetric, scope: MarketScopeId): number {
  if (metric === 'marketCap') return scope === 'GLOBAL' ? share.marketCapUsdApprox : share.marketCap;
  if (metric === 'tradedValue') return scope === 'GLOBAL' ? share.tradedValueUsdApprox : share.tradedValue;
  return share.volume;
}

function formatMetric(share: ShareRecord, metric: SizeMetric): string {
  if (metric === 'marketCap') return formatCompactMoney(share.marketCap, share.currency);
  if (metric === 'tradedValue') return formatCompactMoney(share.tradedValue, share.currency);
  return `${formatCompactNumber(share.volume)} sh`;
}

export function HierarchyTree({
  scope,
  shares,
  exchange,
  health,
  sizeMetric,
  colorPeriod,
  selectedSymbol,
  onSelectShare,
  colorBlindSafe,
  focusOnly,
  onToggleFocusOnly,
}: HierarchyTreeProps) {
  const [treeMode, setTreeMode] = useState<TreeStructureMode>('direction_flow');

  const metricLabel =
    sizeMetric === 'marketCap'
      ? 'Market Cap'
      : sizeMetric === 'tradedValue'
        ? 'Traded Value'
        : 'Volume';

  // Split shares into Advancing (Up) and Declining (Down), each sorted largest -> smallest
  const directionTree = useMemo(() => {
    const sorted = [...shares].sort(
      (a, b) => metricValue(b, sizeMetric, scope) - metricValue(a, sizeMetric, scope)
    );
    const up = sorted.filter((s) => s.changes[colorPeriod].pct >= 0);
    const down = sorted.filter((s) => s.changes[colorPeriod].pct < 0);

    return {
      upTier1: up.slice(0, 2), // Big boxes (Tier 1)
      upTier2: up.slice(2, 5), // Medium boxes (Internal Nodes)
      upTier3: up.slice(5, 10), // Small boxes (Leaf Nodes)
      downTier1: down.slice(0, 2), // Big boxes (Tier 1)
      downTier2: down.slice(2, 5), // Medium boxes (Internal Nodes)
      downTier3: down.slice(5, 10), // Small boxes (Leaf Nodes)
      totalUp: up.length,
      totalDown: down.length,
    };
  }, [shares, sizeMetric, colorPeriod, scope]);

  // Sector / Country Hierarchy Tree (Root -> Top Sectors/Countries -> Top Shares big-to-small)
  const sectorTree = useMemo(() => {
    const map = new Map<string, ShareRecord[]>();
    for (const s of shares) {
      const key = scope === 'GLOBAL' ? s.country : s.sector;
      const list = map.get(key) ?? [];
      list.push(s);
      map.set(key, list);
    }
    return Array.from(map.entries())
      .map(([sector, items]) => {
        const sorted = [...items].sort(
          (a, b) => metricValue(b, sizeMetric, scope) - metricValue(a, sizeMetric, scope)
        );
        const total = sorted.reduce((acc, item) => acc + metricValue(item, sizeMetric, scope), 0);
        return { sector, total, shares: sorted };
      })
      .sort((a, b) => b.total - a.total)
      .slice(0, 4);
  }, [shares, sizeMetric, scope]);

  const renderShareBox = (
    share: ShareRecord,
    tier: 'big' | 'medium' | 'small',
    extraRoleLabel?: string
  ) => {
    const chg = share.changes[colorPeriod];
    const palette = getChangeTileColors(chg.pct, colorBlindSafe);
    const isSelected = selectedSymbol === share.symbol;

    const sizeClasses =
      tier === 'big'
        ? 'min-w-[168px] sm:min-w-[190px] px-4 py-3 text-sm shadow-lg'
        : tier === 'medium'
          ? 'min-w-[132px] sm:min-w-[144px] px-3 py-2 text-xs'
          : 'min-w-[102px] sm:min-w-[112px] px-2 py-1.5 text-[11px]';

    return (
      <button
        key={share.symbol}
        type="button"
        onClick={() => onSelectShare(share)}
        aria-label={`${share.ticker} ${share.name}, ${metricLabel} ${formatMetric(
          share,
          sizeMetric
        )}, ${colorPeriod} change ${formatSignedPct(chg.pct)}`}
        className={`group relative flex flex-col items-center rounded-lg border text-center transition hover:brightness-110 ${sizeClasses} ${
          isSelected ? 'ring-2 ring-white' : ''
        }`}
        style={{
          backgroundColor: palette.bg,
          borderColor: isSelected ? '#ffffff' : palette.border,
          color: palette.text,
        }}
      >
        {extraRoleLabel && (
          <span className="mb-1 rounded bg-black/35 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider opacity-90">
            {extraRoleLabel}
          </span>
        )}
        <div className="flex w-full items-center justify-center gap-1.5 font-bold">
          <span className={tier === 'big' ? 'text-base' : tier === 'medium' ? 'text-xs' : 'text-[11px]'}>
            {share.ticker}
          </span>
          <span className="font-mono-num rounded px-1 py-0.5 text-[10px]" style={{ backgroundColor: palette.badgeBg }}>
            <span aria-hidden="true">{palette.directionSymbol}</span> {formatSignedPct(chg.pct)}
          </span>
        </div>
        {tier !== 'small' && (
          <span className="mt-0.5 max-w-[155px] truncate text-[10px] opacity-85">{share.name}</span>
        )}
        <div className="font-mono-num mt-1 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 border-t border-white/15 pt-1 text-[10px] font-semibold">
          <span>{formatPrice(share.price, share.currency)}</span>
          <span className="opacity-70">·</span>
          <span>{formatCompactNumber(share.volume)} sh</span>
          {tier !== 'small' && (
            <>
              <span className="opacity-70">·</span>
              <span>{computeRvol(share).toFixed(2)}x RVOL</span>
            </>
          )}
        </div>
        {tier === 'big' && (
          <div className="font-mono-num mt-0.5 flex items-center gap-1.5 text-[10px] opacity-85">
            <span>Turnover: {formatCompactMoney(share.tradedValue, share.currency)}</span>
            {share.tradeCount !== null && <span>· {formatCompactNumber(share.tradeCount)} trades</span>}
          </div>
        )}
        {share.buyerCount !== null && share.sellerCount !== null && tier !== 'small' && (
          <div className="font-mono-num mt-0.5 rounded bg-black/30 px-1.5 py-0.5 text-[9px] text-slate-100">
            Buyers: {formatCompactNumber(share.buyerCount)} · Sellers: {formatCompactNumber(share.sellerCount)}
          </div>
        )}
      </button>
    );
  };

  return (
    <section
      aria-label="Hierarchical Share Tree Structure"
      className="hud-grid-bg flex flex-col gap-3 rounded-xl border border-cyan-500/25 p-3 sm:p-4 shadow-[0_0_35px_-16px_rgba(34,211,238,0.35)]"
    >
      {/* Top Bar Inside Tree */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
            <GitFork className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <span>Share Hierarchy Tree</span>
          </div>

          <div
            role="tablist"
            aria-label="Tree structure mode"
            className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#11161f] p-0.5 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={treeMode === 'direction_flow'}
              onClick={() => setTreeMode('direction_flow')}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                treeMode === 'direction_flow'
                  ? 'hud-pill-active'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              Advancing vs Declining (Big → Small)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={treeMode === 'sector_tree'}
              onClick={() => setTreeMode('sector_tree')}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                treeMode === 'sector_tree'
                  ? 'hud-pill-active'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              Sector Tree (Root → Leaf)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={treeMode === 'order_flow'}
              onClick={() => setTreeMode('order_flow')}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                treeMode === 'order_flow'
                  ? 'hud-pill-active'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              True Buy / Sell Flow
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleFocusOnly}
          aria-pressed={focusOnly}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
            focusOnly
              ? 'border-sky-500/50 bg-sky-500/20 text-sky-200'
              : 'border-slate-700 bg-[#11161f] text-slate-300 hover:bg-slate-800'
          }`}
        >
          {focusOnly ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          <span>{focusOnly ? 'Show Full Dashboard' : 'Tree-Only View'}</span>
        </button>
      </div>

      {/* Honest Data Disclosure */}
      {treeMode !== 'order_flow' ? (
        <div className="flex items-start gap-2 rounded-lg border border-slate-800/80 bg-[#0d1219] px-3 py-2 text-[11px] text-slate-300">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
          <p>
            {treeMode === 'direction_flow' ? (
              <>
                <strong>Tree Structure:</strong> Largest boxes at the top show the highest{' '}
                <strong>{metricLabel}</strong> shares; boxes shrink progressively down to internal and leaf nodes.
                Each box shows price, <strong>shares traded</strong>, and <strong>trades executed</strong>.{' '}
                <span className="text-amber-300">
                  Individual buyer counts &amp; buy-vs-sell split are unavailable without a licensed order-flow feed
                  (never inferred from price or volume).
                </span>
              </>
            ) : (
              <>
                <strong>Sector Hierarchy:</strong> Root ({exchange.shortName}) branches into top Sectors by{' '}
                <strong>{metricLabel}</strong>, tapering down to individual share leaf nodes (largest to smallest).
              </>
            )}{' '}
            <span className="text-slate-400">
              Source: {health.isDemo ? 'Demo Reference Feed (Sample Data — Not Live)' : health.providerName}.
            </span>
          </p>
        </div>
      ) : null}

      {/* Tree Body */}
      {treeMode === 'order_flow' ? (
        <div className="flex min-h-[340px] flex-col items-center justify-center gap-3 rounded-xl border border-slate-800 bg-[#0b0f14] p-8 text-center">
          <ShieldAlert className="h-10 w-10 text-amber-400" aria-hidden="true" />
          <h2 className="text-base font-bold text-white">
            True "Most Purchased vs. Most Sold" Order-Flow Tree — Unavailable
          </h2>
          <p className="max-w-lg text-xs leading-relaxed text-slate-300">
            Determining whether shares were aggressor-purchased (lift ask) or aggressor-sold (hit bid) requires a licensed
            tick-level trade-classification or broker order-flow imbalance feed. The active provider (
            <strong>{health.providerName}</strong>) does not supply buy-vs-sell order-flow data, and this app never infers
            buying or selling pressure from price direction or total volume alone.
          </p>
          <button
            type="button"
            onClick={() => setTreeMode('direction_flow')}
            className="mt-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
          >
            View Advancing vs. Declining Volume Tree Instead
          </button>
        </div>
      ) : treeMode === 'direction_flow' ? (
        <div className="overflow-x-auto pb-2">
          <div className="mx-auto flex min-w-[780px] max-w-[1320px] flex-col items-center gap-3 py-2">
            {/* LEVEL 0: ROOT NODE (Split two-cell B+ style root box) */}
            <div className="flex flex-col items-center">
              <span className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Root Node · {exchange.shortName} ({metricLabel})
              </span>
              <div className="grid grid-cols-2 overflow-hidden rounded-lg border-2 border-emerald-400/70 bg-[#142a1e] shadow-xl">
                <div className="border-r border-emerald-400/40 px-4 py-2 text-center">
                  <div className="text-[10px] font-semibold uppercase text-emerald-300">
                    ▲ Advancing Leaders ({directionTree.totalUp})
                  </div>
                  <div className="font-mono-num text-sm font-bold text-white">
                    {directionTree.upTier1[0]?.ticker ?? '—'} ·{' '}
                    {directionTree.upTier1[0]
                      ? formatMetric(directionTree.upTier1[0], sizeMetric)
                      : '—'}
                  </div>
                </div>
                <div className="bg-[#2c1518] px-4 py-2 text-center">
                  <div className="text-[10px] font-semibold uppercase text-rose-300">
                    ▼ Declining Leaders ({directionTree.totalDown})
                  </div>
                  <div className="font-mono-num text-sm font-bold text-white">
                    {directionTree.downTier1[0]?.ticker ?? '—'} ·{' '}
                    {directionTree.downTier1[0]
                      ? formatMetric(directionTree.downTier1[0], sizeMetric)
                      : '—'}
                  </div>
                </div>
              </div>
            </div>

            {/* Connector SVG Arrows from Root to Left & Right Branches */}
            <svg viewBox="0 0 800 54" className="h-12 w-full max-w-[820px]" aria-hidden="true">
              <defs>
                <marker id="arrowHead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                  <path d="M0,1 L7,4 L0,7 Z" fill="#94a3b8" />
                </marker>
              </defs>
              <line x1="360" y1="4" x2="195" y2="48" stroke="#94a3b8" strokeWidth="2" markerEnd="url(#arrowHead)" />
              <line x1="440" y1="4" x2="605" y2="48" stroke="#94a3b8" strokeWidth="2" markerEnd="url(#arrowHead)" />
            </svg>

            {/* TWO MAIN BRANCHES SIDE BY SIDE */}
            <div className="grid w-full grid-cols-2 gap-6">
              {/* LEFT BRANCH: ADVANCING LEADERS (BIG -> MEDIUM -> SMALL) */}
              <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-800/80 bg-[#0b1118] p-3">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  Advancing Volume Branch (Big → Small)
                </span>

                {/* Tier 1: Big Boxes */}
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {directionTree.upTier1.length > 0 ? (
                    directionTree.upTier1.map((s, idx) =>
                      renderShareBox(s, 'big', idx === 0 ? 'Biggest #1' : 'Big #2')
                    )
                  ) : (
                    <span className="text-xs text-slate-500">No advancing shares in filter</span>
                  )}
                </div>

                {directionTree.upTier2.length > 0 && (
                  <>
                    <div className="flex items-center gap-16 text-slate-400" aria-hidden="true">
                      <ArrowDown className="h-5 w-5" />
                      <ArrowDown className="h-5 w-5" />
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Internal Nodes (Medium Boxes)
                    </span>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {directionTree.upTier2.map((s) => renderShareBox(s, 'medium'))}
                    </div>
                  </>
                )}

                {directionTree.upTier3.length > 0 && (
                  <>
                    <div className="flex items-center gap-12 text-slate-500" aria-hidden="true">
                      <ArrowDown className="h-4 w-4" />
                      <ArrowDown className="h-4 w-4" />
                      <ArrowDown className="h-4 w-4" />
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Leaf Nodes (Smaller Boxes · Linked ↔)
                    </span>
                    <div className="flex flex-wrap items-center justify-center gap-1">
                      {directionTree.upTier3.map((s, i) => (
                        <div key={s.symbol} className="flex items-center gap-1">
                          {renderShareBox(s, 'small')}
                          {i < directionTree.upTier3.length - 1 && (
                            <span className="text-xs text-slate-500" aria-hidden="true">
                              ↔
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>

              {/* RIGHT BRANCH: DECLINING LEADERS (BIG -> MEDIUM -> SMALL) */}
              <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-800/80 bg-[#120c10] p-3">
                <span className="text-xs font-bold uppercase tracking-wider text-rose-300">
                  Declining Volume Branch (Big → Small)
                </span>

                {/* Tier 1: Big Boxes */}
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {directionTree.downTier1.length > 0 ? (
                    directionTree.downTier1.map((s, idx) =>
                      renderShareBox(s, 'big', idx === 0 ? 'Biggest #1' : 'Big #2')
                    )
                  ) : (
                    <span className="text-xs text-slate-500">No declining shares in filter</span>
                  )}
                </div>

                {directionTree.downTier2.length > 0 && (
                  <>
                    <div className="flex items-center gap-16 text-slate-400" aria-hidden="true">
                      <ArrowDown className="h-5 w-5" />
                      <ArrowDown className="h-5 w-5" />
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Internal Nodes (Medium Boxes)
                    </span>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {directionTree.downTier2.map((s) => renderShareBox(s, 'medium'))}
                    </div>
                  </>
                )}

                {directionTree.downTier3.length > 0 && (
                  <>
                    <div className="flex items-center gap-12 text-slate-500" aria-hidden="true">
                      <ArrowDown className="h-4 w-4" />
                      <ArrowDown className="h-4 w-4" />
                      <ArrowDown className="h-4 w-4" />
                    </div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Leaf Nodes (Smaller Boxes · Linked ↔)
                    </span>
                    <div className="flex flex-wrap items-center justify-center gap-1">
                      {directionTree.downTier3.map((s, i) => (
                        <div key={s.symbol} className="flex items-center gap-1">
                          {renderShareBox(s, 'small')}
                          {i < directionTree.downTier3.length - 1 && (
                            <span className="text-xs text-slate-500" aria-hidden="true">
                              ↔
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* SECTOR HIERARCHY TREE: Root -> Sector Internal Nodes -> Share Leaf Nodes (Big -> Small) */
        <div className="overflow-x-auto pb-2">
          <div className="mx-auto flex min-w-[820px] max-w-[1360px] flex-col items-center gap-3 py-2">
            {/* Root Node */}
            <div className="flex flex-col items-center">
              <span className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Root Node
              </span>
              <div className="rounded-lg border-2 border-sky-400/70 bg-sky-950/60 px-5 py-2.5 text-center shadow-lg">
                <div className="text-sm font-bold text-white">{exchange.name}</div>
                <div className="font-mono-num text-[11px] text-sky-300">
                  {shares.length} Shares · Sized by {metricLabel}
                </div>
              </div>
            </div>

            {/* Arrows to Top Sectors */}
            <div className="grid w-full grid-cols-4 gap-3 text-center text-slate-400" aria-hidden="true">
              {sectorTree.map((sec) => (
                <div key={sec.sector} className="flex justify-center">
                  <ArrowDown className="h-5 w-5" />
                </div>
              ))}
            </div>

            {/* Internal Sector Nodes + Leaf Share Nodes */}
            <div className="grid w-full grid-cols-4 gap-3">
              {sectorTree.map((sec) => (
                <div
                  key={sec.sector}
                  className="flex flex-col items-center gap-2 rounded-xl border border-slate-800 bg-[#0b1017] p-2.5"
                >
                  <div className="w-full rounded-md border border-emerald-500/40 bg-emerald-950/40 px-2.5 py-2 text-center">
                    <div className="text-[10px] uppercase tracking-wider text-emerald-300">
                      Sector Node
                    </div>
                    <div className="truncate text-xs font-bold text-white">{sec.sector}</div>
                    <div className="font-mono-num text-[10px] text-slate-300">
                      {sec.shares.length} shares
                    </div>
                  </div>

                  <ArrowDown className="h-4 w-4 text-slate-500" aria-hidden="true" />

                  <div className="flex w-full flex-col items-center gap-1.5">
                    {sec.shares.slice(0, 5).map((s, idx) =>
                      renderShareBox(s, idx === 0 ? 'big' : idx <= 2 ? 'medium' : 'small')
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
