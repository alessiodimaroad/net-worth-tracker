/**
 * The budgets over a whole spending type are retired (D-CF42): `getBudgetConfig` leaves them out of the
 * items, names them for «Tetto e budget», and what the window saves has none. Figures invented.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

let stored: Record<string, unknown> | null = null;

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: () => ({}),
  getDoc: async () => ({ exists: () => stored !== null, data: () => stored }),
  setDoc: vi.fn(),
  Timestamp: { now: () => new Date() },
  serverTimestamp: () => new Date(),
}));

import { getBudgetConfig } from '@/lib/services/budgetService';
import { describeRetiredBudgets } from '@/lib/utils/budgetNarrative';

const text = (value: string) => value.replace(/[\u00a0\u202f]/g, ' ');

beforeEach(() => {
  stored = null;
});

describe('getBudgetConfig', () => {
  it('drops the type budgets, keeps categories and the income target, and names the dropped ones', async () => {
    stored = {
      userId: 'u1',
      overallMonthlyAmount: 1900,
      items: [
        { id: 'a', kind: 'expense', scope: 'type', expenseType: 'variable', period: 'monthly', amount: 900, order: 0 },
        // Written before `amount` existed.
        { id: 'b', scope: 'type', expenseType: 'fixed', monthlyAmount: 700, order: 1 },
        { id: 'c', kind: 'expense', scope: 'category', categoryId: 'casa', period: 'monthly', amount: 400, order: 2 },
        { id: 'd', kind: 'income', scope: 'type', expenseType: 'income', period: 'monthly', amount: 2500, order: 3 },
      ],
    };
    const config = await getBudgetConfig('u1');
    expect(config?.items.map((i) => i.id)).toEqual(['c', 'd']);
    expect(config?.overallMonthlyAmount).toBe(1900);
    expect(config?.retired).toEqual([
      { label: 'Spese variabili', amount: 900 },
      { label: 'Spese fisse', amount: 700 },
    ]);
  });

  it('has nothing to name when the document holds none', async () => {
    stored = { userId: 'u1', items: [{ id: 'c', kind: 'expense', scope: 'category', categoryId: 'casa', period: 'monthly', amount: 400, order: 0 }] };
    expect((await getBudgetConfig('u1'))?.retired).toEqual([]);
  });
});

describe('describeRetiredBudgets', () => {
  it('names one or more, with their amounts', () => {
    expect(text(describeRetiredBudgets([{ label: 'Spese variabili', amount: 900 }]))).toBe(
      "Il budget per tipo di spesa non c'è più: Spese variabili 900 €. Se ti serve, mettilo su una categoria.",
    );
    expect(text(describeRetiredBudgets([{ label: 'Spese variabili', amount: 900 }, { label: 'Debiti', amount: 300 }]))).toBe(
      'I budget per tipo di spesa non ci sono più: Spese variabili 900 € · Debiti 300 €. Se ti servono, mettili sulle categorie.',
    );
  });
});
