/** The words of the Panoramica's «Portafogli» tile. Light on purpose: the page's first bundle carries it. */

import { MONTH_NAMES } from '@/lib/constants/months';
import { cachedFormatCurrencyEUR, formatSignedEuro, isPrintedZero } from '@/lib/utils/formatters';
import type { Narrative, NarrativeSegment } from '@/lib/utils/narrative';
import type { PortfolioPulse, PortfolioPulseRow } from '@/lib/utils/portfolioPulse';

const shortMonth = ({ year, month }: { year: number; month: number }) => `${MONTH_NAMES[month - 1].slice(0, 3).toLowerCase()} ${year}`;

function euro(value: number): NarrativeSegment {
  const text = formatSignedEuro(value);
  return { text, mono: true, ...(isPrintedZero(text) ? {} : { sign: value > 0 ? ('positive' as const) : ('negative' as const) }) };
}

const ownRows = (pulse: PortfolioPulse) => pulse.rows.filter((row) => row.status !== null);

/** «Medio termine guadagna +1.728 €, Lungo termine perde −320 €.» — with more than two, how many of each. */
export function describePortfolioPulse(pulse: PortfolioPulse): Narrative {
  const measured = ownRows(pulse).flatMap((row) => (row.gain === null ? [] : [{ name: row.name, gain: row.gain }]));
  if (measured.length === 0) return [{ text: 'Il guadagno si vede quando un portafoglio ha almeno un acquisto e il prezzo dei suoi strumenti.' }];
  if (measured.length <= 2) {
    return [
      ...measured.flatMap(({ name, gain }, index): Narrative => {
        const lead = index === 0 ? '' : ', ';
        if (isPrintedZero(cachedFormatCurrencyEUR(gain, true))) return [{ text: `${lead}${name} è in pari` }];
        return [{ text: `${lead}${name} ${gain > 0 ? 'guadagna' : 'perde'} ` }, { ...euro(gain), text: cachedFormatCurrencyEUR(Math.abs(gain), true) }];
      }),
      { text: '.' },
    ];
  }
  const total = measured.reduce((sum, row) => sum + row.gain, 0);
  const gaining = measured.filter((row) => row.gain > 0 && !isPrintedZero(cachedFormatCurrencyEUR(row.gain, true))).length;
  return [{ text: String(gaining), mono: true }, { text: ` portafogli su ${measured.length} in guadagno, ` }, euro(total), { text: ' in tutto.' }];
}

/** Under the name: the status on its own target and since when the gain is measured. */
export function describePulseRow(row: PortfolioPulseRow): string {
  const parts = [row.status, row.from ? `da ${shortMonth(row.from)}` : null, row.until ? `fino a ${shortMonth(row.until)}, poi manca un prezzo` : null];
  return parts.filter(Boolean).join(' · ');
}

/** The closed row's answer in the landscape index: what the portfolios gained together. */
export function answerPortfolioPulse(pulse: PortfolioPulse): Narrative | null {
  const measured = ownRows(pulse).flatMap((row) => (row.gain === null ? [] : [row.gain]));
  return measured.length > 0 ? [euro(measured.reduce((sum, gain) => sum + gain, 0))] : null;
}
