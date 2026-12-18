import type { FundamentalsSnapshot, SecFilingSnapshot } from '../../shared/types.js';

const SEC_USER_AGENT = 'MarketTreeGlobalTerminal/1.0 (independent-research@market-tree.local)';

interface XbrlEntry {
  start?: string;
  end?: string;
  val?: number;
  form?: string;
  filed?: string;
  fy?: number;
  fp?: string;
}

function isFullYear(e: XbrlEntry): boolean {
  if (e.fp === 'FY') return true;
  if (e.start && e.end) {
    const days = (new Date(e.end).getTime() - new Date(e.start).getTime()) / 86_400_000;
    return days >= 300;
  }
  return true;
}

interface CompanyFactsResponse {
  cik?: number;
  entityName?: string;
  facts?: {
    'us-gaap'?: Record<string, { units?: Record<string, XbrlEntry[]> }>;
  };
}

function pickAnnualSeries(
  usGaap: Record<string, { units?: Record<string, XbrlEntry[]> }> | undefined,
  tags: string[],
  unit: string
): XbrlEntry[] {
  if (!usGaap) return [];
  const combined: XbrlEntry[] = [];
  for (const tag of tags) {
    const arr = usGaap[tag]?.units?.[unit];
    if (!arr || arr.length === 0) continue;
    for (const e of arr) {
      if ((e.form === '10-K' || e.form === '10-K/A') && typeof e.val === 'number' && e.end && isFullYear(e)) {
        combined.push(e);
      }
    }
  }
  combined.sort((a, b) => (b.end || '').localeCompare(a.end || '') || (b.filed || '').localeCompare(a.filed || ''));

  const seenEnds = new Set<string>();
  const deduped: XbrlEntry[] = [];
  for (const item of combined) {
    const key = (item.end || '').slice(0, 7);
    if (!seenEnds.has(key)) {
      seenEnds.add(key);
      deduped.push(item);
    }
  }
  return deduped;
}

function pickLatestInstant(
  usGaap: Record<string, { units?: Record<string, XbrlEntry[]> }> | undefined,
  tags: string[],
  unit: string
): XbrlEntry | null {
  if (!usGaap) return null;
  const combined: XbrlEntry[] = [];
  for (const tag of tags) {
    const arr = usGaap[tag]?.units?.[unit];
    if (!arr || arr.length === 0) continue;
    for (const e of arr) {
      if ((e.form === '10-K' || e.form === '10-Q') && typeof e.val === 'number' && e.end) {
        combined.push(e);
      }
    }
  }
  combined.sort((a, b) => (b.end || '').localeCompare(a.end || '') || (b.filed || '').localeCompare(a.filed || ''));
  return combined[0] ?? null;
}

export class SecEdgarService {
  private tickerToCik = new Map<string, string>();
  private tickerMapLoadedAt = 0;
  private factsCache = new Map<string, { fetchedAt: number; filing: SecFilingSnapshot }>();
  private lastRequestMs = 0;

