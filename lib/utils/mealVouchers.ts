/**
 * Buoni pasto (owner, 2026-12-24): a cash account can hold meal vouchers instead of euro. The account keeps its balance in
 * euro like any other; this module says how many vouchers that balance is, and of which face value.
 *
 * The face value changes over time (5,50 € until a day, 10,00 € from it on), so an account carries a list of values, each
 * with the day it starts. How many of each are left needs no counter of its own: the oldest vouchers are spent first, so
 * what is left is made of the LAST ones credited. Going back from today, each value keeps at most what was credited while
 * it was in force, and the first value takes the rest — a balance typed by hand included.
 *
 * SDK-free.
 */

import type { MealVoucherValue } from '@/types/assets';
import { appliedBalanceEffectsOf, type SettlementRow } from '@/lib/utils/cashSettlement';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';
import type { Narrative } from '@/lib/utils/narrative';
import { formatCurrency } from '@/lib/utils/formatters';

/** The vouchers of one face value still on the account. */
export interface VoucherBatch {
  value: number;
  count: number;
}

export interface VoucherCount {
  /** Newest value last, the ones at zero dropped. */
  batches: VoucherBatch[];
  count: number;
  /** Euro that make no whole voucher (a purchase paid partly in cash, a balance typed by hand). */
  rest: number;
}

const cents = (value: number) => Math.round(value * 100);

/** The values in force order: the first one has no start (it covers everything before the second). */
export function orderVoucherValues(values: readonly MealVoucherValue[]): MealVoucherValue[] {
  return [...values].filter((item) => cents(item.value) > 0).sort((a, b) => (a.from ?? '').localeCompare(b.from ?? ''));
}

/** Whether counting needs the account's movements: with one value alone the balance is enough. */
export function needsVoucherCredits(values: readonly MealVoucherValue[] | undefined): boolean {
  return (values?.length ?? 0) > 1;
}

export function countMealVouchers(assetId: string, balance: number, values: readonly MealVoucherValue[], rows: readonly (SettlementRow & { date: Date })[], today: string): VoucherCount {
  // A value that starts tomorrow is not in force yet.
  const inForce = orderVoucherValues(values).filter((item, index) => index === 0 || (item.from ?? '') <= today);
  let left = Math.max(cents(balance), 0);
  const batches: VoucherBatch[] = [];
  let rest = 0;
  for (let i = inForce.length - 1; i >= 0; i -= 1) {
    const { value, from = '' } = inForce[i];
    const until = inForce[i + 1]?.from ?? '9999-12-31';
    let amount = left;
    if (i > 0) {
      const credited = rows.reduce((sum, row) => {
        const day = getItalyDateIso(row.date);
        if (day < from || day >= until) return sum;
        return appliedBalanceEffectsOf(row).reduce((s, effect) => (effect.assetId === assetId && effect.delta > 0 ? s + cents(effect.delta) : s), sum);
      }, 0);
      amount = Math.min(left, credited);
    }
    left -= amount;
    const count = Math.floor(amount / cents(value));
    rest += amount - count * cents(value);
    if (count > 0) batches.unshift({ value, count });
  }
  return { batches, count: batches.reduce((sum, batch) => sum + batch.count, 0), rest: rest / 100 };
}

/** «47 buoni pasto». */
export function describeVoucherTotal(count: number): string {
  return count === 0 ? 'Nessun buono pasto' : `${count} ${count === 1 ? 'buono pasto' : 'buoni pasto'}`;
}

/** «40 da 5,50 € · 7 da 10,00 €», with the euro that make no whole voucher. */
export function describeVoucherBatches({ batches, rest }: VoucherCount): Narrative {
  const out: Narrative = batches.flatMap((batch, index) => [
    { text: `${index > 0 ? ' · ' : ''}${batches.length > 1 ? `${batch.count} da ` : 'da '}` },
    { text: formatCurrency(batch.value), mono: true },
  ]);
  if (rest > 0) out.push({ text: batches.length > 0 ? ' e altri ' : 'restano ' }, { text: formatCurrency(rest), mono: true });
  return out;
}

/** A row as typed in the form: strings, because a half-typed figure is not a number yet. */
export interface VoucherValueDraft {
  value: string;
  from: string;
}

const typedValue = (text: string) => Number(text.replace(',', '.'));

/** What is wrong with the typed rows, or null when they can be saved. */
export function voucherDraftProblem(drafts: readonly VoucherValueDraft[]): string | null {
  if (drafts.length === 0) return 'Scrivi quanto vale un buono';
  for (const [index, draft] of drafts.entries()) {
    if (!(cents(typedValue(draft.value)) > 0)) return 'Scrivi quanto vale un buono';
    if (index === 0) continue;
    if (!draft.from) return 'Scrivi da quando vale il nuovo importo';
    if (index > 1 && draft.from <= drafts[index - 1].from) return 'Ogni nuovo valore parte dopo il precedente';
  }
  return null;
}

/** The rows to save: the first value has no start. Call it on drafts without a problem. */
export function voucherValuesFromDraft(drafts: readonly VoucherValueDraft[]): MealVoucherValue[] {
  return drafts.map((draft, index) => (index === 0 ? { value: cents(typedValue(draft.value)) / 100 } : { value: cents(typedValue(draft.value)) / 100, from: draft.from }));
}

export function voucherDraftFromValues(values: readonly MealVoucherValue[] | undefined): VoucherValueDraft[] {
  return orderVoucherValues(values ?? []).map((item) => ({ value: String(item.value).replace('.', ','), from: item.from ?? '' }));
}
