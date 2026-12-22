/**
 * «Rinnova» and «Annulla» of the tile «Da controllare» (doc/promemoria-ricorrenze § 5.5, § 5.4, D-PR16,
 * D-PR17): the renewal writes `term` rows into the SAME series copied from its LAST row (a corrected
 * amount, the fee); the undo puts the SAME documents back, the settlement recomputed from today.
 *
 * Firestore is mocked at the module boundary like `expenseServiceParents.test.ts`. Figures invented.
 * Reference values by hand: Palestra, last row 10 Jan 2027, term 12 → rows on the 10th from Feb 2027
 * to Jan 2028 (12), amount −45 (the corrected last row, not the −39 of the first).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Expense } from '@/types/expenses';

let minted = 0;
const sets: { id: string; data: Record<string, unknown> }[] = [];
/** The documents `updateDoc` touched. */
const updates: { id: string; data: Record<string, unknown> }[] = [];
const stored = new Map<string, Record<string, unknown>>();

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/services/dashboardOverviewInvalidation', () => ({ invalidateDashboardOverviewSummary: vi.fn() }));
vi.mock('@/lib/services/expenseTotalsClient', () => ({ markExpenseMonthsChanged: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => ({ collectionName: name }),
  doc: (ref: unknown, name?: string, id?: string) => (typeof name === 'string' ? { collectionName: name, id } : { id: `minted-${++minted}` }),
  writeBatch: () => ({
    set: (ref: { id: string }, data: Record<string, unknown>) => sets.push({ id: ref.id, data }),
    update: vi.fn(),
    delete: vi.fn(),
    commit: vi.fn().mockResolvedValue(undefined),
  }),
  getDoc: async (ref: { id: string }) => ({
    exists: () => stored.has(ref.id),
    id: ref.id,
    data: () => stored.get(ref.id),
  }),
  updateDoc: async (ref: { id: string }, data: Record<string, unknown>) => {
    updates.push({ id: ref.id, data });
  },
  getDocs: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  deleteField: () => '__deleteField__',
  Timestamp: { now: () => new Date(), fromDate: (date: Date) => date },
}));

import { renewRecurringSeries, restoreExpenseRows, startSeriesFromRow } from '@/lib/services/expenseService';

const day = (iso: string) => new Date(`${iso}T12:00:00`);
const NOW = day('2026-12-15');
/** A stored timestamp: what `expenseFromSnapshot` reads with `.toDate()`. */
const ts = (iso: string) => ({ toDate: () => day(iso) });

function palestra(over: Partial<Expense> = {}): Expense {
  return {
    id: 'last',
    userId: 'u1',
    type: 'variable',
    categoryId: 'c1',
    categoryName: 'Sport',
    amount: -45,
    currency: 'EUR',
    date: day('2027-01-10'),
    notes: 'Palestra',
    isRecurring: true,
    recurringFrequency: 'monthly',
    recurringDay: 10,
    recurringParentId: 'recurring-1',
    recurringTerm: 12,
    linkedCashAssetId: 'acct-1',
    createdAt: day('2026-01-02'),
    updatedAt: day('2026-01-02'),
    ...over,
  } as Expense;
}

beforeEach(() => {
  minted = 0;
  sets.length = 0;
  updates.length = 0;
  stored.clear();
});

describe('renewRecurringSeries', () => {
  it('writes 12 rows in the SAME series from February 2027 to January 2028, copied from the last row', async () => {
    const result = await renewRecurringSeries('u1', palestra(), 12, NOW);

    expect(result.count).toBe(12);
    expect(sets).toHaveLength(12);
    expect(sets[0].data.date).toEqual(new Date(2027, 1, 10));
    expect(sets[11].data.date).toEqual(new Date(2028, 0, 10));
    for (const { data } of sets) {
      expect(data).toMatchObject({
        recurringParentId: 'recurring-1',
        recurringTerm: 12,
        amount: -45,
        linkedCashAssetId: 'acct-1',
        balancePending: true,
        notes: 'Palestra',
        recurringDay: 10,
      });
      // Never the answers of the old row.
      expect(data).not.toHaveProperty('debitCheck');
      expect(data).not.toHaveProperty('seriesEndConfirmedOn');
    }
  });

  it('carries the switch «non chiedere» and the last row\'s fee into every new row', async () => {
    stored.set('fee-old', { userId: 'u1', type: 'variable', categoryId: 'c-fee', categoryName: 'Commissioni', amount: -1, currency: 'EUR', date: ts('2027-01-10'), notes: 'Commissione', createdAt: ts('2026-01-02'), updatedAt: ts('2026-01-02'), feeOfTransferId: 'last' });
    const result = await renewRecurringSeries('u1', palestra({ debitCheckOff: true, transferFeeExpenseId: 'fee-old' }), 3, NOW);

    expect(result.count).toBe(3);
    // 3 parents + their 3 fee rows
    expect(sets).toHaveLength(6);
    const parents = sets.filter((s) => s.data.isRecurring === true);
    expect(parents).toHaveLength(3);
    expect(parents.every((s) => s.data.debitCheckOff === true && typeof s.data.transferFeeExpenseId === 'string')).toBe(true);
    const fees = sets.filter((s) => s.data.feeOfTransferId);
    expect(fees.map((s) => s.data.amount)).toEqual([-1, -1, -1]);
  });

  it('writes nothing for a row that is not part of a series', async () => {
    const result = await renewRecurringSeries('u1', palestra({ recurringParentId: undefined }), 12, NOW);
    expect(result.count).toBe(0);
    expect(sets).toHaveLength(0);
  });
});

