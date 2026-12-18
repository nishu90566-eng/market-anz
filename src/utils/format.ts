import { CURRENCY_SYMBOL } from '@shared/markets';
import type { CurrencyCode } from '@shared/types';

export function formatPrice(value: number | null | undefined, currency: CurrencyCode): string {
  if (value === null || value === undefined || Number.isNaN(value) || value === 0) return '—';
  const symbol = CURRENCY_SYMBOL[currency] ?? '$';
  const decimals = currency === 'JPY' ? 0 : 2;
  return `${symbol}${value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatCompactMoney(value: number | null | undefined, currency: CurrencyCode): string {
  if (value === null || value === undefined || Number.isNaN(value) || value === 0) return '—';
  const symbol = CURRENCY_SYMBOL[currency] ?? '$';
  const abs = Math.abs(value);
  if (currency === 'INR') {
    if (abs >= 1e12) return `${symbol}${(value / 1e12).toFixed(2)}T`;
    if (abs >= 1e9) return `${symbol}${(value / 1e9).toFixed(2)}B`;
    if (abs >= 1e7) return `${symbol}${(value / 1e7).toFixed(1)}Cr`;
    if (abs >= 1e6) return `${symbol}${(value / 1e6).toFixed(2)}M`;
    return `${symbol}${value.toLocaleString('en-US')}`;
  }
  if (abs >= 1e12) return `${symbol}${(value / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${symbol}${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${symbol}${(value / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${symbol}${(value / 1e3).toFixed(1)}K`;
  return `${symbol}${value.toFixed(0)}`;
}

export function formatCompactNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
  return value.toLocaleString('en-US');
}

export function formatSignedPct(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

export function formatSignedDelta(delta: number | null | undefined, currency: CurrencyCode): string {
  if (delta === null || delta === undefined || Number.isNaN(delta)) return '—';
  const symbol = CURRENCY_SYMBOL[currency] ?? '$';
  const sign = delta > 0 ? '+' : delta < 0 ? '-' : '';
  const decimals = currency === 'JPY' ? 0 : 2;
  return `${sign}${symbol}${Math.abs(delta).toFixed(decimals)}`;
}

export function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 5) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  return `${diffHr}h ago`;
}

/**
 * Returns accessible background, border, and text tokens for a price change %.
 * Supports standard trading palette (Emerald/Crimson) and Colorblind-safe palette (Sky/Orange).
 */
export function getChangeTileColors(
  pct: number,
  colorBlindSafe: boolean
): { bg: string; border: string; text: string; badgeBg: string; directionSymbol: '▲' | '▼' | '▬' } {
  const directionSymbol: '▲' | '▼' | '▬' = pct > 0.04 ? '▲' : pct < -0.04 ? '▼' : '▬';
  const mag = Math.abs(pct);

  if (mag <= 0.04) {
    return {
      bg: '#131d2e',
      border: '#334866',
      text: '#e2e8f0',
      badgeBg: 'rgba(148, 163, 184, 0.18)',
      directionSymbol,
    };
  }

  if (colorBlindSafe) {
    if (pct > 0) {
      if (mag >= 3) return { bg: '#0284c7', border: '#38bdf8', text: '#f0f9ff', badgeBg: 'rgba(8, 51, 68, 0.68)', directionSymbol };
      if (mag >= 1.5) return { bg: '#0369a1', border: '#0ea5e9', text: '#f0f9ff', badgeBg: 'rgba(8, 51, 68, 0.55)', directionSymbol };
      return { bg: '#0c4a6e', border: '#0284c7', text: '#e0f2fe', badgeBg: 'rgba(8, 51, 68, 0.45)', directionSymbol };
    } else {
      if (mag >= 3) return { bg: '#c2410c', border: '#fb923c', text: '#fff7ed', badgeBg: 'rgba(67, 20, 7, 0.68)', directionSymbol };
      if (mag >= 1.5) return { bg: '#9a3412', border: '#f97316', text: '#fff7ed', badgeBg: 'rgba(67, 20, 7, 0.55)', directionSymbol };
      return { bg: '#7c2d12', border: '#ea580c', text: '#ffedd5', badgeBg: 'rgba(67, 20, 7, 0.45)', directionSymbol };
    }
  }

  // Futuristic Cyber-Quant Gains (Teal/Emerald) & Losses (Plasma Crimson/Rose)
  if (pct > 0) {
    if (mag >= 3) return { bg: '#057a55', border: '#2dd4bf', text: '#ecfdf5', badgeBg: 'rgba(4, 47, 46, 0.68)', directionSymbol };
    if (mag >= 1.5) return { bg: '#065f46', border: '#10b981', text: '#ecfdf5', badgeBg: 'rgba(4, 47, 46, 0.55)', directionSymbol };
    return { bg: '#064e3b', border: '#059669', text: '#d1fae5', badgeBg: 'rgba(4, 47, 46, 0.45)', directionSymbol };
  } else {
    if (mag >= 3) return { bg: '#be123c', border: '#fb7185', text: '#fff1f2', badgeBg: 'rgba(76, 5, 25, 0.68)', directionSymbol };
    if (mag >= 1.5) return { bg: '#9f1239', border: '#f43f5e', text: '#fff1f2', badgeBg: 'rgba(76, 5, 25, 0.55)', directionSymbol };
    return { bg: '#7f1d3a', border: '#e11d48', text: '#ffe4e6', badgeBg: 'rgba(76, 5, 25, 0.45)', directionSymbol };
  }
}

export function getChangeTextClass(pct: number, colorBlindSafe: boolean): string {
  if (Math.abs(pct) <= 0.04) return 'text-slate-300';
  if (colorBlindSafe) {
    return pct > 0 ? 'text-sky-400' : 'text-orange-400';
  }
  return pct > 0 ? 'text-emerald-400' : 'text-rose-400';
}
