/**
 * The words of the separate portfolios (doc/portafogli/README.md). «Tutto» only ever says how much
 * and how it is spread; a judgement belongs to one portfolio against its own target.
 */

import { cachedFormatCurrencyEUR, formatPercentageIt } from '@/lib/utils/formatters';
import { OUTSIDE_LABEL } from '@/lib/constants/portfolioModels';
import { describeBand } from '@/lib/utils/allocazioneNarrative';
import type { RebalanceBand } from '@/lib/utils/allocationUtils';
import type { Narrative, NarrativeSegment, PageVerdictModel } from '@/lib/utils/narrative';
import type { BalanceLine, PortfolioBalance, PortfolioOrderMode, PortfolioOrders, WealthDistribution } from '@/lib/utils/portfolioBalance';
import type { Portfolio, PortfolioHorizon, PortfolioShare } from '@/types/portfolios';

const prose = (text: string): NarrativeSegment => ({ text });
const euro = (value: number): NarrativeSegment => ({ text: cachedFormatCurrencyEUR(value, true), mono: true });
const percent = (value: number, decimals = 1): NarrativeSegment => ({ text: formatPercentageIt(value, decimals), mono: true });

export const HORIZON_LABELS: Record<PortfolioHorizon, string> = { short: 'Breve termine', medium: 'Medio termine', long: 'Lungo termine' };

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** One line off its band: «Obbligazioni lunghe è al 14,0% invece del 20,0%: mancano 2.400 €». */
function describeGap(line: BalanceLine): Narrative {
  const missing = line.differenceValue < 0;
  return [
    prose(`${line.label}: `),
    percent(line.currentPct),
    prose(line.kind === 'untargeted' ? ' senza un target, ' : ' invece di '),
    ...(line.kind === 'untargeted' ? [] : [percent(line.targetPct), prose(missing ? ', mancano ' : ', ')]),
    euro(Math.abs(line.differenceValue)),
    prose(missing ? '' : ' di troppo'),
  ];
}

export function buildPortfolioVerdict(portfolio: Pick<Portfolio, 'name'>, balance: PortfolioBalance, band: RebalanceBand): PageVerdictModel {
  const { name } = portfolio;
  if (balance.instrumentsValue <= 0 && balance.cashValue <= 0) {
    return { headline: `${name} è ancora vuoto`, tone: 'neutral', sentence: [prose('Assegnagli degli acquisti o un conto: da lì l’app misura quanto manca a ogni voce del target.')] };
  }
  if (!balance.canOrder) {
    const count = balance.unclassified.holdings.length;
    return {
      headline: `${name} ha ${plural(count, 'strumento', 'strumenti')} da classificare`,
      tone: 'warning',
      sentence: [euro(balance.unclassified.value), prose(' non hanno ancora una voce del target: finché non la scegli, gli ordini restano sospesi.')],
    };
  }
  if (balance.offTarget.length === 0) {
    return { headline: `${name} è in linea`, tone: 'positive', sentence: [prose('Ogni voce sta entro la soglia '), { text: describeBand(band), mono: true }, prose(' del suo target.')] };
  }
  const [first, second] = balance.offTarget;
  const rest = balance.offTarget.length - 2;
  return {
    headline: `${name} ha ${plural(balance.offTarget.length, 'voce', 'voci')} fuori soglia`,
    tone: 'warning',
    sentence: [
      ...describeGap(first),
      ...(second ? [prose('; '), ...describeGap(second)] : []),
      ...(rest > 0 ? [prose(rest === 1 ? '; e un’altra voce' : `; e altre ${rest} voci`)] : []),
      prose('.'),
    ],
  };
}

/** One portfolio in a few words, for a list: «in linea», «2 voci fuori soglia». */
export function describePortfolioStatus(balance: PortfolioBalance): string {
  if (balance.instrumentsValue <= 0 && balance.cashValue <= 0) return 'vuoto';
  if (!balance.canOrder) return `${plural(balance.unclassified.holdings.length, 'strumento', 'strumenti')} da classificare`;
  return balance.offTarget.length === 0 ? 'in linea' : `${plural(balance.offTarget.length, 'voce', 'voci')} fuori soglia`;
}

