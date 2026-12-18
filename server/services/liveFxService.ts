import type { CurrencyCode, FxRatesSnapshot } from '../../shared/types.js';

const FALLBACK_RATES: Record<CurrencyCode, number> = {
  USD: 1,
  INR: 85.0,
  GBP: 0.79,
  JPY: 154.0,
  EUR: 0.95,
  HKD: 7.78,
};

export class LiveFxService {
  private cache: FxRatesSnapshot = {
    base: 'USD',
    date: new Date().toISOString().slice(0, 10),
    source: 'Fallback Reference FX (Live fetch pending)',
    isLive: false,
    ratesPerUsd: { ...FALLBACK_RATES },
  };
  private lastFetchMs = 0;
  private inflight: Promise<FxRatesSnapshot> | null = null;

  async getRates(): Promise<FxRatesSnapshot> {
    if (Date.now() - this.lastFetchMs < 60 * 60_000 && this.cache.isLive) {
      return this.cache;
    }
    if (this.inflight) return this.inflight;

    this.inflight = this.fetchLatest()
      .catch(() => this.cache)
      .finally(() => {
        this.inflight = null;
      });
    return this.inflight;
  }

  private async fetchLatest(): Promise<FxRatesSnapshot> {
    // Primary: European Central Bank reference rates via Frankfurter (official, zero key, commercial-friendly)
    try {
      const res = await fetch(
        'https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR,GBP,JPY,EUR,HKD',
        { signal: AbortSignal.timeout(4500) }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          date?: string;
          rates?: Partial<Record<CurrencyCode, number>>;
        };
        if (json.rates?.INR && json.rates?.GBP && json.rates?.JPY && json.rates?.EUR && json.rates?.HKD) {
          this.cache = {
            base: 'USD',
            date: json.date || new Date().toISOString().slice(0, 10),
            source: 'ECB Official FX Reference (Frankfurter API)',
            isLive: true,
            ratesPerUsd: {
              USD: 1,
              INR: json.rates.INR,
              GBP: json.rates.GBP,
              JPY: json.rates.JPY,
              EUR: json.rates.EUR,
              HKD: json.rates.HKD,
            },
          };
          this.lastFetchMs = Date.now();
          return this.cache;
        }
      }
    } catch {
      // fall through to U.S. Treasury Fiscal Data fallback
    }

    // Secondary: U.S. Treasury Fiscal Data API (public domain, zero key)
    try {
      const url =
        'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/od/rates_of_exchange?sort=-record_date&filter=currency:in:(Rupee,Pound%20Sterling,Yen,Euro,Hong%20Kong%20Dollar)&page%5Bsize%5D=20';
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const json = (await res.json()) as {
          data?: Array<{ country_currency_desc?: string; exchange_rate?: string; record_date?: string }>;
        };
        const rows = json.data ?? [];
        const findRate = (prefix: string) =>
          Number(rows.find((r) => r.country_currency_desc === prefix)?.exchange_rate);
        const inr = findRate('India-Rupee');
        const gbp = findRate('United Kingdom-Pound Sterling');
        const jpy = findRate('Japan-Yen');
        const eur = findRate('Euro Zone-Euro');
        const hkd = findRate('Hong Kong-Hong Kong Dollar');
        if (inr > 0 && jpy > 0 && eur > 0) {
          this.cache = {
            base: 'USD',
            date: rows[0]?.record_date || new Date().toISOString().slice(0, 10),
            source: 'U.S. Treasury Fiscal Data API',
            isLive: true,
            ratesPerUsd: {
              USD: 1,
              INR: inr,
              GBP: gbp > 0 ? gbp : FALLBACK_RATES.GBP,
              JPY: jpy,
              EUR: eur,
              HKD: hkd > 0 ? hkd : FALLBACK_RATES.HKD,
            },
          };
          this.lastFetchMs = Date.now();
          return this.cache;
        }
      }
    } catch {
      // keep existing cache
    }

    return this.cache;
  }

  toUsdMultiplier(currency: CurrencyCode): number {
    const rate = this.cache.ratesPerUsd[currency];
    return rate && rate > 0 ? 1 / rate : 1;
  }
}
