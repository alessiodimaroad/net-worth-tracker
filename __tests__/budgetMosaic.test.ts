/**
 * Tests for lib/utils/budgetMosaic.ts and lib/utils/budgetMosaicNarrative.ts (CF6, doc/cashflow-revisione/README.md
 * § 5.5, criteria § 10.4 worked out by hand).
 *
 * «Oggi» = 10 November 2026, ceiling 2.000 €. Rows (the fixture of § 10.1, with the budgets of § 10.4):
 *   02/11 Affitto 900 (fixed, no budget)
 *   03/11 Alimentari › Supermercato 100, 04/11 Alimentari › Mercato 20 — Alimentari budget 450, Supermercato 300
 *   06/11 Ristoranti 180 — budget 150
 *   05/11 Regalo 200 «Fuori dal budget»
 *   20/11 Bollette 100 (fixed, in the calendar)
 * Used in the ceiling = 900 + 120 + 180 + 100 = 1.300; the verdict's R = 2.000 − 1.200 − 100 = 700.
 */

import { describe, expect, it } from 'vitest';
import type { Expense } from '@/types/expenses';
import type { BudgetItem } from '@/types/budget';
import {
  NO_SUBCATEGORY_ID,
  buildAnnualMosaic,
  buildBudgetMosaic,
  buildBudgetRows,
  collectMosaicSpending,
  fitMosaicLabel,
  layoutMosaic,
  worstAspect,
  type MosaicScope,
} from '@/lib/utils/budgetMosaic';
import { describeBudgetMosaic, describeExcludedLine, describeMosaicAnswer } from '@/lib/utils/budgetMosaicNarrative';
import { narrativeToText as rawText } from '@/lib/utils/narrative';
import { resolveTrackingBudget } from '@/lib/utils/trackingBudget';

const NOW = new Date(2026, 10, 10, 12);
/** The figures carry a no-break space before «€»: compared as plain spaces. */
const narrativeToText = (n: Parameters<typeof rawText>[0]) => rawText(n).replace(/[\u00a0\u202f]/g, ' ');
const plain = (t: string | null) => t?.replace(/[\u00a0\u202f]/g, ' ') ?? null;
const day = (d: number, month = 10) => new Date(2026, month, d, 12);

function row(overrides: Partial<Expense> & { amount: number; date: Date }): Expense {
  return {
    id: crypto.randomUUID(),
    userId: 'u1',
    type: 'variable',
    categoryId: 'cat',
    categoryName: 'Spesa',
    currency: 'EUR',
    ...overrides,
    createdAt: overrides.date,
    updatedAt: overrides.date,
  } as Expense;
}

function fixture(extra: Expense[] = []): Expense[] {
  return [
    row({ type: 'variable', amount: -900, date: day(2), categoryId: 'aff', categoryName: 'Affitto' }),
    row({ amount: -100, date: day(3), categoryId: 'ali', categoryName: 'Alimentari', subCategoryId: 'sup', subCategoryName: 'Supermercato' }),
    row({ amount: -20, date: day(4), categoryId: 'ali', categoryName: 'Alimentari', subCategoryId: 'mer', subCategoryName: 'Mercato' }),
    row({ amount: -180, date: day(6), categoryId: 'ris', categoryName: 'Ristoranti' }),
    row({ amount: -200, date: day(5), categoryId: 'reg', categoryName: 'Regali', notes: 'Regalo', excludeFromBudget: true }),
    row({ type: 'variable', amount: -100, date: day(20), categoryId: 'bol', categoryName: 'Bollette' }),
    row({ type: 'income', amount: 3000, date: day(27), categoryId: 'sti', categoryName: 'Stipendio' }),
    ...extra,
  ];
}

let order = 0;
function budget(item: Partial<BudgetItem> & Pick<BudgetItem, 'scope' | 'amount'>): BudgetItem {
  return { id: `b${order++}`, kind: 'expense', period: 'monthly', order, ...item } as BudgetItem;
}

const ITEMS: BudgetItem[] = [
  budget({ scope: 'category', categoryId: 'ali', categoryName: 'Alimentari', amount: 450 }),
  budget({ scope: 'subcategory', categoryId: 'ali', categoryName: 'Alimentari', subCategoryId: 'sup', subCategoryName: 'Supermercato', amount: 300 }),
  budget({ scope: 'category', categoryId: 'ris', categoryName: 'Ristoranti', amount: 150 }),
];

