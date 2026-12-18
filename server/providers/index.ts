import { AlpacaProvider } from './alpacaProvider.js';
import { DemoMarketProvider } from './demoProvider.js';
import { FinnhubProvider } from './finnhubProvider.js';
import { TwelveDataProvider } from './twelveDataProvider.js';
import type { MarketDataProvider } from './types.js';

export function createMarketDataProvider(): MarketDataProvider {
  const requested = (process.env.MARKET_DATA_PROVIDER || '').toLowerCase().trim();
  const finnhubKey = process.env.FINNHUB_API_KEY?.trim() || '';
  const twelveKey = process.env.TWELVE_DATA_API_KEY?.trim() || '';
  const alpacaKey = process.env.ALPACA_API_KEY?.trim() || '';
  const alpacaSecret = process.env.ALPACA_API_SECRET?.trim() || '';

  if (requested === 'alpaca' && alpacaKey && alpacaSecret) {
    return new AlpacaProvider(alpacaKey, alpacaSecret);
  }
  if (requested === 'finnhub' && finnhubKey) {
    return new FinnhubProvider(finnhubKey);
  }
  if (requested === 'twelvedata' && twelveKey) {
    return new TwelveDataProvider(twelveKey);
  }
  if (!requested) {
    if (alpacaKey && alpacaSecret) return new AlpacaProvider(alpacaKey, alpacaSecret);
    if (finnhubKey) return new FinnhubProvider(finnhubKey);
    if (twelveKey) return new TwelveDataProvider(twelveKey);
  }

  return new DemoMarketProvider();
}
