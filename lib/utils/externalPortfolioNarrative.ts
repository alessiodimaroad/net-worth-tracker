/** The words of a portfolio outside the wealth (doc/portafogli/README.md § Fase 2). */

import { cachedFormatCurrencyEUR, formatNumberIt, formatPercentageIt, isPrintedZero } from '@/lib/utils/formatters';
import type { Narrative, NarrativeSegment, PageVerdictModel } from '@/lib/utils/narrative';
import type { ExternalSummary } from '@/lib/utils/externalPortfolio';
import { describePortfolioStatus } from '@/lib/utils/portfolioNarrative';
import type { ExternalPrice, ExternalTrade } from '@/types/externalPortfolios';

const prose = (text: string): NarrativeSegment => ({ text });
const mono = (text: string): NarrativeSegment => ({ text, mono: true });

/** «6 mar 2026» from an ISO day. */
export function formatDay(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function signedEuro(value: number): string {
  const text = cachedFormatCurrencyEUR(Math.abs(value), true);
  return isPrintedZero(text) ? text : `${value > 0 ? '+' : '−'}${text}`;
}

export function signedPercent(value: number): string {
  const text = formatPercentageIt(Math.abs(value), 1);
  return isPrintedZero(text) ? text : `${value > 0 ? '+' : '−'}${text}`;
}

export const formatUnits = (units: number): string => units.toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 4 });
export const formatPrice = (eur: number): string => `${formatNumberIt(eur, eur < 1 ? 4 : 2)} €`;

export function buildExternalVerdict(summary: ExternalSummary): PageVerdictModel {
  const { portfolio, row: { balance }, value, gain, gainPct, contributed, pending } = summary;
  if (contributed <= 0 && value <= 0) {
    return portfolio.instruments.length === 0
      ? { headline: `${portfolio.name} è ancora vuoto`, tone: 'neutral', sentence: [prose('Aggiungi lo strumento che compri per questo piano, poi collega le spese già fatte: l’app ricostruisce le quote al prezzo di ogni giorno.')] }
      : { headline: `${portfolio.name} aspetta i versamenti`, tone: 'neutral', sentence: [prose('Collega le spese già fatte, oppure scegli «Versamento per» quando ne registri una nuova.')] };
  }
  const missing = pending.filter((trade) => trade.pending === 'missing').length;
  const status = describePortfolioStatus(balance);
  const sentence: Narrative = [
    prose('Hai versato '),
    mono(cachedFormatCurrencyEUR(contributed, true)),
    prose(gain >= 0 ? ': il guadagno è ' : ': il risultato è '),
    mono(`${signedEuro(gain)}${gainPct === null ? '' : ` (${signedPercent(gainPct)})`}`),
    prose(missing > 0 ? `. ${missing === 1 ? 'Un versamento è' : `${missing} versamenti sono`} senza prezzo: scrivilo a mano per contarne le quote.` : `. Rispetto al target: ${status}.`),
  ];
  return { headline: `${portfolio.name} vale ${cachedFormatCurrencyEUR(value, true)}`, tone: missing > 0 || !balance.canOrder ? 'warning' : 'neutral', sentence };
}

/** One operation's second line: where it comes from, and what is not certain about it. */
export function describeTrade(trade: ExternalTrade): string {
  const origin = trade.expenseId ? 'da una spesa' : 'registrata qui';
  const money = trade.expenseId ? ` di ${cachedFormatCurrencyEUR(trade.contributedEur ?? 0)}` : '';
  if (trade.instrumentId === null) return `${origin}${money} · resta in liquidità`;
  if (trade.pending === 'missing') return `${origin}${money} · prezzo non trovato`;
  if (trade.pending === 'waiting') return `${origin}${money} · aspetta il prezzo di borsa`;
  const price = `${formatUnits(trade.quantity)} quote a ${formatPrice(trade.priceEur)}`;
  if (trade.manuallyEdited) return `${price} · ${origin}, corretta a mano`;
  if (trade.provisional) return `${price} · ${origin}, prezzo provvisorio: si aggiorna alla chiusura`;
  if (trade.priceDay) return `${price} · ${origin}, prezzo del ${formatDay(trade.priceDay)}`;
  return `${price} · ${origin}`;
}

export function describePrice(price: ExternalPrice | undefined): string {
  if (!price) return 'senza prezzo';
  const source = { market: 'chiusura del', manual: 'scritto da te il', trade: 'dell’ultima operazione,' }[price.source];
  return `${formatPrice(price.eur)}, ${source} ${formatDay(price.day)}`;
}