function mosaic(rows: Expense[], scope: MosaicScope = { kind: 'all' }, items = ITEMS, ceiling: number | null = 2000) {
  return buildBudgetMosaic({ spending: collectMosaicSpending(rows, NOW), items, ceiling, budgetsOn: true, scope });
}

const cell = (m: ReturnType<typeof mosaic>, label: string) => {
  const found = m.cells.find((c) => c.label === label);
  if (!found) throw new Error(`no cell ${label}`);
  return found;
};

describe('the month mosaic (criterion 1)', () => {
  const m = mosaic(fixture());

  it('sizes every cell in euro: containers max(budget, used), full cells their use', () => {
    // Affitto 900 full; Alimentari max(450, 120) = 450; Ristoranti max(150, 180) = 180 with 30 red; Bollette 100 in the calendar.
    expect(cell(m, 'Affitto').size).toBe(900);
    expect(cell(m, 'Alimentari').size).toBe(450);
    expect(cell(m, 'Ristoranti').size).toBe(180);
    expect(cell(m, 'Ristoranti').over).toBe(30);
    expect(cell(m, 'Bollette')).toMatchObject({ size: 100, scheduled: 100, spent: 0, scheduledDays: [20] });
  });

  it('leaves the frame 2.000 − 900 − 450 − 180 − 100 = 370 empty, and every empty space is the verdict R = 700', () => {
    expect(m.free).toBeCloseTo(370, 6);
    expect(cell(m, 'Alimentari').left).toBe(330);
    // Alimentari 330 + frame 370 = 700.
    expect(m.remaining).toBeCloseTo(700, 6);
    const verdict = resolveTrackingBudget({ period: { kind: 'month', year: 2026, month: 11 }, rows: fixture(), now: NOW, ceiling: 2000, configKnown: true });
    expect(verdict.kind).toBe('budget');
    if (verdict.kind === 'budget') expect(m.remaining).toBeCloseTo(verdict.reading.remaining, 6);
  });

  it('orders the cells by area, the largest first', () => {
    expect(m.cells.map((c) => c.label)).toEqual(['Affitto', 'Alimentari', 'Ristoranti', 'Bollette']);
  });

  it('reads the frame and the containers with room', () => {
    expect(narrativeToText(describeBudgetMosaic(m)!)).toBe('Puoi spendere ancora 700 €: è il vuoto dentro il tetto. Alimentari ne ha 330 €; fuori dai budget 370 €.');
    expect(narrativeToText(describeMosaicAnswer(m))).toContain('700');
  });
});

describe('«Fuori dal budget» (criterion 2)', () => {
  it('keeps the gift out of the mosaic and says it in a line', () => {
    const spending = collectMosaicSpending(fixture(), NOW);
    expect(spending.categories.some((c) => c.name === 'Regali')).toBe(false);
    expect(plain(describeExcludedLine(spending.excluded, true))).toBe('Regalo 200 € (Regali) è fuori dal budget: non conta nel tetto.');
  });
});

describe('the drill into a category (criterion 3)', () => {
  const m = mosaic(fixture(), { kind: 'category', categoryId: 'ali' });

  it('makes the category budget the frame, the sub-category budget a container and the others full', () => {
    expect(m.frame).toEqual({ label: 'Alimentari', kind: 'budget', amount: 450 });
    expect(cell(m, 'Supermercato')).toMatchObject({ kind: 'budget', size: 300, left: 200 });
    expect(cell(m, 'Mercato')).toMatchObject({ kind: 'category', size: 20 });
    // 450 − 300 − 20 = 130 for the sub-categories without a budget; 200 + 130 = 330 left in Alimentari.
    expect(m.free).toBeCloseTo(130, 6);
    expect(m.remaining).toBeCloseTo(330, 6);
  });

  it('reads the category', () => {
    expect(narrativeToText(describeBudgetMosaic(m)!)).toBe('Alimentari: 120 € di 450 €, restano 330 €. Supermercato ne ha 200 €; per le sottocategorie senza budget 130 €.');
  });

  it('marks a category with sub-categories as drillable, one without as not', () => {
    const root = mosaic(fixture());
    expect(cell(root, 'Alimentari').drillable).toBe(true);
    expect(cell(root, 'Ristoranti').drillable).toBe(false);
  });

  it('frames a category without budget on what it used, with no empty space', () => {
    const rows = fixture([row({ amount: -30, date: day(7), categoryId: 'ris', categoryName: 'Ristoranti', subCategoryId: 'pra', subCategoryName: 'Pranzo' })]);
    const d = mosaic(rows, { kind: 'category', categoryId: 'ris' }, ITEMS.filter((i) => i.categoryId !== 'ris'));
    expect(d.frame).toEqual({ label: 'Ristoranti', kind: 'plain', amount: 210 });
    expect(d.remaining).toBe(0);
    expect(d.cells.find((c) => c.subCategoryId === NO_SUBCATEGORY_ID)?.label).toBe('Senza sottocategoria');
  });
});

