import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import type { Narrative } from '@/lib/utils/narrative';
import type { YearInvestments } from '@/lib/utils/yearInvestments';

export const purchases = (count: number): string => (count === 1 ? 'acquisto' : 'acquisti');
const sales = (count: number): string => (count === 1 ? 'vendita' : 'vendite');

export const yearInvestmentsEyebrow = (year: number): string => `Investito nel ${year}`;

/** «12 operazioni sui titoli: 10 acquisti e 2 vendite.» */
export function describeYearOperations({ buyCount, sellCount, year }: YearInvestments): Narrative {
  if (buyCount + sellCount === 0) return [{ text: `Nessuna operazione sui titoli nel ${year}, finora.` }];
  if (sellCount === 0) return [{ text: String(buyCount), mono: true }, { text: ` ${purchases(buyCount)} di titoli, nessuna vendita.` }];
  if (buyCount === 0) return [{ text: 'Nessun acquisto, ' }, { text: String(sellCount), mono: true }, { text: ` ${sales(sellCount)}.` }];
  return [
    { text: String(buyCount + sellCount), mono: true },
    { text: ' operazioni sui titoli: ' },
    { text: String(buyCount), mono: true },
    { text: ` ${purchases(buyCount)} e ` },
    { text: String(sellCount), mono: true },
    { text: ` ${sales(sellCount)}.` },
  ];
}

/** What the big figure is, and what the sales gave back: a reinvested sale is a purchase too. */
export function describeYearNet({ bought, sold, sellCount }: YearInvestments): string {
  if (sellCount === 0) return 'Pagato per gli acquisti, commissioni comprese.';
  const net = bought - sold;
  const outcome = net >= 0 ? `al netto ${cachedFormatCurrencyEUR(net, true)} investiti` : `al netto ${cachedFormatCurrencyEUR(-net, true)} disinvestiti`;
  return `Acquisti, commissioni comprese. Dalle vendite ${cachedFormatCurrencyEUR(sold, true)}: ${outcome}.`;
}

/** The closed row's answer in the landscape index. */
export function describeYearInvestmentsAnswer(summary: YearInvestments): Narrative {
  return [{ text: cachedFormatCurrencyEUR(summary.bought, true), mono: true }];
}
