import { KeyRound, Pause, Play, Server, ShieldAlert, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FeedHealthSnapshot } from '@shared/types';

interface ProviderDialogProps {
  open: boolean;
  health: FeedHealthSnapshot;
  paused: boolean;
  onClose: () => void;
  onControlFault: (fault: FeedHealthSnapshot['simulatedFault']) => Promise<void>;
  onTogglePause: () => Promise<void>;
  onConnectProvider: (
    providerId: 'demo' | 'finnhub' | 'twelvedata' | 'alpaca',
    apiKey?: string,
    apiSecret?: string,
    persistToEnv?: boolean
  ) => Promise<{ ok: boolean; error?: string; persistedToEnv?: boolean; note?: string }>;
}

export function ProviderDialog({
  open,
  health,
  paused,
  onClose,
  onControlFault,
  onTogglePause,
  onConnectProvider,
}: ProviderDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedProvider, setSelectedProvider] = useState<'alpaca' | 'finnhub' | 'twelvedata'>('alpaca');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [apiSecretInput, setApiSecretInput] = useState('');
  const [persistToEnv, setPersistToEnv] = useState(true);
  const [connectBusy, setConnectBusy] = useState(false);
  const [connectMsg, setConnectMsg] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Fallback for browsers lacking dialog[closedby="any"] (Modern Web Guidance)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) onClose();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, [onClose]);

  const caps = health.capabilities;

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby="provider-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="terminal-panel m-auto max-h-[88dvh] w-[min(94vw,680px)] overflow-y-auto rounded-2xl p-0 shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-cyan-500/20 bg-[#091222] px-5 py-3.5">
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-sky-400" aria-hidden="true" />
          <h1 id="provider-dialog-title" className="text-base font-bold text-white">
            Data Provider Status & API Setup
          </h1>
        </div>
        <button
          type="button"
          onClick={onClose}
          autoFocus
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          aria-label="Close provider setup dialog"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-4 p-5 text-xs text-slate-300">
        {/* Current Status Card */}
        <div className="rounded-xl border border-slate-800 bg-[#0d1219] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Active Provider</p>
              <p className="mt-0.5 text-sm font-semibold text-white">{health.providerName}</p>
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                health.status === 'live'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : health.status === 'demo'
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                    : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
              }`}
            >
              {health.status.replace('_', ' ')}
            </span>
          </div>
          <p className="mt-2 text-slate-300">{health.message}</p>
          {health.errorDetail && (
            <p className="mt-1.5 rounded bg-rose-950/50 px-2.5 py-1.5 text-rose-300">
              {health.errorDetail}
            </p>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-800 pt-2.5 text-[11px]">
            <div>
              <span className="text-slate-400">Supported Exchanges:</span>{' '}
              <span className="font-medium text-slate-100">{caps.supportedExchanges.join(', ')}</span>
            </div>
            <div>
              <span className="text-slate-400">Analyst Ratings:</span>{' '}
              <span className="font-medium text-slate-100">
                {caps.providesAnalystRatings ? caps.ratingsProviderName : 'Not Connected'}
              </span>
            </div>
            <div>
              <span className="text-slate-400">Bid/Ask Depth:</span>{' '}
              <span className="font-medium text-slate-100">
                {caps.providesBidAsk ? (health.isDemo ? 'Simulated' : 'Available') : 'Unavailable'}
              </span>
            </div>
            <div>
              <span className="text-slate-400">Buy/Sell Order Flow:</span>{' '}
              <span className="font-medium text-slate-100">
                {caps.providesBuySellOrderFlow ? 'Available' : 'Unavailable (never inferred)'}
              </span>
            </div>
          </div>
        </div>

        {/* Licensing & Rate Limit Terms */}
        <div className="rounded-xl border border-slate-800 bg-[#0d1219] p-3.5 space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Rate Limits & Licensing Terms
          </h2>
          <p>
            <strong className="text-slate-100">Rate Limit:</strong> {caps.rateLimitNote}
          </p>
          <p>
            <strong className="text-slate-100">Licensing:</strong> {caps.licensingNote}
          </p>
        </div>

        {/* Server-Side Configuration Instructions + Quick Connect */}
        <div className="rounded-xl border border-slate-800 bg-[#0d1219] p-3.5 space-y-3">
          <div className="flex items-center gap-1.5">
            <KeyRound className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Connect a Licensed Live Provider (Server-Side Only)
            </h2>
          </div>
          <p className="text-slate-400">
            Keys are sent to the Node.js server only and never stored in browser storage. Get a free US real-time key from{' '}
            <strong className="text-slate-200">finnhub.io</strong> or global key from{' '}
            <strong className="text-slate-200">twelvedata.com</strong>:
          </p>

          <form
            className="space-y-2.5"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!apiKeyInput.trim()) return;
              if (selectedProvider === 'alpaca' && !apiSecretInput.trim()) return;
              setConnectBusy(true);
              setConnectMsg(null);
              const res = await onConnectProvider(
                selectedProvider,
                apiKeyInput.trim(),
                selectedProvider === 'alpaca' ? apiSecretInput.trim() : undefined,
                persistToEnv
              );
              setConnectBusy(false);
              if (res.ok) {
                setApiKeyInput('');
                setApiSecretInput('');
                setConnectMsg(
                  res.note ||
                    `Connected to ${selectedProvider}${res.persistedToEnv ? ' (saved to server .env)' : ''}. Fetching live quotes...`
                );
              } else {
                setConnectMsg(res.error || 'Failed to connect provider.');
              }
            }}
          >
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Choose live provider"
                value={selectedProvider}
                onChange={(e) => setSelectedProvider(e.target.value as 'alpaca' | 'finnhub' | 'twelvedata')}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="alpaca">Alpaca (US Free Real-Time IEX, 200 req/min)</option>
                <option value="finnhub">Finnhub (US Live WS + Analyst Consensus)</option>
                <option value="twelvedata">Twelve Data (US Free / Paid Global 6 Markets)</option>
              </select>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={selectedProvider === 'alpaca' ? 'Paste ALPACA_API_KEY...' : 'Paste server API key...'}
                aria-label="Provider API key"
                className="min-w-[180px] flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
              />
              {selectedProvider === 'alpaca' && (
                <input
                  type="password"
                  value={apiSecretInput}
                  onChange={(e) => setApiSecretInput(e.target.value)}
                  placeholder="Paste ALPACA_API_SECRET..."
                  aria-label="Alpaca API secret"
                  className="min-w-[180px] flex-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={persistToEnv}
                  onChange={(e) => setPersistToEnv(e.target.checked)}
                  className="rounded border-slate-600 accent-sky-500"
                />
                <span>Save key safely in server <code className="text-sky-300">.env</code></span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={
                    connectBusy ||
                    !apiKeyInput.trim() ||
                    (selectedProvider === 'alpaca' && !apiSecretInput.trim())
                  }
                  className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  {connectBusy ? 'Connecting...' : 'Connect Live'}
                </button>
                {!health.isDemo && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onConnectProvider('demo');
                      setConnectMsg('Switched back to Demo Mode.');
                    }}
                    className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    Use Demo Mode
                  </button>
                )}
              </div>
            </div>
          </form>

          {connectMsg && (
            <p className="rounded bg-slate-900 px-2.5 py-1.5 text-[11px] text-sky-300">{connectMsg}</p>
          )}

          <p className="text-[11px] text-slate-400">
            Or persist in <code className="rounded bg-slate-800 px-1 py-0.5 text-sky-300">.env</code> before starting:
          </p>
          <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-[#070a0f] p-3 font-mono-num text-[11px] text-slate-200">
{`MARKET_DATA_PROVIDER=finnhub
FINNHUB_API_KEY=your_finnhub_key_here`}
          </pre>
        </div>

        {/* Demo Mode Controls & State Tester */}
        {health.isDemo && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-950/15 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ShieldAlert className="h-4 w-4 text-amber-400" aria-hidden="true" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-200">
                  Demo Mode Controls & Resilience State Tester
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void onTogglePause()}
                className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                <span>{paused ? 'Resume Ticks' : 'Pause Ticks'}</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Inspect how the dashboard handles disconnections, stale timestamps, HTTP 429 rate limits, and API errors:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'none', label: 'Normal Demo' },
                  { id: 'disconnected', label: 'Disconnected' },
                  { id: 'stale', label: 'Stale Feed' },
                  { id: 'rate_limited', label: 'Rate Limit (429)' },
                  { id: 'error', label: 'API Error (503)' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void onControlFault(opt.id)}
                  aria-pressed={health.simulatedFault === opt.id}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    health.simulatedFault === opt.id
                      ? 'bg-amber-500 text-slate-950'
                      : 'border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
