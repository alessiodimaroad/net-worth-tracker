/**
 * The split typed in a form (an operation, a bulk assignment, an account), from text to what is
 * saved. Pure: `PortfolioShareField` draws it, the dialogs save what `resolveShares` returns.
 */

import type { PortfolioShare } from '@/types/portfolios';

export type ShareMode = 'percent' | 'units';
/** What is typed per portfolio id; a missing key is an empty field. */
export type ShareValues = Record<string, string>;

export interface ResolvedShares {
  shares: PortfolioShare[];
  /** Percent claimed in all, 0-100 (above 100 only together with a `problem`). */
  assignedPct: number;
  problem: string | null;
}

/** «33,5» → 33.5; empty → 0; anything else → null. */
export function parseItalianNumber(text: string): number | null {
  const clean = text.trim();
  if (clean === '') return 0;
  const value = Number(clean.replace(',', '.'));
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function toItalianInput(value: number, decimals = 4): string {
  return String(Number(value.toFixed(decimals))).replace('.', ',');
}

export function valuesFromShares(shares: readonly PortfolioShare[] | undefined): ShareValues {
  return Object.fromEntries((shares ?? []).map((share) => [share.portfolioId, toItalianInput(share.percent)]));
}

/** @param quantity the units being split (quote, or euro of an account); needed only in `units` */
export function resolveShares(mode: ShareMode, values: ShareValues, quantity: number): ResolvedShares {
  const shares: PortfolioShare[] = [];
  let assignedPct = 0;
  for (const [portfolioId, text] of Object.entries(values)) {
    const value = parseItalianNumber(text);
    if (value === null) return { shares: [], assignedPct: 0, problem: 'Una parte della divisione non è un numero valido.' };
    if (value === 0) continue;
    if (mode === 'units' && !(quantity > 0)) return { shares: [], assignedPct: 0, problem: 'Scrivi prima la quantità, poi dividila.' };
    const percent = mode === 'percent' ? value : (value / quantity) * 100;
    shares.push({ portfolioId, percent });
    assignedPct += percent;
  }
  if (assignedPct > 100.01) {
    return { shares, assignedPct, problem: mode === 'percent' ? 'La divisione tra i portafogli supera il 100%.' : 'La divisione supera la quantità.' };
  }
  return { shares: shares.map((share) => ({ ...share, percent: Math.min(100, share.percent) })), assignedPct, problem: null };
}

/** The same split said the other way, so the pill never loses what was typed. */
export function convertValues(from: ShareMode, values: ShareValues, quantity: number): ShareValues {
  if (!(quantity > 0)) return values;
  return Object.fromEntries(
    Object.entries(values).map(([id, text]) => {
      const value = parseItalianNumber(text);
      if (!value) return [id, text];
      return [id, from === 'percent' ? toItalianInput((value / 100) * quantity, 8) : toItalianInput((value / quantity) * 100)];
    })
  );
}

/** A portfolio just created takes what is left; everything when nothing was assigned. */
export function giveRestTo(portfolioId: string, mode: ShareMode, values: ShareValues, quantity: number): ShareValues {
  const { assignedPct, problem } = resolveShares(mode, values, quantity);
  const left = problem ? 0 : Math.max(0, 100 - assignedPct);
  if (left === 0) return { ...values, [portfolioId]: '' };
  return { ...values, [portfolioId]: mode === 'percent' ? toItalianInput(left) : toItalianInput((left / 100) * quantity, 8) };
}
