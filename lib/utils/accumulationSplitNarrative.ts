/** The words of a plan divided among the portfolios (doc/portafogli/README.md § Fase 3). Italian, one place. */

import type { LinePortion } from '@/types/accumulationPlan';
import type { Narrative } from '@/lib/utils/narrative';
import { cachedFormatCurrencyEUR, formatNumberIt } from '@/lib/utils/formatters';
import { formatSignedPp } from '@/lib/utils/accumulationNarrative';

export const PLAN_PORTFOLIOS_EYEBROW = 'Portafogli del piano';
/** The closed row's words below `desktop:`. */
export const PLAN_PORTFOLIOS_CLOSED_ASIDE = 'ognuno sul suo target';
export const GONE_PORTFOLIO_LABEL = 'Portafoglio eliminato';

export type PortfolioNamer = (portfolioId: string) => string;

export const portfolioNamer = (portfolios: readonly { id: string; name: string }[]): PortfolioNamer => {
  const names = new Map(portfolios.map((portfolio) => [portfolio.id, portfolio.name]));
  return (portfolioId) => names.get(portfolioId) ?? GONE_PORTFOLIO_LABEL;
};

/** «5 a Medio termine · 63 a Lungo termine»; «tutte a Lungo termine» when one takes them all. */
export function describePortions(portions: readonly LinePortion[], nameOf: PortfolioNamer): string {
  if (portions.length === 1) return `tutte a ${nameOf(portions[0].portfolioId)}`;
  return portions.map((portion) => `${formatNumberIt(portion.quantity, 0)} a ${nameOf(portion.portfolioId)}`).join(' · ');
}

/** Step 2 of a divided plan: the weights are already decided, only the instrument is left to choose. */
export const DIVIDED_STEP2_TITLE = 'Cosa compra ogni portafoglio';
export const DIVIDED_STEP2_READING = 'Le percentuali sono i target dei tuoi portafogli: qui scegli con quale strumento comprare ogni voce.';

/** Under a purchase found in the Registro that does not say yet whose it is. */
export const CONFIRM_ASSIGNS_NOTE = 'Confermando, l’operazione prende anche la divisione tra i portafogli.';

const listed = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`);

export function describeChangedTargets(names: readonly string[]): string {
  return names.length === 1
    ? `Il target di ${names[0]} è cambiato: il piano compra ancora verso quello di prima.`
    : `I target di ${listed(names)} sono cambiati: il piano compra ancora verso quelli di prima.`;
}

export function describeUnclassified(portfolioName: string, assetNames: readonly string[]): string {
  return `In ${portfolioName} ${assetNames.length === 1 ? 'c’è uno strumento da classificare' : 'ci sono strumenti da classificare'} (${listed(assetNames)}): fallo in Strategia, poi torna qui.`;
}

/** The tile's footer: where the plan leaves the line that ends furthest from its target. */
export function describeFurthestLine(furthest: { portfolioId: string; label: string; driftPp: number } | null, nameOf: PortfolioNamer): Narrative {
  if (!furthest) return [{ text: 'A fine piano ogni voce arriva al suo target.' }];
  return [
    { text: `A fine piano la voce più lontana è ${furthest.label} in ${nameOf(furthest.portfolioId)}: ` },
    { text: formatSignedPp(furthest.driftPp), mono: true },
    { text: '.' },
  ];
}

/** «30% della rata · 3600 € da investire» beside a portfolio's name. */
export function describePortfolioShare(percent: number, toBuyEur: number): string {
  const share = `${formatNumberIt(percent, Number.isInteger(percent) ? 0 : 2)}% della rata`;
  return toBuyEur > 0 ? `${share} · ${cachedFormatCurrencyEUR(toBuyEur, true)} da investire` : share;
}
