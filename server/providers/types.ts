import type {
  ExchangeId,
  FeedHealthSnapshot,
  MarketScopeId,
  ProviderCapabilities,
  ShareDetailResponse,
  ShareRecord,
} from '../../shared/types.js';

export type SimulatedFault = 'none' | 'disconnected' | 'stale' | 'rate_limited' | 'error';

export interface MarketDataProvider {
  readonly id: 'demo' | 'finnhub' | 'twelvedata' | 'alpaca';
  getCapabilities(): ProviderCapabilities;
  getHealth(): FeedHealthSnapshot;
  getShares(scope: MarketScopeId): Promise<ShareRecord[]>;
  getShareDetail(symbol: string): Promise<ShareDetailResponse | null>;
  setSimulatedFault?(fault: SimulatedFault): void;
  setSimulationPaused?(paused: boolean): void;
  isSimulationPaused?(): boolean;
  start?(): void;
  stop?(): void;
  subscribe(listener: (exchange: ExchangeId, shares: ShareRecord[]) => void): () => void;
}