describe('startSeriesFromRow (D-CF42)', () => {
  const affitto = () =>
    palestra({
      id: 'rent',
      notes: 'Affitto',
      amount: -800,
      date: day('2026-10-05'),
      isRecurring: false,
      recurringFrequency: 'monthly',
      recurringDay: 5,
      recurringParentId: undefined,
      recurringTerm: undefined,
    });

  it('writes the rows after the saved one, then marks it: one series of 4, the length on every row', async () => {
    const result = await startSeriesFromRow('u1', affitto(), 4, day('2026-12-15'));

    expect(result.count).toBe(3);
    expect(sets.map((s) => s.data.date)).toEqual([new Date(2026, 10, 5), new Date(2026, 11, 5), new Date(2027, 0, 5)]);
    const seriesId = result.row.recurringParentId;
    expect(seriesId).toMatch(/^recurring-/);
    expect(sets.every((s) => s.data.recurringParentId === seriesId && s.data.recurringTerm === 4 && s.data.amount === -800)).toBe(true);
    expect(updates).toEqual([
      { id: 'rent', data: expect.objectContaining({ isRecurring: true, recurringParentId: seriesId, recurringTerm: 4, recurringDay: 5, recurringFrequency: 'monthly' }) },
    ]);
  });

  it('returns the effects of the rows already past, and leaves the future one waiting', async () => {
    const result = await startSeriesFromRow('u1', affitto(), 4, day('2026-12-15'));
    // 5 November and 5 December have happened (−800 each), 5 January has not. The saved row moved its account already.
    expect(result.appliedEffects).toEqual([
      { assetId: 'acct-1', delta: -800 },
      { assetId: 'acct-1', delta: -800 },
    ]);
    expect(sets.map((s) => s.data.balancePending)).toEqual([undefined, undefined, true]);
  });

  it('a series of one only marks the row', async () => {
    const result = await startSeriesFromRow('u1', affitto(), 1, day('2026-12-15'));
    expect(result.count).toBe(0);
    expect(sets).toHaveLength(0);
    expect(updates).toHaveLength(1);
  });
});

describe('restoreExpenseRows (D-PR16)', () => {
  const netflix = palestra({
    id: 'nf1',
    notes: 'Netflix',
    amount: -6.99,
    date: day('2026-12-15'),
    balancePending: true,
    debtPrincipalRepaid: 700,
  });

  it('puts the SAME document back: same id, same createdAt, no stale settlement fields', async () => {
    await restoreExpenseRows('u1', [netflix], day('2026-12-15'));

    expect(sets).toHaveLength(1);
    expect(sets[0].id).toBe('nf1');
    expect(sets[0].data).toMatchObject({ userId: 'u1', amount: -6.99, notes: 'Netflix', createdAt: netflix.createdAt });
    expect(sets[0].data).not.toHaveProperty('balancePending');
    expect(sets[0].data).not.toHaveProperty('debtPrincipalRepaid');
    expect(sets[0].data).not.toHaveProperty('id');
  });

  it('a row dated today or before is applied now: its effect is returned for the caller', async () => {
    const { appliedEffects } = await restoreExpenseRows('u1', [netflix], day('2026-12-15'));
    // −6,99 on the account (the debit applied, not left pending)
    expect(appliedEffects).toEqual([{ assetId: 'acct-1', delta: -6.99 }]);
  });

  it('a row dated after today is written pending again and applies nothing', async () => {
    const { appliedEffects } = await restoreExpenseRows('u1', [netflix], day('2026-12-10'));
    expect(appliedEffects).toEqual([]);
    expect(sets[0].data.balancePending).toBe(true);
  });
});
