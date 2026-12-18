import { describe, expect, it } from 'vitest';
import { EXCHANGES, getExchangeSessionStatus } from '../shared/markets';
import { DemoMarketProvider } from '../server/providers/demoProvider';
import { buildDemoPeriodSummary } from '../server/data/summary';
import { SecEdgarService } from '../server/services/secEdgarService';
import {
  computeDurabilityBreakdown,
  computeGapPct,
  computeRvol,
  DEFAULT_SCREENER_FILTERS,
  matchesScreener,
} from '../src/utils/analytics';
import { layoutGroupedTreemap, squarify } from '../src/utils/treemap';

describe('Squarified Treemap Layout', () => {
  it('fills bounding rectangle without overlapping or negative dimensions', () => {
    const nodes = squarify(
      [
        { id: 'A', value: 500, data: 'A' },
        { id: 'B', value: 300, data: 'B' },
        { id: 'C', value: 200, data: 'C' },
        { id: 'D', value: 100, data: 'D' },
      ],
      { x: 0, y: 0, width: 800, height: 400 }
    );

    expect(nodes).toHaveLength(4);
    const totalArea = nodes.reduce((acc, n) => acc + n.width * n.height, 0);
    expect(Math.round(totalArea)).toBe(800 * 400);
    for (const n of nodes) {
      expect(n.width).toBeGreaterThan(0);
      expect(n.height).toBeGreaterThan(0);
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeGreaterThanOrEqual(0);
    }
  });

  it('layouts grouped sectors cleanly', () => {
    const groups = layoutGroupedTreemap(
      [
        { name: 'Tech', items: [{ id: 'NVDA', value: 3000, data: 'NVDA' }, { id: 'AAPL', value: 3500, data: 'AAPL' }] },
        { name: 'Energy', items: [{ id: 'XOM', value: 500, data: 'XOM' }] },
      ],
      { x: 0, y: 0, width: 1000, height: 500 }
    );
    expect(groups).toHaveLength(2);
    expect(groups.reduce((s, g) => s + g.items.length, 0)).toBe(3);
  });
});

describe('Exchange Session & Timezone Logic', () => {
  it('detects US market open during NY regular trading hours', () => {
    // Wednesday Dec 16, 2026 at 11:00 EST (16:00 UTC)
    const wednesdayOpen = new Date('2026-12-16T16:00:00Z');
    const status = getExchangeSessionStatus(EXCHANGES.US, wednesdayOpen);
    expect(status.state).toBe('open');
  });

  it('detects weekend market closed state', () => {
    const sunday = new Date('2026-12-20T16:00:00Z');
    const status = getExchangeSessionStatus(EXCHANGES.US, sunday);
    expect(status.state).toBe('closed');
    expect(status.nextTransitionLabel).toContain('weekend');
  });
});