describe('the ceiling exceeded (criterion 4)', () => {
  const m = mosaic(fixture([row({ amount: -800, date: day(8), categoryId: 'cas', categoryName: 'Casa' })]));

  it('lets 1.300 + 800 − 2.000 = 100 € out of the frame and drops the containers\' room', () => {
    expect(m.used).toBe(2100);
    expect(m.overFrame).toBe(100);
    expect(cell(m, 'Alimentari').size).toBe(120);
    expect(cell(m, 'Alimentari').drawnLeft).toBe(0);
    expect(m.vanished).toEqual([{ label: 'Alimentari', amount: 330 }]);
    expect(m.free).toBe(0);
  });

  it('names the budget room the ceiling no longer leaves', () => {
    expect(narrativeToText(describeBudgetMosaic(m)!)).toBe(
      'Il tetto di 2.000 € è superato di 100 €. Alimentari aveva ancora 330 € di budget, che il tetto non lascia più spendere.',
    );
    expect(narrativeToText(describeMosaicAnswer(m))).toContain('oltre di');
  });
});

describe('«Altre N» (criterion 5)', () => {
  const small = (id: string, amount: number) => row({ amount: -amount, date: day(7), categoryId: id, categoryName: id.toUpperCase() });

  it('keeps one small category (39 € < 2% of 2.000 = 40) on its own', () => {
    const m = mosaic(fixture([small('x', 39)]));
    expect(m.cells.some((c) => c.label === 'X')).toBe(true);
    expect(m.cells.some((c) => c.kind === 'others')).toBe(false);
  });

  it('merges two small ones into «Altre 2», but never one of 40 €', () => {
    const m = mosaic(fixture([small('x', 39), small('y', 10), small('z', 40)]));
    const others = m.cells.find((c) => c.kind === 'others')!;
    expect(others.label).toBe('Altre 2');
    expect(others.used).toBe(49);
    expect(others.members).toEqual([{ label: 'X', amount: 39 }, { label: 'Y', amount: 10 }]);
    expect(m.cells.some((c) => c.label === 'Z')).toBe(true);
  });

  it('never merges a cell in the calendar, nor a budget', () => {
    const m = mosaic(fixture([small('x', 5), row({ amount: -5, date: day(25), categoryId: 'w', categoryName: 'W' })]));
    expect(m.cells.some((c) => c.kind === 'others')).toBe(false);
  });
});

describe('the squarified layout (criterion 6)', () => {
  const W = 504;
  const H = 226;
  const lists = [
    [900, 450, 180, 100, 370],
    [850, 450, 220, 150, 64.5, 43, 30, 18, 75],
    [5, 4, 3, 2, 1, 1, 1],
    [1000],
    [300, 300, 300, 300],
  ];

  /** A single strip: every value a full-height column — the baseline the squarified layout must not be worse than. */
  function strip(values: number[]) {
    const total = values.reduce((a, b) => a + b, 0);
    let x = 0;
    return values.map((v, index) => {
      const w = (v / total) * W;
      const r = { index, x, y: 0, w, h: H };
      x += w;
      return r;
    });
  }

  for (const values of lists) {
    it(`tiles ${values.join(', ')} exactly, without overlap, no worse than a strip`, () => {
      const rects = layoutMosaic(values, W, H);
      expect(rects).toHaveLength(values.length);
      const area = rects.reduce((sum, r) => sum + r.w * r.h, 0);
      expect(Math.abs(area - W * H)).toBeLessThanOrEqual(0.5);
      const total = values.reduce((a, b) => a + b, 0);
      for (const r of rects) expect(r.w * r.h).toBeCloseTo((values[r.index] / total) * W * H, 3);
      for (let i = 0; i < rects.length; i++) {
        const a = rects[i];
        expect(a.x).toBeGreaterThanOrEqual(-1e-9);
        expect(a.y).toBeGreaterThanOrEqual(-1e-9);
        expect(a.x + a.w).toBeLessThanOrEqual(W + 1e-6);
        expect(a.y + a.h).toBeLessThanOrEqual(H + 1e-6);
        for (let j = i + 1; j < rects.length; j++) {
          const b = rects[j];
          const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          expect(ox <= 1e-6 || oy <= 1e-6).toBe(true);
        }
      }
      expect(worstAspect(rects)).toBeLessThanOrEqual(worstAspect(strip(values)) + 1e-9);
    });
  }
});

