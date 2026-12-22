import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/utils/authFetch', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('@/lib/services/dashboardOverviewInvalidation', () => ({
  invalidateDashboardOverviewSummary: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  deleteField: vi.fn(),
}));

// The Firebase chain is mocked as in budgetNarrative.test.ts.
import type { BudgetItem } from '@/types/budget';
import type { ExpenseCategory } from '@/types/expenses';
import { validateBudgetAllocation } from '@/lib/utils/budgetUtils';
import { describeBudgetWindowCheck } from '@/lib/utils/budgetNarrative';
import { budgetRowLabel, buildBudgetItem, listBudgetChoices, orderSectionRows } from '@/lib/utils/budgetDraft';

const category = (id: string, name: string, type: ExpenseCategory['type'], subs: string[] = []): ExpenseCategory => ({
  id,
  userId: 'u',
  name,
  type,
  subCategories: subs.map((s) => ({ id: `${id}-${s}`, name: s })),
  createdAt: new Date(2026, 0, 1),
  updatedAt: new Date(2026, 0, 1),
});

const CATEGORIES = [
  category('cibo', 'Cibo', 'variable', ['Spesa', 'Ristoranti']),
  category('casa', 'Casa', 'variable', ['Affitto']),
  category('stip', 'Stipendio', 'income'),
];

const item = (over: Partial<BudgetItem> & Pick<BudgetItem, 'id' | 'scope'>): BudgetItem => ({
  kind: 'expense',
  period: 'monthly',
  amount: 100,
  order: 0,
  ...over,
});

const text = (n: ReturnType<typeof describeBudgetWindowCheck>) => n.map((s) => s.text).join('').replace(/ /g, ' ');

describe('the control line of «Tetto e budget» (§ 5.9)', () => {
  // Ceiling 2000, month budgets 450 + 150 = 600 → 2000 − 600 = 1400 left for the categories without a budget.
  it('says what is left of the ceiling', () => {
    const items = [item({ id: 'a', scope: 'category', categoryId: 'cibo', amount: 450 }), item({ id: 'b', scope: 'category', categoryId: 'casa', amount: 150 })];
    const line = text(describeBudgetWindowCheck(validateBudgetAllocation(items, 2000)));
    expect(line).toMatch(/^Restano 1\.400,?\d* ?€ del tetto per le categorie senza budget\.$/);
  });

  // 1500 + 600 = 2100 against 2000 → over by 100.
  it('says by how much the budgets exceed the ceiling, and refuses to save', () => {
    const items = [item({ id: 'a', scope: 'category', categoryId: 'cibo', amount: 1500 }), item({ id: 'b', scope: 'category', categoryId: 'casa', amount: 600 })];
    const validation = validateBudgetAllocation(items, 2000);
    expect(validation.valid).toBe(false);
    expect(text(describeBudgetWindowCheck(validation))).toMatch(/^I budget del mese superano il tetto di 100,?\d* ?€\.$/);
  });

  it('has nothing to leave without a ceiling', () => {
    expect(text(describeBudgetWindowCheck(validateBudgetAllocation([], undefined)))).toBe('Senza un tetto i budget non hanno un limite complessivo.');
  });
});

describe('listBudgetChoices', () => {
  it('offers categories and subcategories, never a type, of a month list, minus the targets that already hold a budget', () => {
    const items = [item({ id: 'c', scope: 'category', categoryId: 'cibo' })];
    const labels = listBudgetChoices('monthly', CATEGORIES, items).map((c) => c.label);
    expect(labels).toEqual(['Casa', 'Cibo › Spesa', 'Cibo › Ristoranti', 'Casa › Affitto']);
  });

  it('offers only income categories to the income targets, and no type', () => {
    expect(listBudgetChoices('income', CATEGORIES, []).map((c) => c.label)).toEqual(['Stipendio']);
  });
});

describe('orderSectionRows and buildBudgetItem', () => {
  it('prints «Tutte le entrate» first and each subcategory right under its category', () => {
    const rows = [
      item({ id: 's2', scope: 'subcategory', categoryId: 'cibo', categoryName: 'Cibo', subCategoryId: 'cibo-Ristoranti', subCategoryName: 'Ristoranti', order: 3 }),
      item({ id: 'k', scope: 'category', categoryId: 'casa', categoryName: 'Casa', order: 1 }),
      item({ id: 'c', scope: 'category', categoryId: 'cibo', categoryName: 'Cibo', order: 0 }),
      item({ id: 't', scope: 'type', expenseType: 'income', order: 2 }),
      item({ id: 's1', scope: 'subcategory', categoryId: 'cibo', categoryName: 'Cibo', subCategoryId: 'cibo-Spesa', subCategoryName: 'Spesa', order: 4 }),
      item({ id: 'y', period: 'annual', scope: 'category', categoryId: 'casa', categoryName: 'Casa' }),
    ];
    expect(orderSectionRows(rows, 'monthly', CATEGORIES).map((r) => r.id)).toEqual(['t', 'c', 's1', 's2', 'k']);
    expect(budgetRowLabel(rows[3])).toBe('Tutte le entrate');
  });

  it('builds a new item after the last order of its kind and period', () => {
    const existing = [item({ id: 'c', scope: 'category', categoryId: 'cibo', order: 4 }), item({ id: 'y', period: 'annual', scope: 'category', categoryId: 'casa', order: 9 })];
    const choice = listBudgetChoices('monthly', CATEGORIES, existing).find((c) => c.label === 'Casa › Affitto')!;
    const built = buildBudgetItem(choice, 'monthly', 700, existing, 'new');
    expect(built).toMatchObject({ id: 'new', kind: 'expense', period: 'monthly', scope: 'subcategory', categoryId: 'casa', subCategoryId: 'casa-Affitto', amount: 700, order: 5 });
  });
});
