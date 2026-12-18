import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ExchangeId, PriceAlert, ShareNote, Watchlist } from '../../shared/types.js';

interface WorkspaceData {
  watchlists: Watchlist[];
  notes: ShareNote[];
  alerts: PriceAlert[];
}

export const IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NOW_REGION
);
const DATA_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'market-tree-data')
  : path.resolve(process.cwd(), '.data');
const DATA_FILE = path.join(DATA_DIR, 'workspace.json');

const DEFAULT_DATA: WorkspaceData = {
  watchlists: [
    {
      id: 'wl-core',
      name: 'Core Compounders',
      symbols: ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'BRK.B'],
      createdAt: new Date('2026-12-01T00:00:00Z').toISOString(),
    },
    {
      id: 'wl-global',
      name: 'Cross-Market Leaders',
      symbols: ['NVDA', 'TSLA', 'RELIANCE.NS', 'TCS.NS', 'AZN.L'],
      createdAt: new Date('2026-12-05T00:00:00Z').toISOString(),
    },
  ],
  notes: [
    {
      id: 'note-seed-1',
      symbol: 'NVDA',
      text: 'Tracking data-center gross margin durability and hyperscaler capex cadence before adding.',
      updatedAt: new Date('2026-12-16T14:30:00Z').toISOString(),
    },
  ],
  alerts: [
    {
      id: 'alert-seed-1',
      symbol: 'AAPL',
      exchange: 'US',
      condition: 'price_below',
      threshold: 240,
      active: true,
      triggeredAt: null,
      createdAt: new Date('2026-12-16T14:30:00Z').toISOString(),
    },
  ],
};

export class WorkspaceStore {
  private data: WorkspaceData = structuredClone(DEFAULT_DATA);
  private loaded = false;
  private writeQueue: Promise<void> = Promise.resolve();

  async init() {
    if (this.loaded) return;
    try {
      const raw = await fs.readFile(DATA_FILE, 'utf8');
      this.data = JSON.parse(raw) as WorkspaceData;
    } catch {
      await this.save();
    }
    this.loaded = true;
  }

  private async save() {
    this.writeQueue = this.writeQueue.then(async () => {
      try {
        await fs.mkdir(DATA_DIR, { recursive: true });
        await fs.writeFile(DATA_FILE, JSON.stringify(this.data, null, 2), 'utf8');
      } catch {
        // Keep in-memory workspace state functional if filesystem writes are restricted
      }
    });
    await this.writeQueue;
  }

  async getAll(): Promise<WorkspaceData> {
    await this.init();
    return structuredClone(this.data);
  }

  async createWatchlist(name: string, initialSymbol?: string): Promise<Watchlist> {
    await this.init();
    const wl: Watchlist = {
      id: `wl-${Date.now().toString(36)}`,
      name: name.trim(),
      symbols: initialSymbol ? [initialSymbol] : [],
      createdAt: new Date().toISOString(),
    };
    this.data.watchlists.push(wl);
    await this.save();
    return wl;
  }

  async toggleSymbolInWatchlist(watchlistId: string, symbol: string): Promise<Watchlist | null> {
    await this.init();
    const wl = this.data.watchlists.find((w) => w.id === watchlistId);
    if (!wl) return null;
    if (wl.symbols.includes(symbol)) {
      wl.symbols = wl.symbols.filter((s) => s !== symbol);
    } else {
      wl.symbols.push(symbol);
    }
    await this.save();
    return wl;
  }

  async deleteWatchlist(watchlistId: string): Promise<boolean> {
    await this.init();
    const prev = this.data.watchlists.length;
    this.data.watchlists = this.data.watchlists.filter((w) => w.id !== watchlistId);
    if (this.data.watchlists.length !== prev) {
      await this.save();
      return true;
    }
    return false;
  }

  async saveNote(symbol: string, text: string): Promise<ShareNote> {
    await this.init();
    const note: ShareNote = {
      id: `note-${Date.now().toString(36)}`,
      symbol,
      text: text.trim(),
      updatedAt: new Date().toISOString(),
    };
    this.data.notes.unshift(note);
    await this.save();
    return note;
  }

  async deleteNote(id: string): Promise<boolean> {
    await this.init();
    const prev = this.data.notes.length;
    this.data.notes = this.data.notes.filter((n) => n.id !== id);
    if (this.data.notes.length !== prev) {
      await this.save();
      return true;
    }
    return false;
  }

  async createAlert(input: {
    symbol: string;
    exchange: ExchangeId;
    condition: PriceAlert['condition'];
    threshold: number;
  }): Promise<PriceAlert> {
    await this.init();
    const alert: PriceAlert = {
      id: `alert-${Date.now().toString(36)}`,
      symbol: input.symbol,
      exchange: input.exchange,
      condition: input.condition,
      threshold: input.threshold,
      active: true,
      triggeredAt: null,
      createdAt: new Date().toISOString(),
    };
    this.data.alerts.unshift(alert);
    await this.save();
    return alert;
  }

  async deleteAlert(id: string): Promise<boolean> {
    await this.init();
    const prev = this.data.alerts.length;
    this.data.alerts = this.data.alerts.filter((a) => a.id !== id);
    if (this.data.alerts.length !== prev) {
      await this.save();
      return true;
    }
    return false;
  }
}