describe('P5: budgets with more room than the ceiling leaves (D-CF33)', () => {
  // Add 500 € without budget: used 1.800, the ceiling leaves 200, Alimentari still holds 330.
  const m = mosaic(fixture([row({ amount: -500, date: day(8), categoryId: 'cas', categoryName: 'Casa' })]));

  it('scales the containers\' room by 200 ÷ 330, so the frame is worth 2.000 again', () => {
    expect(m.squeezed).toBe(true);
    expect(m.free).toBe(0);
    expect(cell(m, 'Alimentari').left).toBe(330);
    expect(cell(m, 'Alimentari').drawnLeft).toBeCloseTo(200, 6);
    expect(m.cells.reduce((sum, c) => sum + c.size, 0)).toBeCloseTo(2000, 6);
    expect(m.remaining).toBeCloseTo(200, 6);
  });

  it('says why the white is smaller', () => {
    expect(narrativeToText(describeBudgetMosaic(m)!)).toBe(
      'Puoi spendere ancora 200 € nel tetto. Nei budget restano 330 € (Alimentari 330 €), ma il tetto ne lascia 200 €.',
    );
  });
});

describe('scenarios (§ 5.5 rule 6)', () => {
  it('only budgets: no frame, room only in the budgets', () => {
    const m = mosaic(fixture(), { kind: 'all' }, ITEMS, null);
    expect(m.frame).toBeNull();
    expect(m.remaining).toBe(330);
    expect(narrativeToText(describeBudgetMosaic(m)!)).toBe('Nei budget restano 330 € ad Alimentari.');
  });

  it('nothing set, or a closed month: only where the money went', () => {
    const closed = buildBudgetMosaic({ spending: collectMosaicSpending(fixture(), NOW), items: ITEMS, ceiling: 2000, budgetsOn: false, scope: { kind: 'all' } });
    expect(closed.frame).toBeNull();
    expect(closed.cells.every((c) => c.kind !== 'budget')).toBe(true);
    // 900 of 1.300 = 69%; the first three (900 + 180 + 120) = 92%.
    expect(narrativeToText(describeBudgetMosaic(closed)!)).toBe("Il 69% va in Affitto; le prime tre fanno il 92%.");
  });
});

describe('the year mosaic and the rows at 390', () => {
  it('fills an annual budget with the whole year, its calendar included', () => {
    const items = [budget({ scope: 'category', categoryId: 'via', categoryName: 'Viaggi', amount: 2500, period: 'annual' })];
    const rows = [
      row({ amount: -1500, date: day(10, 6), categoryId: 'via', categoryName: 'Viaggi' }),
      row({ amount: -300, date: day(10, 11), categoryId: 'via', categoryName: 'Viaggi' }),
    ];
    const cells = buildAnnualMosaic(collectMosaicSpending(rows, NOW), items);
    expect(cells).toHaveLength(1);
    expect(cells[0]).toMatchObject({ label: 'Viaggi', spent: 1500, scheduled: 300, size: 2500, left: 700 });
  });

  it('lists the budgets from the fullest and the rest without budget', () => {
    const m = mosaic(fixture());
    const rows = buildBudgetRows(m, collectMosaicSpending(fixture(), NOW));
    // Ristoranti 180/150 = 1,2 before Alimentari 120/450.
    expect(rows.budgets.map((r) => r.label)).toEqual(['Ristoranti', 'Alimentari']);
    expect(rows.unbudgeted.map((r) => r.label)).toEqual(['Affitto', 'Bollette']);
    expect(rows.unbudgetedTotal).toBe(1000);
  });
});

describe('the label fit', () => {
  it('carries name and figure, the name alone, or nothing', () => {
    expect(fitMosaicLabel('Affitto', 200, 200)).toBe('full');
    expect(fitMosaicLabel('Assicurazioni', 80, 30)).toBe('name');
    expect(fitMosaicLabel('Svago', 20, 30)).toBe('none');
  });
});
