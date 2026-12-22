/**
 * Tests for lib/utils/annualQuota.ts and its words in cashflowNarrative.ts (CF6b, doc/cashflow-revisione/README.md
 * § 5.5.1, criteria 7–16 of § 10.4 worked out by hand).
 *
 * Annual budgets: Viaggi 2.000, Casa 1.200, Regali 1.000, Salute 900, Abbigliamento 600, Formazione 300 = 6.000,
 * plus Casa › Manutenzione 400 (sub-category of a category that has a budget: not counted) and «Variabili» 5.000
 * (per type: not counted). «Oggi» = 14/12/2026. Spending of 2026 in those categories, per month:
 * gen 125, feb 80, mar 450, apr 260, mag 180, giu 300, lug 520, ago 1.650 (Viaggi 1.500 + Regali 150), set 240,
 * ott 610, nov 520. December: Regali 180 booked + 40 in the calendar, Abbigliamento 120, Salute 45.
 */

import { describe, expect, it } from 'vitest';
import type { Expense } from '@/types/expenses';
import type { BudgetItem } from '@/types/budget';
import { buildAnnualQuota } from '@/lib/utils/annualQuota';
import { describeAnnualQuota, describeQuotaBubble, describeQuotaHead } from '@/lib/utils/cashflowNarrative';
import { narrativeToText as rawText } from '@/lib/utils/narrative';

const NOW = new Date(2026, 11, 14, 12);
const plain = (t: string) => t.replace(/[  ]/g, ' ');
const text = (n: Parameters<typeof rawText>[0]) => plain(rawText(n));

function row(o: Partial<Expense> & { amount: number; date: Date }): Expense {
  return {
    id: crypto.randomUUID(),
    userId: 'u1',
    type: 'variable',
    categoryId: 'viaggi',
    categoryName: 'Viaggi',
    currency: 'EUR',
    ...o,
    createdAt: o.date,
    updatedAt: o.date,
  } as Expense;
}

const spend = (month: number, day: number, amount: number, categoryId = 'viaggi', name = 'Viaggi', extra: Partial<Expense> = {}) =>
  row({ amount: -amount, date: new Date(2026, month - 1, day, 12), categoryId, categoryName: name, ...extra });

let n = 0;
const annual = (o: Partial<BudgetItem> & Pick<BudgetItem, 'scope' | 'amount'>): BudgetItem =>
  ({ id: `a${n++}`, kind: 'expense', period: 'annual', order: n, ...o }) as BudgetItem;

const ITEMS: BudgetItem[] = [
  annual({ scope: 'category', categoryId: 'viaggi', categoryName: 'Viaggi', amount: 2000 }),
  annual({ scope: 'category', categoryId: 'casa', categoryName: 'Casa', amount: 1200 }),
  annual({ scope: 'category', categoryId: 'regali', categoryName: 'Regali', amount: 1000 }),
  annual({ scope: 'category', categoryId: 'salute', categoryName: 'Salute', amount: 900 }),
  annual({ scope: 'category', categoryId: 'abb', categoryName: 'Abbigliamento', amount: 600 }),
  annual({ scope: 'category', categoryId: 'form', categoryName: 'Formazione', amount: 300 }),
  annual({ scope: 'subcategory', categoryId: 'casa', categoryName: 'Casa', subCategoryId: 'man', subCategoryName: 'Manutenzione', amount: 400 }),
  // A legacy item over a whole type: the reader drops it at the boundary, the quota ignores it anyway.
  { ...annual({ scope: 'type', amount: 5000 }), expenseType: 'variable' } as unknown as BudgetItem,
];

