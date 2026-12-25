/**
 * «Quanto voglio mettere da parte ogni mese?» (owner, 2026-12-25, D-CF54) — the monthly savings goal beside Risparmio
 * at the top of Cashflow: the month's savings read as the goal plus what is over it, or as the part of the goal reached so far.
 *
 * The goal lives in the budget document with the month it starts from, so a closed month keeps the one it had. It is
 * a reading only: no budget, no alert and no other figure of the app depends on it. Pure, SDK-free.
 */

import type { SavingsGoal } from '@/types/budget';
import type { Period } from '@/lib/utils/period';
import { monthKeyOf } from '@/lib/utils/budgetHistory';
import { getItalyMonthYear } from '@/lib/utils/dateHelpers';

/** The goal in force in a `YYYY-MM` month; null before the first one and after it was taken off (amount 0). */
export function savingsGoalAt(goals: readonly SavingsGoal[] | undefined, month: string): number | null {
  const amount = [...(goals ?? [])].filter((goal) => goal.from <= month).sort((a, b) => a.from.localeCompare(b.from)).at(-1)?.amount ?? 0;
  return amount > 0 ? amount : null;
}

/** The goals after «Salva»: `amount` holds from the month of `now` on; undefined takes the goal off from there. */
export function withSavingsGoal(goals: readonly SavingsGoal[] | undefined, amount: number | undefined, now: Date): SavingsGoal[] {
  const from = monthKeyOf(now);
  const before = (goals ?? []).filter((goal) => goal.from < from);
  const next = amount && amount > 0 ? amount : 0;
  return (savingsGoalAt(before, from) ?? 0) === next ? before : [...before, { from, amount: next }];
}

export interface SavingsGoalReading {
  /** The goal, whole euro as printed. */
  goal: number;
  /** The part of the savings that goes to the goal: all of them until it is reached, then the goal itself. */
  toGoal: number;
  /** What is over it: `saved = toGoal + extra`. 0 until the goal is reached, and then nothing is drawn. */
  extra: number;
  reached: boolean;
  /** «raggiunto finora», «raggiunto», «obiettivo non raggiunto». */
  chip: string;
  /** What `extra` is: «in più finora», «in più». */
  extraLabel: string;
}

/** The month's savings against its goal; null for a period that is not a month, or a month without one. */
export function readSavingsGoal(goals: readonly SavingsGoal[] | undefined, period: Period, saved: number, now: Date): SavingsGoalReading | null {
  if (period.kind !== 'month') return null;
  const goal = savingsGoalAt(goals, `${period.year}-${String(period.month).padStart(2, '0')}`);
  if (goal === null) return null;
  const today = getItalyMonthYear(now);
  const closed = period.year < today.year || (period.year === today.year && period.month < today.month);
  // From the printed figures, so the parts add up to the euro.
  const [printed, target] = [Math.round(saved), Math.round(goal)];
  const reached = printed >= target;
  return {
    goal: target,
    toGoal: reached ? target : printed,
    extra: reached ? printed - target : 0,
    reached,
    chip: reached ? (closed ? 'raggiunto' : 'raggiunto finora') : 'obiettivo non raggiunto',
    extraLabel: closed ? 'in più' : 'in più finora',
  };
}