  private async throttledFetch(url: string): Promise<Response> {
    // Comply strictly with SEC Fair Access Policy (<= 10 req/sec; we cap at ~4 req/sec)
    const now = Date.now();
    const wait = Math.max(0, 260 - (now - this.lastRequestMs));
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.lastRequestMs = Date.now();
    return fetch(url, {
      headers: {
        'User-Agent': SEC_USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(7000),
    });
  }

  private async ensureTickerMap() {
    if (this.tickerToCik.size > 0 && Date.now() - this.tickerMapLoadedAt < 24 * 60 * 60_000) {
      return;
    }
    const res = await this.throttledFetch('https://www.sec.gov/files/company_tickers.json');
    if (!res.ok) return;
    const json = (await res.json()) as Record<string, { cik_str: number; ticker: string }>;
    for (const row of Object.values(json)) {
      if (!row?.ticker || !row?.cik_str) continue;
      const cik = String(row.cik_str).padStart(10, '0');
      this.tickerToCik.set(row.ticker.toUpperCase(), cik);
    }
    this.tickerMapLoadedAt = Date.now();
  }

  async getFilingFacts(symbol: string): Promise<SecFilingSnapshot | null> {
    const cached = this.factsCache.get(symbol);
    if (cached && Date.now() - cached.fetchedAt < 6 * 60 * 60_000) {
      return cached.filing;
    }

    try {
      await this.ensureTickerMap();
      const normalized = symbol.toUpperCase().replace('.', '-');
      const cik = this.tickerToCik.get(normalized) ?? this.tickerToCik.get(symbol.toUpperCase());
      if (!cik) return null;

      const res = await this.throttledFetch(
        `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`
      );
      if (!res.ok) return null;
      const data = (await res.json()) as CompanyFactsResponse;
      const gaap = data.facts?.['us-gaap'];
      if (!gaap) return null;

      const revs = pickAnnualSeries(
        gaap,
        [
          'RevenueFromContractWithCustomerExcludingAssessedTax',
          'Revenues',
          'SalesRevenueNet',
          'RevenueFromContractWithCustomerIncludingAssessedTax',
        ],
        'USD'
      );
      const netIncomes = pickAnnualSeries(gaap, ['NetIncomeLoss', 'ProfitLoss'], 'USD');
      const epsSeries = pickAnnualSeries(
        gaap,
        ['EarningsPerShareDiluted', 'EarningsPerShareBasic'],
        'USD/shares'
      );
      const equity = pickLatestInstant(
        gaap,
        ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'],
        'USD'
      );
      const debt = pickLatestInstant(
        gaap,
        ['LongTermDebtNoncurrent', 'LongTermDebt', 'DebtLongtermAndShorttermCombinedAmount'],
        'USD'
      );

      const latestRev = revs[0] ?? null;
      const prevRev = revs[1] ?? null;
      const latestNi = netIncomes[0] ?? null;
      const latestEps = epsSeries[0] ?? null;

      const anchor = latestRev ?? latestNi ?? equity;
      if (!anchor) return null;

      const filing: SecFilingSnapshot = {
        cik,
        entityName: data.entityName || symbol,
        form: anchor.form || '10-K',
        fiscalEndDate: anchor.end || '',
        filedDate: anchor.filed || '',
        revenueUsd: latestRev?.val ?? null,
        revenuePrevUsd: prevRev?.val ?? null,
        netIncomeUsd: latestNi?.val ?? null,
        epsDilutedUsd: latestEps?.val ?? null,
        stockholdersEquityUsd: equity?.val ?? null,
        longTermDebtUsd: debt?.val ?? null,
        source: 'SEC EDGAR XBRL (Official U.S. Filing)',
      };

      this.factsCache.set(symbol, { fetchedAt: Date.now(), filing });
      return filing;
    } catch {
      return null;
    }
  }

  mergeIntoFundamentals(
    filing: SecFilingSnapshot,
    currentPrice: number,
    existing: FundamentalsSnapshot | null
  ): FundamentalsSnapshot {
    const revGrowth =
      filing.revenueUsd && filing.revenuePrevUsd && filing.revenuePrevUsd > 0
        ? Number((((filing.revenueUsd - filing.revenuePrevUsd) / filing.revenuePrevUsd) * 100).toFixed(1))
        : existing?.revenueGrowthYoYPct ?? null;

    const netMargin =
      filing.netIncomeUsd !== null && filing.revenueUsd && filing.revenueUsd > 0
        ? Number(((filing.netIncomeUsd / filing.revenueUsd) * 100).toFixed(1))
        : existing?.netMarginPct ?? null;

    const debtToEquity =
      filing.longTermDebtUsd !== null && filing.stockholdersEquityUsd && filing.stockholdersEquityUsd > 0
        ? Number((filing.longTermDebtUsd / filing.stockholdersEquityUsd).toFixed(2))
        : existing?.debtToEquity ?? null;

    const eps = filing.epsDilutedUsd ?? existing?.eps ?? null;
    const peRatio =
      eps && eps > 0 && currentPrice > 0
        ? Number((currentPrice / eps).toFixed(1))
        : existing?.peRatio ?? null;

    return {
      peRatio,
      eps,
      dividendYieldPct: existing?.dividendYieldPct ?? null,
      week52High: existing?.week52High ?? null,
      week52Low: existing?.week52Low ?? null,
      beta: existing?.beta ?? null,
      netMarginPct: netMargin,
      debtToEquity,
      revenueGrowthYoYPct: revGrowth,
      source: `SEC EDGAR (${filing.form})`,
      asOfDate: filing.filedDate || filing.fiscalEndDate || existing?.asOfDate || '',
      isReferenceSample: false,
    };
  }
}
