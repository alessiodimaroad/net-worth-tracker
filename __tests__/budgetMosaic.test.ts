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
  fitsWholeLabel,
  layoutMosaic,
  layoutReadableMosaic,
  worstAspect,
  buildCategoryEntries,
  summarizeMosaicTotals,
} from '@/lib/utils/budgetMosaic';
import { describeCategoryEntries, describeCellAria, describeCellChip, describeBudgetMosaic, describeExcludedLine, describeMosaicAnswer, describeUnbudgetedSpending } from '@/lib/utils/budgetMosaicNarrative';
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

function mosaic(rows: Expense[], items = ITEMS, ceiling: number | null = 2000) {
  return buildBudgetMosaic({ spending: collectMosaicSpending(rows, NOW), items, ceiling, budgetsOn: true });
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

describe('a category opened on its entries (D-CF47)', () => {
  const open = (categoryId: string, rows = fixture(), items = ITEMS, budgetsOn = true) => buildCategoryEntries(rows, { categoryId, items, budgetsOn, now: NOW });

  it('lists every entry per sub-category, the largest first, and adds up to its cell', () => {
    const alimentari = open('ali')!;
    expect(alimentari).toMatchObject({ name: 'Alimentari', used: 120, budget: 450 });
    expect(alimentari.groups.map((g) => [g.name, g.used, g.budget, g.entries.length])).toEqual([['Supermercato', 100, 300, 1], ['Mercato', 20, null, 1]]);
    expect(alimentari.used).toBe(cell(mosaic(fixture()), 'Alimentari').used);
    expect(narrativeToText(describeCategoryEntries(alimentari, true))).toBe('Alimentari: 120 € di 450 €, restano 330 €.');
  });

  it('puts the newest entry first, marks what is ahead, and lists «fuori dal budget» out of the total', () => {
    const rows = fixture([
      row({ amount: -10, date: day(25), categoryId: 'ali', categoryName: 'Alimentari', subCategoryId: 'mer', subCategoryName: 'Mercato' }),
      row({ amount: -40, date: day(5), categoryId: 'ali', categoryName: 'Alimentari', excludeFromBudget: true }),
    ]);
    const alimentari = open('ali', rows)!;
    expect(alimentari.used).toBe(130);
    const market = alimentari.groups.find((g) => g.name === 'Mercato')!;
    expect(market.entries.map((e) => [e.amount, e.ahead])).toEqual([[10, true], [20, false]]);
    const loose = alimentari.groups.find((g) => g.id === NO_SUBCATEGORY_ID)!;
    expect(loose).toMatchObject({ name: 'Senza sottocategoria', used: 0 });
    expect(loose.entries[0].excluded).toBe(true);
  });

  it('keeps a sub-category budget with no entry, and has nothing to open for an unknown category', () => {
    const items = [budget({ scope: 'subcategory', categoryId: 'cas', categoryName: 'Casa', subCategoryId: 'luc', subCategoryName: 'Luce', amount: 60 })];
    expect(open('cas', fixture(), items)).toMatchObject({ name: 'Casa', used: 0, budget: 60, groups: [{ name: 'Luce', budget: 60, entries: [] }] });
    expect(open('nope')).toBeNull();
  });

  it('says a category without a budget, and nothing of budgets in a closed period', () => {
    expect(narrativeToText(describeCategoryEntries(open('aff')!, true))).toBe('Affitto: 900 €, senza budget.');
    expect(narrativeToText(describeCategoryEntries(open('ali', fixture(), ITEMS, false)!, false))).toBe('Alimentari: 120 €.');
  });
});

describe('budgets only on the sub-categories (D-CF47)', () => {
  // Alimentari without a budget of its own: Supermercato 300 + Mercato 50 = 350, used 120.
  const items = [
    budget({ scope: 'subcategory', categoryId: 'ali', categoryName: 'Alimentari', subCategoryId: 'sup', subCategoryName: 'Supermercato', amount: 300 }),
    budget({ scope: 'subcategory', categoryId: 'ali', categoryName: 'Alimentari', subCategoryId: 'mer', subCategoryName: 'Mercato', amount: 50 }),
    budget({ scope: 'category', categoryId: 'bol', categoryName: 'Bollette', amount: 1200, period: 'annual' }),
  ];
  const m = mosaic(fixture(), items);

  it('reads their sum as the category budget', () => {
    expect(cell(m, 'Alimentari')).toMatchObject({ kind: 'budget', budget: 350, left: 230 });
  });

  it('says «senza budget», and «budget annuale» where the budget is the year\'s', () => {
    expect(describeCellChip(cell(m, 'Affitto'))).toEqual({ text: 'senza budget', tone: 'none' });
    expect(describeCellChip(cell(m, 'Bollette'))?.text).toBe('budget annuale');
    expect(describeCellChip(cell(m, 'Affitto'), false)).toBeNull();
    expect(plain(describeCellAria(cell(m, 'Affitto')))).toBe('Affitto 900 €, senza budget');
  });
});

describe('the totals (D-CF47)', () => {
  it('measures the spending against the sum of the budgets, and says what has none', () => {
    // Used 1.300; budgets 450 + 150 = 600; over 700; Affitto 900 + Bollette 100 = 1.000 without a budget.
    const totals = summarizeMosaicTotals(mosaic(fixture()))!;
    expect(totals).toEqual({ spent: 1300, budgets: 600, difference: 700, unbudgeted: 1000 });
    expect(narrativeToText(describeUnbudgetedSpending(totals)!)).toBe('Nel conto ci sono 1.000 € di categorie senza un budget mensile.');
  });

  it('has none without a monthly budget', () => {
    expect(summarizeMosaicTotals(mosaic(fixture(), []))).toBeNull();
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

it('keeps every small category on its own (D-CF47, no «Altre N»)', () => {
  const small = (id: string, amount: number) => row({ amount: -amount, date: day(7), categoryId: id, categoryName: id.toUpperCase() });
  const m = mosaic(fixture([small('x', 39), small('y', 10)]));
  expect(m.cells.map((c) => c.label)).toEqual(['Affitto', 'Alimentari', 'Ristoranti', 'Bollette', 'X', 'Y']);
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
    const m = mosaic(fixture(), ITEMS, null);
    expect(m.frame).toBeNull();
    expect(m.remaining).toBe(330);
    expect(narrativeToText(describeBudgetMosaic(m)!)).toBe('Nei budget restano 330 € ad Alimentari.');
  });

  it('nothing set, or a closed month: only where the money went', () => {
    const closed = buildBudgetMosaic({ spending: collectMosaicSpending(fixture(), NOW), items: ITEMS, ceiling: 2000, budgetsOn: false });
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
    const rows = buildBudgetRows(m);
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

describe('every cell readable (D-CF44)', () => {
  const item = (name: string, value: number, figure: string, chip: string | null) => ({ value, label: { name, figure, chip } });
  /** Invented figures in the shape of the report: eight categories, the last one worth 1% of the whole. */
  const MONTH = [
    item('Casa', 820, '810 di 820 €', '−144 €'),
    item('Altro', 300, '300 €', 'senza budget'),
    item('Tempo Libero & Svaghi', 290, '290 di 200 €', '−144 €'),
    item('Spesa Alimentare', 270, '130 di 270 €', '−144 €'),
    item('Abbonamenti & Trasporti', 130, '130 di 120 €', '−144 €'),
    item('Shopping Personale', 70, '40 di 70 €', '−144 €'),
    item('Salute', 20, '0 di 20 €', '−144 €'),
  ];

  it.each([300, 420, 640, 1340])('shows every whole label at %i px, inside the mosaic and with no overlap', (w) => {
    const { rects, height, whole } = layoutReadableMosaic(MONTH, 0, w, { min: 250, max: 640 }, 4);
    expect(whole).toBe(true);
    expect(rects).toHaveLength(MONTH.length);
    for (const r of rects) {
      expect(fitsWholeLabel(MONTH[r.index].label, r.w - 4, r.h - 4)).toBe(true);
      expect(r.x + r.w).toBeLessThanOrEqual(w + 0.01);
      expect(r.y + r.h).toBeLessThanOrEqual(height + 0.01);
    }
    expect(rects.reduce((sum, r) => sum + r.w * r.h, 0)).toBeCloseTo(w * height, 0);
  });

  it('leaves the areas in euro, and the height alone, when every label already fits', () => {
    const cells = [item('Casa', 600, '600 €', null), item('Svago', 400, '400 €', null)];
    const { rects, height } = layoutReadableMosaic(cells, 0, 600, { min: 250, max: 640 }, 4);
    expect(height).toBe(250);
    expect(rects.map((r) => Math.round(r.w * r.h))).toEqual([90000, 60000]);
  });

  it('grows before it lets the smallest category pass for a larger one (D-CF47)', () => {
    // At 640 px Salute is 1% of the month: the taller mosaic gives it less of the whole than the lowest one would.
    const share = (max: number) => {
      const { rects, height } = layoutReadableMosaic(MONTH, 0, 640, { min: 250, max }, 4);
      const r = rects.find((x) => MONTH[x.index].label.name === 'Salute')!;
      return { share: (r.w * r.h) / (640 * height), height };
    };
    expect(share(640).height).toBeGreaterThan(share(250).height);
    expect(share(640).share).toBeLessThan(share(250).share);
  });

  it('stays within the height the window has, largest category first, when the labels allow it (D-CF52)', () => {
    const names = ['Casa', 'Spesa', 'Viaggi', 'Trasporti', 'Regali', 'Svago', 'Bollette', 'Salute', 'Vestiti', 'Sport', 'Abbonamenti', 'Altro'];
    const values = [800, 430, 300, 200, 150, 145, 130, 100, 90, 60, 50, 25];
    const cells = names.map((name, i) => item(name, values[i], `${values[i]} di ${values[i]} €`, '−40 €'));
    const { rects, height, whole } = layoutReadableMosaic(cells, 100, 640, { min: 210, max: 610, fit: 256 }, 4);
    expect(whole).toBe(true);
    expect(height).toBeLessThanOrEqual(256);
    for (const r of rects) expect(fitsWholeLabel(cells[r.index].label, r.w - 4, r.h - 4)).toBe(true);
    // No two cells overlap, and the three largest categories keep their order and their size on the page.
    const covered = rects.reduce((sum, r) => sum + r.w * r.h, 0);
    expect(covered).toBeLessThan(640 * height);
    const area = (i: number) => { const r = rects.find((x) => x.index === i)!; return r.w * r.h; };
    expect(area(0)).toBeGreaterThan(area(1));
    expect(area(1)).toBeGreaterThan(area(2));
    expect(area(2)).toBeGreaterThan(Math.max(...values.slice(3).map((_, k) => area(k + 3))));
  });

  it('goes past that height only when nothing within it holds the labels', () => {
    const { height, whole } = layoutReadableMosaic(MONTH, 0, 200, { min: 210, max: 610, fit: 220 }, 4);
    expect(whole).toBe(true);
    expect(height).toBeGreaterThan(220);
  });

  it('draws forty categories, past the number of column layouts it tries', () => {
    const cells = Array.from({ length: 40 }, (_, i) => item(`Voce ${i}`, 1000 / (i + 1), '100 €', null));
    expect(layoutReadableMosaic(cells, 0, 900, { min: 210, max: 610, fit: 430 }, 4)).toMatchObject({ whole: true });
  });

  it('keeps the frame\'s empty space and says when nothing can hold the labels', () => {
    const { rects } = layoutReadableMosaic([item('Casa', 500, '500 €', null)], 500, 600, { min: 250, max: 640 }, 4);
    expect(rects).toHaveLength(1);
    expect(Math.round(rects[0].w * rects[0].h)).toBe(75000);
    expect(layoutReadableMosaic(MONTH, 0, 60, { min: 250, max: 640 }, 4)).toMatchObject({ whole: false, height: 250 });
  });

  it('names what is past a budget with «+» and what is left with «−», in words for a screen reader', () => {
    const base = { key: 'c', kind: 'budget', label: 'Svago', spent: 0, scheduled: 0, used: 126, budget: 270, left: 144, drawnLeft: 144, over: 0, size: 270, scheduledDays: [], categoryId: 'c' } as const;
    const cell = { ...base, scheduledDays: [] as number[] };
    const chipText = (c: typeof cell | object) => plain(describeCellChip({ ...cell, ...c })?.text ?? null);
    expect(describeCellChip(cell)?.tone).toBe('left');
    expect(chipText({})).toBe('−144 €');
    expect(plain(describeCellAria(cell))).toBe('Svago 126 di 270 €, restano 144 €');
    expect(chipText({ used: 286, budget: 200, left: 0, over: 86 })).toBe('+86 €');
    expect(chipText({ used: 270, left: 0 })).toBeNull();
    expect(chipText({ budget: null, left: 0 })).toBe('senza budget');
  });
});