/** What the percentages of a portfolio are measured on. */
export function describeBalanceReading(balance: PortfolioBalance, cashTargetPct: number | undefined): Narrative {
  const base: Narrative =
    balance.cashView === 'separate'
      ? [prose('Percentuali sugli strumenti, '), euro(balance.instrumentsValue), prose('.')]
      : [prose('Percentuali su strumenti e liquidità, '), euro(balance.baseValue), prose('.')];
  if (balance.cashView === 'included' && cashTargetPct === undefined && balance.cashValue > 0) {
    base.push(prose(' La liquidità non ha un target: quelli degli strumenti si riducono in proporzione, e gli ordini non cambiano.'));
  }
  return base;
}

export function describeBalanceFooter(balance: PortfolioBalance): string {
  return balance.hasLeverage
    ? 'Ogni voce è misurata da sola. Gli strumenti a leva contano per il loro valore, non per l’esposizione.'
    : 'Ogni voce è misurata da sola: una in eccesso non copre quella che manca nella stessa classe.';
}

export function describeOrders(orders: PortfolioOrders, mode: PortfolioOrderMode, canOrder: boolean, amount: number, cashValue = 0): Narrative {
  if (!canOrder) return [prose('Ordini sospesi: prima classifica gli strumenti senza una voce.')];
  if (orders.orders.length === 0) {
    if (mode === 'rebalance') return [prose('Niente da spostare: ogni voce è entro la soglia.')];
    return [prose(amount > 0 ? 'Questa cifra resta in liquidità.' : 'Scrivi una cifra per vedere come dividerla.')];
  }
  const result: Narrative =
    mode === 'rebalance'
      ? [prose('Per riportare al target le voci fuori soglia.')]
      : [prose(mode === 'contribute' ? 'Dove mettere ' : 'Da dove prendere '), euro(amount), prose(mode === 'contribute' ? ', prima dove manca di più, senza vendere.' : ', prima da ciò che è sopra il target.')];
  // Only what is past its band is moved, so sales and purchases rarely match: the difference is said.
  const gap = mode === 'rebalance' ? orders.orders.reduce((sum, order) => sum + (order.action === 'COMPRA' ? order.amount : -order.amount), 0) : 0;
  if (gap >= 1) {
    result.push(prose(' Servono '), euro(gap), prose(' oltre a ciò che vendi: qui hai '), euro(cashValue), prose(' di liquidità.'));
  } else if (gap <= -1) {
    result.push(prose(' Avanzano '), euro(-gap), prose(', che restano in liquidità.'));
  }
  const tax = orders.saleTax?.tax ?? 0;
  if (tax > 0) {
    result.push(prose(' Tassa stimata sulle vendite: '), euro(tax), prose('.'));
  }
  return result;
}

export function buildTotalVerdict(input: {
  rows: Array<{ name: string; value: number }>;
  outsideValue: number;
  unassignedCount: number;
}): PageVerdictModel {
  const total = input.rows.reduce((sum, row) => sum + row.value, 0) + input.outsideValue;
  const parts = [...input.rows, ...(input.outsideValue > 0.5 ? [{ name: 'fuori dai portafogli', value: input.outsideValue }] : [])];
  return {
    headline: `${cachedFormatCurrencyEUR(total, true)} in ${plural(input.rows.length, 'portafoglio', 'portafogli')}`,
    tone: 'neutral',
    sentence: [
      ...parts.flatMap((part, index): Narrative => [prose(`${index === 0 ? '' : ', '}${part.name} `), euro(part.value)]),
      prose('.'),
      ...(input.unassignedCount > 0
        ? [prose(input.unassignedCount === 1 ? ' C’è un’operazione da assegnare.' : ` Ci sono ${input.unassignedCount} operazioni da assegnare.`)]
        : []),
    ],
  };
}

export function describeDistribution(distribution: WealthDistribution, included: boolean): Narrative {
  return included
    ? [prose('Come è diviso tutto, liquidità compresa: '), euro(distribution.baseValue), prose('.')]
    : [prose('Come sono divisi gli strumenti: '), euro(distribution.baseValue), prose('. La liquidità sta a parte: '), euro(distribution.cashValue), prose('.')];
}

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