/** Months January–November, one row per month in «viaggi» (or two for August), then December's own. */
function year(extra: Expense[] = []): Expense[] {
  const base: [number, number][] = [[1, 125], [2, 80], [3, 450], [4, 260], [5, 180], [6, 300], [7, 520], [9, 240], [10, 610], [11, 520]];
  return [
    ...base.map(([m, a]) => spend(m, 5, a)),
    spend(8, 5, 1500),
    spend(8, 6, 150, 'regali', 'Regali'),
    spend(12, 3, 180, 'regali', 'Regali'),
    spend(12, 20, 40, 'regali', 'Regali'),
    spend(12, 4, 120, 'abb', 'Abbigliamento'),
    spend(12, 5, 45, 'salute', 'Salute'),
    // Out of the quota: another category, an income.
    spend(12, 6, 999, 'altro', 'Altro'),
    row({ type: 'income', amount: 3000, date: new Date(2026, 11, 1, 12), categoryId: 'viaggi' }),
    ...extra,
  ];
}

describe('annualQuota — criteria 7–16 (§ 10.4)', () => {
  it('7. Q = 6.000 ÷ 12 = 500; the sub-category of a budgeted category and the per-type budget do not count', () => {
    const q = buildAnnualQuota(year(), ITEMS, 2026, 12, NOW)!;
    expect(q.quota).toBe(500);
    expect(q.yearTotal).toBe(6000);
    expect(q.categories).toBe(6);
    // Without Casa's budget the sub-category enters: (6.000 − 1.200 + 400) ÷ 12 = 433,33, shown «433 €».
    const noCasa = ITEMS.filter((i) => !(i.scope === 'category' && i.categoryId === 'casa'));
    const q2 = buildAnnualQuota(year(), noCasa, 2026, 12, NOW)!;
    expect(q2.quota).toBeCloseTo(433.333, 3);
    expect(plain(describeQuotaHead(q2))).toBe('433 € al mese · 5.200 € ÷ 12');
  });

  it('8. December: used 385, 115 left; since January 5.320 of 6.000', () => {
    // 180 + 40 + 120 + 45 = 385; 125+80+450+260+180+300+520+1.650+240+610+520+385 = 5.320.
    const q = buildAnnualQuota(year(), ITEMS, 2026, 12, NOW)!;
    const dec = q.months[11];
    expect(dec.used).toBe(385);
    expect(dec.scheduled).toBe(40);
    expect(q.left).toBe(115);
    expect(q.sinceJanuary).toBe(5320);
    expect(q.expected).toBe(6000);
    const { lead, advice } = describeAnnualQuota(q);
    expect(text(lead)).toBe('Dicembre: 385 € della quota di 500 €. Da gennaio 5.320 € su 6.000 €.');
    expect(advice).toBeNull();
  });

  it('9. a row «Fuori dal budget» leaves the month untouched', () => {
    const q = buildAnnualQuota(year([spend(12, 7, 250, 'regali', 'Regali', { excludeFromBudget: true })]), ITEMS, 2026, 12, NOW)!;
    expect(q.months[11].used).toBe(385);
  });

  it('10. August: 1.650 > 2Q, the bubble says +1.150 and the pace 3.565 of 4.000, 435 under', () => {
    const q = buildAnnualQuota(year(), ITEMS, 2026, 8, NOW)!;
    expect(q.months[7].used).toBe(1650);
    expect(q.months[7].parts.map((p) => [p.label, p.amount])).toEqual([['Viaggi', 1500], ['Regali', 150]]);
    expect(q.sinceJanuary).toBe(3565);
    expect(q.expected).toBe(4000);
    const bubble = describeQuotaBubble(q, 8, false);
    expect(bubble.title).toBe('Agosto');
    expect(bubble.rows.map((r) => [r.label, plain(r.value)])).toEqual([
      ['Speso nelle categorie annuali', '1.650 €'],
      ['Quota del mese', '500 €'],
      ['Sopra la quota', '+1.150 €'],
    ]);
    expect(plain(bubble.pace!)).toBe('Da gennaio a fine agosto 3.565 di 4.000 €: 435 € sotto.');
    expect(plain(describeQuotaBubble(q, 8, true).pace!)).toBe('Da gennaio a oggi 3.565 di 4.000 €: 435 € sotto.');
  });

  it('11. a month past its quota says it is an average', () => {
    // December + Casa 210: 385 + 210 = 595; since January 5.530.
    const q = buildAnnualQuota(year([spend(12, 8, 210, 'casa', 'Casa')]), ITEMS, 2026, 12, NOW)!;
    expect(q.months[11].used).toBe(595);
    expect(text(describeAnnualQuota(q).lead)).toBe(
      'Dicembre: 595 €, 95 € sopra la quota di 500 €. È una media: un mese di picco ci sta. Da gennaio 5.530 € su 6.000 €.',
    );
  });

  it('12. pace exceeded in August (2.485): 4.400 on 4.000, advice (6.000 − 4.400) ÷ 4 = 400 a month', () => {
    // August to 2.485: the 1.650 plus 835 more in Salute; 125+80+450+260+180+300+520+2.485 = 4.400.
    const q = buildAnnualQuota(year([spend(8, 9, 835, 'salute', 'Salute')]), ITEMS, 2026, 8, NOW)!;
    expect(q.sinceJanuary).toBe(4400);
    expect(q.overPace).toBe(400);
    expect(q.adviceMonthly).toBe(400);
    const { lead, advice } = describeAnnualQuota(q);
    expect(text(lead)).toContain('Da gennaio 4.400 € su 4.000 €: 400 € oltre il passo.');
    expect(plain(advice!.before + advice!.figure + advice!.after)).toBe(
      " Per restare nei budget dell'anno: 400 € al mese fino a dicembre.",
    );
  });

  it('13. year budgets exceeded (December at 6.300): said, with no advice', () => {
    // 5.320 − 385 + 1.365 = 6.300 → December 1.365.
    const q = buildAnnualQuota(year([spend(12, 9, 980, 'form', 'Formazione')]), ITEMS, 2026, 12, NOW)!;
    expect(q.sinceJanuary).toBe(6300);
    const { lead, advice } = describeAnnualQuota(q);
    expect(text(lead)).toContain("Da gennaio 6.300 € su 6.000 €: i budget dell'anno sono superati di 300 €.");
    expect(advice).toBeNull();
  });

  it('14. a single budget: Viaggi 2.000 → 167 € al mese, June 120 leaves 47', () => {
    const only = [ITEMS[0]];
    const q = buildAnnualQuota([spend(6, 3, 120)], only, 2026, 6, NOW)!;
    expect(q.quota).toBeCloseTo(166.667, 3);
    expect(plain(describeQuotaHead(q))).toBe('167 € al mese · 2.000 € ÷ 12');
    expect(q.left).toBeCloseTo(46.667, 3);
    expect(plain(describeQuotaBubble(q, 6, false).rows[2].value)).toBe('47 €');
  });

  it('15. no annual budget that counts → no row', () => {
    expect(buildAnnualQuota(year(), [ITEMS[7]], 2026, 12, NOW)).toBeNull();
    expect(buildAnnualQuota(year(), [], 2026, 12, NOW)).toBeNull();
  });

  it('a month after the chosen one says only its calendar', () => {
    const q = buildAnnualQuota([spend(12, 28, 120)], ITEMS, 2026, 11, NOW)!;
    const bubble = describeQuotaBubble(q, 12, false);
    expect(bubble.rows.map((r) => plain(r.value))).toEqual(['120 € della quota di 500 €']);
    expect(bubble.pace).toBeNull();
  });
});

describe('the running year\'s view (CF11, D-CF40)', () => {
  it('lights no month and says only the pace to today', () => {
    const quota = buildAnnualQuota(year(), ITEMS, 2026, 12, NOW, { lit: false })!;
    expect(quota.lit).toBe(false);
    expect(quota.sinceJanuary).toBe(5320);
    expect(text(describeAnnualQuota(quota).lead)).toBe('Da gennaio a oggi 5.320 € su 6.000 €.');
  });

  it('keeps a month period lit, as before', () => {
    expect(buildAnnualQuota(year(), ITEMS, 2026, 12, NOW)!.lit).toBe(true);
  });
});
