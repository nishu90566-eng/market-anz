import type { CurrencyCode, ExchangeConfig, ExchangeId, MarketSessionState } from './types.js';

export const EXCHANGE_ORDER: ExchangeId[] = ['US', 'NSE', 'LSE', 'TSE', 'XETRA', 'HKEX'];

export const CURRENCY_SYMBOL: Record<CurrencyCode, string> = {
  USD: '$',
  INR: '₹',
  GBP: '£',
  JPY: '¥',
  EUR: '€',
  HKD: 'HK$',
};

export const EXCHANGES: Record<ExchangeId, ExchangeConfig> = {
  US: {
    id: 'US',
    country: 'United States',
    flag: '🇺🇸',
    name: 'United States · NASDAQ & NYSE',
    shortName: 'US · NASDAQ / NYSE',
    currency: 'USD',
    currencySymbol: '$',
    fxToUsdApprox: 1,
    timeZone: 'America/New_York',
    regularHoursLabel: '09:30 – 16:00 ET',
    openHour: 9,
    openMinute: 30,
    closeHour: 16,
    closeMinute: 0,
    preMarketOpenHour: 4,
    preMarketOpenMinute: 0,
    afterHoursCloseHour: 20,
    afterHoursCloseMinute: 0,
    indices: ['All US', 'S&P 100 Core', 'NASDAQ 100', 'Dow 30'],
    notes: 'Supports real-time US ticks on Finnhub & Twelve Data when API credentials are configured.',
  },
  NSE: {
    id: 'NSE',
    country: 'India',
    flag: '🇮🇳',
    name: 'India · National Stock Exchange',
    shortName: 'IN · NSE',
    currency: 'INR',
    currencySymbol: '₹',
    fxToUsdApprox: 0.0118,
    timeZone: 'Asia/Kolkata',
    regularHoursLabel: '09:15 – 15:30 IST',
    openHour: 9,
    openMinute: 15,
    closeHour: 15,
    closeMinute: 30,
    indices: ['All NSE', 'NIFTY 50 Core', 'NIFTY Bank', 'NIFTY IT'],
    notes: 'Indian equities require a Twelve Data paid tier (Grow/Pro) for live NSE REST/WebSocket feeds.',
  },
  LSE: {
    id: 'LSE',
    country: 'United Kingdom',
    flag: '🇬🇧',
    name: 'United Kingdom · London Stock Exchange',
    shortName: 'UK · LSE',
    currency: 'GBP',
    currencySymbol: '£',
    fxToUsdApprox: 1.26,
    timeZone: 'Europe/London',
    regularHoursLabel: '08:00 – 16:30 UK',
    openHour: 8,
    openMinute: 0,
    closeHour: 16,
    closeMinute: 30,
    indices: ['All LSE', 'FTSE 100 Core'],
    notes: 'UK equities often carry a 15-minute delay or require paid exchange entitlements on standard APIs.',
  },
  TSE: {
    id: 'TSE',
    country: 'Japan',
    flag: '🇯🇵',
    name: 'Japan · Tokyo Stock Exchange',
    shortName: 'JP · TSE',
    currency: 'JPY',
    currencySymbol: '¥',
    fxToUsdApprox: 0.0065,
    timeZone: 'Asia/Tokyo',
    regularHoursLabel: '09:00 – 15:30 JST',
    openHour: 9,
    openMinute: 0,
    closeHour: 15,
    closeMinute: 30,
    indices: ['All TSE', 'Nikkei 225 Core', 'TOPIX 30'],
    notes: 'Japanese equities require paid global exchange entitlements (e.g. Twelve Data Pro/Enterprise).',
  },
  XETRA: {
    id: 'XETRA',
    country: 'Germany',
    flag: '🇩🇪',
    name: 'Germany · Deutsche Börse XETRA',
    shortName: 'DE · XETRA',
    currency: 'EUR',
    currencySymbol: '€',
    fxToUsdApprox: 1.05,
    timeZone: 'Europe/Berlin',
    regularHoursLabel: '09:00 – 17:30 CET',
    openHour: 9,
    openMinute: 0,
    closeHour: 17,
    closeMinute: 30,
    indices: ['All XETRA', 'DAX 40 Core'],
    notes: 'German equities require paid European exchange entitlements on standard APIs.',
  },
  HKEX: {
    id: 'HKEX',
    country: 'Hong Kong',
    flag: '🇭🇰',
    name: 'Hong Kong · HKEX Main Board',
    shortName: 'HK · HKEX',
    currency: 'HKD',
    currencySymbol: 'HK$',
    fxToUsdApprox: 0.128,
    timeZone: 'Asia/Hong_Kong',
    regularHoursLabel: '09:30 – 16:00 HKT',
    openHour: 9,
    openMinute: 30,
    closeHour: 16,
    closeMinute: 0,
    indices: ['All HKEX', 'Hang Seng Core', 'Hang Seng Tech'],
    notes: 'Hong Kong equities carry delays or require paid Asia exchange subscriptions.',
  },
};

