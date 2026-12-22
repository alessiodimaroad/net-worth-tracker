/**
 * Tests for lib/utils/budgetSummary.ts — every number the Budget tab prints: the ceiling's
 * standing against the calendar, the income targets, the annual budgets on their own axis,
 * the per-category rows, the trailing months and the alert split. Pure; dates are stamped at
 * noon like the rest of the suite, with one midnight fixture for the scheduled split.
 */

import { describe, expect, it } from 'vitest';
import type { Expense } from '@/types/expenses';

import {
  summarizeCeiling,
} from '@/lib/utils/budgetSummary';

// August 22nd 2026 at noon: day 22 of 31, 9 days left, 71% of the month gone.
const NOW = new Date(2026, 7, 22, 12);

function expense(overrides: Partial<Expense> & { amount: number; date: Date }): Expense {
  return {
    id: `e-${Math.random()}`,
    userId: 'u',
    type: overrides.amount > 0 ? 'income' : 'variable',
    categoryId: 'c-food',
    categoryName: 'Alimentari',
    currency: 'EUR',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  } as Expense;
}

describe('summarizeCeiling', () => {
  const august: Expense[] = [
    expense({ amount: -1150, categoryId: 'c-home', type: 'variable', date: new Date(2026, 7, 1, 12) }),
    expense({ amount: -1760, date: new Date(2026, 7, 10, 12) }),
    expense({ amount: 4200, categoryId: 'c-pay', date: new Date(2026, 7, 3, 12) }),
  ];

  it('returns null without a ceiling — the tile has nothing to measure against', () => {
    expect(summarizeCeiling(undefined, august, NOW)).toBeNull();
    expect(summarizeCeiling(0, august, NOW)).toBeNull();
  });

  it('reads the month against the calendar: spent share, elapsed share, days left', () => {
    const s = summarizeCeiling(4000, august, NOW)!;
    expect(s.spent).toBe(2910);
    expect(s.usedPct).toBeCloseTo(72.75);
    expect(s.spentToDatePct).toBeCloseTo(72.75);
    expect(s.calendarPct).toBeCloseTo((22 / 31) * 100);
    expect(s.calendar.daysLeft).toBe(9);
    expect(s.remaining).toBe(1090);
    expect(s.dailyAllowance).toBeCloseTo(1090 / 9);
    expect(s.exceeded).toBe(false);
  });

  it('keeps a scheduled row in the total of the month, and out of what is spent to date', () => {
    const withInstalment = [...august, expense({ amount: -150, date: new Date(2026, 7, 27) })];
    const s = summarizeCeiling(4000, withInstalment, NOW)!;
    expect(s.spent).toBe(3060); // the instalment is booked in the month
    expect(s.spentToDate).toBe(2910);
    expect(s.scheduled).toBe(150);
    expect(s.spentToDatePct).toBeCloseTo(72.75);
    expect(s.usedPct).toBeCloseTo((3060 / 4000) * 100);
  });

  it('flags an exceeded ceiling with nothing left and no daily allowance', () => {
    const s = summarizeCeiling(2500, august, NOW)!;
    expect(s.exceeded).toBe(true);
    expect(s.remaining).toBe(0);
    expect(s.dailyAllowance).toBe(0);
  });

  it('names the day the ceiling was crossed, and the overrun', () => {
    const over = [...august, expense({ amount: -1000, date: new Date(2026, 7, 13, 12) }), expense({ amount: -300, date: new Date(2026, 7, 20, 12) })];
    const s = summarizeCeiling(3000, over, NOW)!;
    expect(s.exceeded).toBe(true);
    expect(s.crossedOn).toBe(13); // 1150 + 1760 (10th) = 2910, + 1000 on the 13th > 3000
    expect(s.overBy).toBe(1210);
  });

  it('says nothing is crossed under a ceiling still holding, however fast the month is going', () => {
    const s = summarizeCeiling(3500, august, NOW)!;
    expect(s.exceeded).toBe(false);
    expect(s.crossedOn).toBeNull();
    expect(s.overBy).toBe(0);
  });

  it('a scheduled row can put the crossing in the future', () => {
    const withInstalment = [...august, expense({ amount: -200, date: new Date(2026, 7, 28, 12) })];
    const s = summarizeCeiling(3000, withInstalment, NOW)!;
    expect(s.spent).toBe(3110);
    expect(s.exceeded).toBe(true);
    expect(s.crossedOn).toBe(28); // the booked rows alone stay under; the instalment on the 28th crosses
  });

  it('has no daily allowance on the last day of the month', () => {
    const s = summarizeCeiling(4000, august, new Date(2026, 7, 31, 12))!;
    expect(s.calendar.daysLeft).toBe(0);
    expect(s.dailyAllowance).toBeNull();
  });
});
