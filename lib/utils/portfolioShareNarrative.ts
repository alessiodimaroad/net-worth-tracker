/**
 * The words of a trade's division. Apart from `portfolioNarrative.ts`, which brings Allocazione's own words with it: Patrimonio
 * loads these two sentences and must not pay for the rest (2026-12-23, 34 KB gz on its route).
 */

import { OUTSIDE_LABEL } from '@/lib/constants/portfolioModels';
import { formatPercentageIt } from '@/lib/utils/formatters';
import type { Portfolio, PortfolioShare } from '@/types/portfolios';

/** A sale that takes from a portfolio (`null` = outside) more than it has. */
export function describeOversold(name: string | null, wanted: number, held: number): string {
  const units = (value: number) => value.toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 4 });
  return name
    ? `${name} ha ${units(held)} quote e ne venderebbe ${units(wanted)}: cambia la divisione.`
    : `Fuori dai portafogli ci sono ${units(held)} quote e se ne venderebbero ${units(wanted)}: cambia la divisione.`;
}

/** «Medio termine 30% · Lungo termine 70%», with what is left outside. */
export function describeShares(shares: readonly PortfolioShare[] | undefined, portfolios: readonly Pick<Portfolio, 'id' | 'name'>[]): string {
  const known = (shares ?? []).flatMap((share) => {
    const portfolio = portfolios.find((candidate) => candidate.id === share.portfolioId);
    return portfolio && share.percent > 0 ? [{ name: portfolio.name, percent: share.percent }] : [];
  });
  if (known.length === 0) return OUTSIDE_LABEL;
  const left = 100 - known.reduce((sum, share) => sum + share.percent, 0);
  const format = (value: number) => formatPercentageIt(value, Math.abs(value - Math.round(value)) < 0.005 ? 0 : 1);
  if (known.length === 1 && left < 0.05) return known[0].name;
  return [...known.map((share) => `${share.name} ${format(share.percent)}`), ...(left >= 0.05 ? [`fuori ${format(left)}`] : [])].join(' · ');
}
