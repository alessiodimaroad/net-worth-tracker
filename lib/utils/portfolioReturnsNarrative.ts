/** The words of the portfolios' returns (Rendimenti's tile, the periodic email): figures from `portfolioReturns.ts`, never recomputed. */

import type { Narrative, NarrativeSegment } from '@/lib/utils/narrative';
import { OUTSIDE_LABEL } from '@/lib/constants/portfolioModels';
import { ANSWER_MAX_CHARS, signedPercent } from '@/lib/utils/performanceNarrative';
import type { PortfolioReturn, PortfolioReturnMonth } from '@/lib/utils/portfolioReturns';
import { OUTSIDE } from '@/lib/utils/portfolioSlices';
import { MONTH_NAMES_SHORT } from '@/lib/utils/period';

export interface NamedPortfolioReturn extends PortfolioReturn {
  name: string;
}

/** The rows with the name the reader gave them. */
export function namePortfolioReturns(rows: readonly PortfolioReturn[], portfolios: ReadonlyArray<{ id: string; name: string }>): NamedPortfolioReturn[] {
  const names = new Map(portfolios.map((portfolio) => [portfolio.id, portfolio.name]));
  return rows.map((row) => ({ ...row, name: row.portfolioId === OUTSIDE ? OUTSIDE_LABEL : (names.get(row.portfolioId) ?? '') }));
}

const shortMonth = ({ year, month }: PortfolioReturnMonth) => `${MONTH_NAMES_SHORT[month - 1].toLowerCase()} ${year}`;

function percent(value: number): NarrativeSegment {
  const text = signedPercent(value);
  const sign = text.startsWith('+') ? 'positive' : text.startsWith('−') ? 'negative' : null;
  return { text, mono: true, ...(sign ? { sign } : {}) };
}

/** «Lungo termine ha reso di più: +5,2%, contro +2,1% di Medio termine.» What is outside every portfolio is not in the race. */
export function describePortfolioReturns(rows: readonly NamedPortfolioReturn[]): Narrative {
  const measured = rows.flatMap((row) => (row.portfolioId !== OUTSIDE && row.returnPct !== null ? [{ name: row.name, value: row.returnPct }] : [])).sort((a, b) => b.value - a.value);
  if (measured.length === 0) return [{ text: 'Nessun portafoglio ha un rendimento misurabile nel periodo.' }];
  const best = measured[0];
  const worst = measured[measured.length - 1];
  if (measured.length === 1) return [{ text: `${best.name} ha reso ` }, percent(best.value), { text: '.' }];
  if (signedPercent(best.value) === signedPercent(worst.value)) return [{ text: `${measured.length === 2 ? 'Entrambi' : 'Tutti'} hanno reso ` }, percent(best.value), { text: '.' }];
  if (measured.length === 2) {
    return [{ text: `${best.name} ha reso di più: ` }, percent(best.value), { text: ', contro ' }, percent(worst.value), { text: ` di ${worst.name}.` }];
  }
  return [{ text: 'Da ' }, percent(best.value), { text: ` di ${best.name} a ` }, percent(worst.value), { text: ` di ${worst.name}.` }];
}

/** «Lungo termine +5,2%», the best one, for the closed row in the landscape index; null past its length. */
export function answerPortfolioReturns(rows: readonly NamedPortfolioReturn[]): Narrative | null {
  const measured = rows.flatMap((row) => (row.portfolioId !== OUTSIDE && row.returnPct !== null ? [{ name: row.name, value: row.returnPct }] : [])).sort((a, b) => b.value - a.value);
  if (measured.length === 0) return null;
  const figure = percent(measured[0].value);
  return measured[0].name.length + 1 + figure.text.length <= ANSWER_MAX_CHARS ? [{ text: measured[0].name }, figure] : null;
}

/** What the figure of one row does not cover, or null when it covers the whole period. */
export function describeReturnCoverage(row: PortfolioReturn, periodStart: PortfolioReturnMonth): string | null {
  const parts: string[] = [];
  const opensLater = row.from.year * 12 + row.from.month > periodStart.year * 12 + periodStart.month;
  if (row.startsLate) parts.push(`misurato da ${shortMonth(row.from)}, prima manca un prezzo`);
  else if (opensLater) parts.push(`da ${shortMonth(row.from)}`);
  if (row.joinedMonths > 0) parts.push(`${row.joinedMonths} ${row.joinedMonths === 1 ? 'mese' : 'mesi'} senza prezzi, ${row.joinedMonths === 1 ? 'unito' : 'uniti'} al successivo`);
  if (row.endsEarly) parts.push(`fino a ${shortMonth(row.to)}, poi manca un prezzo`);
  return parts.length > 0 ? parts.join(' · ') : null;
}
