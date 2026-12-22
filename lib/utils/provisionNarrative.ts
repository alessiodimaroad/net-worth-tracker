/**
 * The words of the accantonamenti (doc/guide/accantonamenti.md, D-CF43): what an accrual does, what a covered
 * expense counts and pays, the leftover, the refusals and the neutral note under a budget it kept from being
 * exceeded. The figures are `provisions.ts`'s.
 */

import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { getItalyMonthYear } from '@/lib/utils/dateHelpers';
import { type AppliedProvisions, type ProvisionRefusal, type ProvisionSummary, coveredAmountOf, cashAmountOf } from '@/lib/utils/provisions';
import type { AvoidedOverrun } from '@/lib/utils/provisionBudget';
import type { Expense } from '@/types/expenses';

export const PROVISION_LABEL = 'Accantonamento';
export const PROVISION_CHIP = 'Accantonato';
export const PROVISION_TYPE_DESCRIPTION = 'Una spesa futura che vuoi contare già ora';

const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

/** «400 €», «12,50 €»: the cents only when there are any. */
const euro = (value: number): string => cachedFormatCurrencyEUR(value, Number.isInteger(Math.round(value * 100) / 100));

const monthName = (date: Date): string => MONTHS[getItalyMonthYear(date).month - 1];
/** «a marzo», «ad aprile». */
const inMonth = (date: Date): string => `${/^[ao]/.test(monthName(date)) ? 'ad' : 'a'} ${monthName(date)}`;
/** «dicembre 2026» */
const monthAndYear = (date: Date): string => `${monthName(date)} ${getItalyMonthYear(date).year}`;

/** The name of a provision row: its note, or its category. */
export function provisionName(row: Pick<Expense, 'notes' | 'categoryName'>): string {
  return row.notes?.trim() || row.categoryName;
}

/** «marzo 2027» from '2027-03'; null when there is none. */
export function describeDueMonth(due: string | undefined): string | null {
  const match = /^(\d{4})-(\d{2})$/.exec(due ?? '');
  const name = match ? MONTHS[Number(match[2]) - 1] : undefined;
  return match && name ? `${name} ${match[1]}` : null;
}

/** The form's idle reading for an accrual. */
export function describeAccrualIntent(date: Date | undefined): string {
  return date
    ? `Conta nelle spese di ${monthName(date)}. Nessun conto si muove.`
    : 'Conta nelle spese del mese. Nessun conto si muove.';
}

/** «Spesa 500 €: 400 € già accantonati, 100 € contano a marzo. Dal conto escono 500 €.» */
export function describeAppliedProvisions(total: number, applied: AppliedProvisions, date: Date, hasAccount: boolean): string {
  const counted =
    applied.counted > 0
      ? `${euro(applied.counted)} ${applied.counted === 1 ? 'conta' : 'contano'} ${inMonth(date)}`
      : `niente conta ${inMonth(date)}`;
  const account = hasAccount ? ` Dal conto escono ${euro(total)}.` : '';
  return `Spesa ${euro(total)}: ${euro(applied.covered)} già accantonati, ${counted}.${account}`;
}

/** «Avanzano 100 €.» */
export function describeLeftover(amount: number): string {
  return amount === 1 ? 'Avanza 1 €.' : `Avanzano ${euro(amount)}.`;
}

/** What each choice for a leftover does, said before it is confirmed. */
export function describeLeftoverChoice(choice: 'keep' | 'release' | 'move', amount: number, accrual: Pick<Expense, 'date' | 'categoryName'>, target: string | null): string {
  const month = monthAndYear(accrual.date);
  if (choice === 'release') return `Le spese di ${month} scendono di ${euro(amount)}, e il risparmio di quel mese sale di altrettanto.`;
  if (choice === 'move') {
    return target
      ? `A ${month} ${euro(amount)} passano da ${accrual.categoryName} a ${target}: il totale del mese non cambia.`
      : `Scegli la categoria: ${euro(amount)} restano accantonati nello stesso mese, ${month}.`;
  }
  return 'Restano accantonati per un altro pagamento.';
}

/** The second line of a covered expense: «400 € da accantonamento · 100 € nel mese». */
export function describeCoveredRow(row: Expense): string | null {
  if (row.provision !== 'use') return null;
  const counted = Math.abs(row.amount);
  return `${euro(coveredAmountOf(row))} da accantonamento · ${counted > 0 ? `${euro(counted)} nel mese` : 'niente nel mese'}`;
}

/** What a list prints for a row: the price really paid, also when an accrual covered part of it. */
export function displayAmountOf(row: Expense): number {
  return Math.abs(row.provision === 'use' ? cashAmountOf(row) : row.amount);
}

/** «Auto · per marzo 2027 · usati 300 € di 400 €» */
export function describeProvisionRow(item: ProvisionSummary): string {
  const due = describeDueMonth(item.row.provisionDue);
  return [
    item.row.notes?.trim() ? item.row.categoryName : null,
    due ? `${item.overdue ? 'era per' : 'per'} ${due}` : `da ${monthAndYear(item.row.date)}`,
    item.used > 0 ? `usati ${euro(item.used)} di ${euro(item.accrued)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The tile's reading. */
export function describeProvisionsReading(items: readonly ProvisionSummary[], total: number): string {
  const overdue = items.filter((item) => item.overdue);
  const base = `${euro(total)} ${total === 1 ? 'è' : 'sono'} già nelle spese e ancora sui conti.`;
  if (overdue.length === 0) return base;
  if (overdue.length === 1) return `${base} ${provisionName(overdue[0].row)}: il mese previsto è passato.`;
  return `${base} Per ${overdue.length} accantonamenti il mese previsto è passato.`;
}

/**
 * The neutral line under the budgets (D-CF43): «Auto: senza l'accantonamento avresti superato il budget di 50 €.»,
 * or, in the month the money is set aside, what of an overrun is only set aside.
 */
export function describeAvoidedOverrun(item: AvoidedOverrun): string {
  const subject = item.label === null ? '' : `${item.label}: `;
  const limit = item.label === null ? 'il tetto' : 'il budget';
  if (item.kind === 'accrued') return `${item.label ?? 'Tetto superato'}: di quanto speso, ${euro(item.amount)} sono accantonati.`;
  const sentence = `senza l’accantonamento avresti superato ${limit} di ${euro(item.amount)}.`;
  return subject ? `${subject}${sentence}` : `${sentence[0].toUpperCase()}${sentence.slice(1)}`;
}

/** A refused write, in the reader's words. */
export function describeProvisionRefusal(refusal: ProvisionRefusal): string {
  switch (refusal.kind) {
    case 'gone':
      return 'L’accantonamento scelto non esiste più: riapri la finestra e riprova.';
    case 'too-much':
      return `Nell’accantonamento restano ${euro(refusal.available)}: riapri la finestra e riprova.`;
    case 'below-used':
      return `Di questo accantonamento sono già stati usati ${euro(refusal.used)}: l’importo non può scendere sotto.`;
    case 'in-use': {
      const { month, year } = getItalyMonthYear(refusal.use.date);
      return `Lo usa la spesa «${provisionName(refusal.use)}» di ${MONTHS[month - 1]} ${year}: prima togli da lì l’accantonamento.`;
    }
    case 'type':
      return 'La categoria ha accantonamenti o spese che li usano: può restare solo tra le spese.';
  }
}