export const GLOBAL_OVERVIEW_EXCHANGE: ExchangeConfig = {
  id: 'US',
  country: 'Global Markets (6 Countries)',
  flag: '🌐',
  name: 'Global Equities · All 6 Countries',
  shortName: 'GLOBAL · 6 MARKETS',
  currency: 'USD',
  currencySymbol: '$',
  fxToUsdApprox: 1,
  timeZone: 'UTC',
  regularHoursLabel: '24H Global Session Coverage',
  openHour: 0,
  openMinute: 0,
  closeHour: 23,
  closeMinute: 59,
  indices: ['All Markets'],
  notes: 'Aggregates all tracked countries. Tile area uses approximate USD FX weights; share prices remain in native local currency.',
};

export function getExchangeSessionStatus(
  exchange: ExchangeConfig,
  now: Date = new Date()
): {
  state: MarketSessionState;
  localTimeFormatted: string;
  nextTransitionLabel: string;
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: exchange.timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const getPart = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = getPart('weekday');
  const hour = Number(getPart('hour')) % 24;
  const minute = Number(getPart('minute'));
  const second = Number(getPart('second'));

  const localTimeFormatted = `${weekday} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}`;
  const minsOfDay = hour * 60 + minute;
  const openMins = exchange.openHour * 60 + exchange.openMinute;
  const closeMins = exchange.closeHour * 60 + exchange.closeMinute;

  const isWeekend = weekday === 'Sat' || weekday === 'Sun';
  if (isWeekend) {
    return {
      state: 'closed',
      localTimeFormatted,
      nextTransitionLabel: `Closed (weekend) · Opens Mon ${String(exchange.openHour).padStart(2, '0')}:${String(exchange.openMinute).padStart(2, '0')}`,
    };
  }

  if (minsOfDay >= openMins && minsOfDay < closeMins) {
    const remaining = closeMins - minsOfDay;
    const h = Math.floor(remaining / 60);
    const m = remaining % 60;
    return {
      state: 'open',
      localTimeFormatted,
      nextTransitionLabel: `Closes in ${h}h ${m}m`,
    };
  }

  if (
    exchange.preMarketOpenHour !== undefined &&
    exchange.preMarketOpenMinute !== undefined
  ) {
    const preMins = exchange.preMarketOpenHour * 60 + exchange.preMarketOpenMinute;
    if (minsOfDay >= preMins && minsOfDay < openMins) {
      const remaining = openMins - minsOfDay;
      return {
        state: 'pre_market',
        localTimeFormatted,
        nextTransitionLabel: `Regular open in ${Math.floor(remaining / 60)}h ${remaining % 60}m`,
      };
    }
  }

  if (
    exchange.afterHoursCloseHour !== undefined &&
    exchange.afterHoursCloseMinute !== undefined
  ) {
    const ahMins = exchange.afterHoursCloseHour * 60 + exchange.afterHoursCloseMinute;
    if (minsOfDay >= closeMins && minsOfDay < ahMins) {
      const remaining = ahMins - minsOfDay;
      return {
        state: 'after_hours',
        localTimeFormatted,
        nextTransitionLabel: `After-hours ends in ${Math.floor(remaining / 60)}h ${remaining % 60}m`,
      };
    }
  }

  return {
    state: 'closed',
    localTimeFormatted,
    nextTransitionLabel: `Regular session ${exchange.regularHoursLabel}`,
  };
}
