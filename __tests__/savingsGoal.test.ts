import { describe, expect, it } from 'vitest';
import { readSavingsGoal, savingsGoalAt, withSavingsGoal } from '@/lib/utils/savingsGoal';

const NOW = new Date('2026-11-20T11:00:00Z');
const GOALS = [{ from: '2026-09', amount: 400 }, { from: '2026-11', amount: 500 }];
const month = (m: number) => ({ kind: 'month', year: 2026, month: m }) as const;

describe('the monthly savings goal (D-CF54)', () => {
  it('reads each month against the goal it had', () => {
    expect(['2026-08', '2026-09', '2026-10', '2026-11', '2027-02'].map((m) => savingsGoalAt(GOALS, m))).toEqual([null, 400, 400, 500, 500]);
    expect(savingsGoalAt(undefined, '2026-11')).toBeNull();
  });

  it('writes a change from the running month on, and only when it is one', () => {
    expect(withSavingsGoal(undefined, 500, NOW)).toEqual([{ from: '2026-11', amount: 500 }]);
    expect(withSavingsGoal(GOALS, 600, NOW)).toEqual([{ from: '2026-09', amount: 400 }, { from: '2026-11', amount: 600 }]);
    expect(withSavingsGoal(GOALS, 400, NOW)).toEqual([{ from: '2026-09', amount: 400 }]);
    expect(withSavingsGoal(undefined, undefined, NOW)).toEqual([]);
  });

  it('taken off, leaves the closed months theirs', () => {
    const off = withSavingsGoal(GOALS, undefined, NOW);
    expect(savingsGoalAt(off, '2026-10')).toBe(400);
    expect(savingsGoalAt(off, '2026-11')).toBeNull();
  });

  it('splits the savings into the goal and what is over it, to the printed euro', () => {
    expect(readSavingsGoal(GOALS, month(11), 1200, NOW)).toEqual({ goal: 500, toGoal: 500, extra: 700, reached: true, chip: 'raggiunto finora', extraLabel: 'in più finora' });
    expect(readSavingsGoal(GOALS, month(10), 530.4, NOW)).toMatchObject({ toGoal: 400, extra: 130, chip: 'raggiunto', extraLabel: 'in più' });
    expect(readSavingsGoal(GOALS, month(11), 499.6, NOW)).toMatchObject({ toGoal: 500, extra: 0, reached: true });
  });

  it('under the goal, says what is saved of it and nothing over it', () => {
    expect(readSavingsGoal(GOALS, month(11), 380, NOW)).toMatchObject({ goal: 500, toGoal: 380, extra: 0, reached: false, chip: 'obiettivo non raggiunto' });
    expect(readSavingsGoal(GOALS, month(10), -50, NOW)).toMatchObject({ goal: 400, toGoal: -50, extra: 0, reached: false });
  });

  it('says nothing outside a month, or before the first goal', () => {
    expect(readSavingsGoal(GOALS, { kind: 'year', year: 2026 }, 5000, NOW)).toBeNull();
    expect(readSavingsGoal(GOALS, month(8), 700, NOW)).toBeNull();
  });
});