describe('DemoMarketProvider Honesty & Capabilities', () => {
  it('explicitly labels demo data as simulated and never fabricates ratings or order flow', async () => {
    const provider = new DemoMarketProvider();
    const caps = provider.getCapabilities();
    expect(caps.isDemo).toBe(true);
    expect(caps.providesAnalystRatings).toBe(false);
    expect(caps.providesBuySellOrderFlow).toBe(false);

    const usShares = await provider.getShares('US');
    expect(usShares.length).toBeGreaterThan(20);
    expect(usShares.every((s) => s.isSimulated && s.dataStatus === 'demo' && s.analystRating === null)).toBe(true);

    const nseShares = await provider.getShares('NSE');
    expect(nseShares.every((s) => s.currency === 'INR')).toBe(true);

    const lseShares = await provider.getShares('LSE');
    expect(lseShares.every((s) => s.currency === 'GBP')).toBe(true);

    const tseShares = await provider.getShares('TSE');
    expect(tseShares.every((s) => s.currency === 'JPY')).toBe(true);
    expect(tseShares.every((s) => Number.isInteger(s.price))).toBe(true);

    const xetraShares = await provider.getShares('XETRA');
    expect(xetraShares.every((s) => s.currency === 'EUR')).toBe(true);

    const hkexShares = await provider.getShares('HKEX');
    expect(hkexShares.every((s) => s.currency === 'HKD')).toBe(true);

    const globalShares = await provider.getShares('GLOBAL');
    expect(globalShares.length).toBe(
      usShares.length +
        nseShares.length +
        lseShares.length +
        tseShares.length +
        xetraShares.length +
        hkexShares.length
    );
  });

  it('computes inspectable durability breakdown and supports screener filtering', async () => {
    const provider = new DemoMarketProvider();
    const shares = await provider.getShares('US');
    const msft = shares.find((s) => s.symbol === 'MSFT')!;
    const durability = computeDurabilityBreakdown(msft);
    expect(durability.available).toBe(true);
    expect(durability.inputs.length).toBe(4);
    expect(durability.compositeScore).toBeGreaterThan(50);

    expect(matchesScreener(msft, { ...DEFAULT_SCREENER_FILTERS, marketCapTier: 'mega' })).toBe(true);
    expect(matchesScreener(msft, { ...DEFAULT_SCREENER_FILTERS, maxPeRatio: 10 })).toBe(false);
  });

  it('computes RVOL, Gap %, and filters properly via minRvol', async () => {
    const provider = new DemoMarketProvider();
    const shares = await provider.getShares('US');
    const nvda = shares.find((s) => s.symbol === 'NVDA')!;
    const rvol = computeRvol(nvda);
    const gap = computeGapPct(nvda);

    expect(rvol).toBeGreaterThan(0);
    expect(typeof gap).toBe('number');
    expect(matchesScreener(nvda, { ...DEFAULT_SCREENER_FILTERS, minRvol: rvol - 0.05 })).toBe(true);
    expect(matchesScreener(nvda, { ...DEFAULT_SCREENER_FILTERS, minRvol: rvol + 5 })).toBe(false);
  });

  it('handles DemoProvider simulated fault states honestly', async () => {
    const provider = new DemoMarketProvider();
    provider.setSimulatedFault('rate_limited');
    expect(provider.getHealth().status).toBe('rate_limited');
    await expect(provider.getShares('US')).rejects.toThrow(/429/);

    provider.setSimulatedFault('disconnected');
    expect(provider.getHealth().status).toBe('disconnected');

    provider.setSimulatedFault('none');
    expect(provider.getHealth().status).toBe('demo');
    const restored = await provider.getShares('US');
    expect(restored.length).toBeGreaterThan(20);
  });

  it('builds day, month, and year summary rows clearly marked as simulated in Demo Mode', async () => {
    const provider = new DemoMarketProvider();
    const shares = await provider.getShares('US');
    const day = buildDemoPeriodSummary('US', shares, 'day');
    const month = buildDemoPeriodSummary('US', shares, 'month');
    const year = buildDemoPeriodSummary('US', shares, 'year');

    expect(day.isSimulated).toBe(true);
    expect(day.rows).toHaveLength(30);
    expect(month.rows).toHaveLength(12);
    expect(year.rows).toHaveLength(5);
    expect(day.rows[0].totalVolume).toBeGreaterThan(0);
  });

  it('merges official SEC EDGAR filing metrics into fundamentals cleanly', () => {
    const sec = new SecEdgarService();
    const merged = sec.mergeIntoFundamentals(
      {
        cik: '0000320193',
        entityName: 'Apple Inc.',
        form: '10-K',
        fiscalEndDate: '2026-09-26',
        filedDate: '2026-11-03',
        revenueUsd: 478834000000,
        revenuePrevUsd: 416000000000,
        netIncomeUsd: 112000000000,
        epsDilutedUsd: 7.45,
        stockholdersEquityUsd: 65000000000,
        longTermDebtUsd: 85000000000,
        source: 'SEC EDGAR XBRL (Official U.S. Filing)',
      },
      246.15,
      null
    );
    expect(merged.isReferenceSample).toBe(false);
    expect(merged.source).toBe('SEC EDGAR (10-K)');
    expect(merged.eps).toBe(7.45);
    expect(merged.peRatio).toBe(33);
    expect(merged.netMarginPct).toBeCloseTo(23.4, 1);
  });
});
