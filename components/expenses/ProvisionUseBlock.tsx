'use client';

/**
 * «Usa un accantonamento» in the expense form (doc/guide/accantonamenti.md, D-CF43): the accruals of the
 * chosen category, picked by hand; under them what counts this month, what leaves the account, what is left
 * over and what to do with it, and the neutral note when the accrual keeps a budget from being exceeded.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getBudgetConfig } from '@/lib/services/budgetService';
import { useExpensesInRange } from '@/lib/hooks/useExpenses';
import { analisiMonthWindow } from '@/lib/utils/expenseWindows';
import { getItalyMonthYear } from '@/lib/utils/dateHelpers';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import { findAvoidedOverruns } from '@/lib/utils/provisionBudget';
import type { AppliedProvisions, AvailableProvision } from '@/lib/utils/provisions';
import {
  describeAppliedProvisions,
  describeAvoidedOverrun,
  describeDueMonth,
  describeLeftover,
  describeLeftoverChoice,
  provisionName,
} from '@/lib/utils/provisionNarrative';
import type { Expense, ExpenseCategory } from '@/types/expenses';

export type LeftoverChoice = 'keep' | 'release' | 'move';

const LEFTOVER_OPTIONS = [
  { value: 'keep' as const, label: 'Tieni' },
  { value: 'release' as const, label: 'Rendi risparmio' },
  { value: 'move' as const, label: 'Sposta' },
];

interface ProvisionUseBlockProps {
  ownerId: string | undefined;
  available: AvailableProvision[];
  chosenIds: readonly string[];
  onToggle: (id: string) => void;
  /** Null until an accrual is chosen and an amount typed. */
  applied: AppliedProvisions | null;
  total: number;
  date: Date;
  hasAccount: boolean;
  /** The row as it would be saved, for the budget note. */
  draft: Pick<Expense, 'categoryId' | 'subCategoryId' | 'excludeFromBudget'>;
  /** The row being edited: left out of the month it is already in. */
  editingId: string | undefined;
  leftoverChoice: LeftoverChoice;
  onLeftoverChoice: (choice: LeftoverChoice) => void;
  moveTargetId: string;
  onMoveTarget: (categoryId: string) => void;
  /** Spending categories the leftover can move to. */
  categories: readonly ExpenseCategory[];
}

export function ProvisionUseBlock({
  ownerId,
  available,
  chosenIds,
  onToggle,
  applied,
  total,
  date,
  hasAccount,
  draft,
  editingId,
  leftoverChoice,
  onLeftoverChoice,
  moveTargetId,
  onMoveTarget,
  categories,
}: Readonly<ProvisionUseBlockProps>) {
  const leftover = applied ? applied.leftovers.reduce((sum, item) => sum + item.amount, 0) : 0;
  const firstLeft = applied?.leftovers[0]?.row ?? null;
  const targets = categories.filter((category) => category.type === 'variable' && category.id !== draft.categoryId);
  const targetName = targets.find((category) => category.id === moveTargetId)?.name ?? null;

  // The month's rows and the budgets, only once there is something to say about them.
  const { year, month } = getItalyMonthYear(date);
  const window = useMemo(() => analisiMonthWindow(year, month), [year, month]);
  const { data: monthRows } = useExpensesInRange(ownerId, window, { enabled: !!applied });
  const { data: config } = useQuery({
    queryKey: ['budget-config', ownerId],
    queryFn: () => getBudgetConfig(ownerId as string),
    enabled: !!ownerId && !!applied,
    staleTime: 5 * 60 * 1000,
  });
  const notes = useMemo(() => {
    if (!applied || !monthRows || !config) return [];
    const row = { ...draft, id: '__draft__', type: 'variable', provision: 'use', amount: -applied.counted, cashAmount: -total } as Expense;
    return findAvoidedOverruns([...monthRows.filter((other) => other.id !== editingId), row], config.items, config.overallMonthlyAmount)
      .filter((item) => item.kind === 'avoided')
      .map(describeAvoidedOverrun);
  }, [applied, monthRows, config, draft, total, editingId]);

  return (
    <fieldset className="space-y-3 rounded-xl border border-border/60 bg-muted/30 p-4" data-provision-use="">
      <legend className="sr-only">Usa un accantonamento</legend>
      <div className="space-y-0.5">
        <p className="text-sm font-medium" aria-hidden="true">Usa un accantonamento</p>
        <p className="text-xs text-muted-foreground">Hai già contato questa spesa? Nel mese conterà solo la differenza.</p>
      </div>
      <div className="space-y-1">
        {available.map((item) => {
          const due = describeDueMonth(item.row.provisionDue);
          return (
            <label key={item.id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm desktop:min-h-8">
              <input type="checkbox" className="h-4 w-4 shrink-0 rounded" checked={chosenIds.includes(item.id)} onChange={() => onToggle(item.id)} />
              <span className="min-w-0 flex-1 truncate">
                {provisionName(item.row)}
                {due && <span className="text-muted-foreground"> · per {due}</span>}
              </span>
              <span className="shrink-0 font-mono text-[13px] tabular-nums">{cachedFormatCurrencyEUR(item.available)}</span>
            </label>
          );
        })}
      </div>

      {applied && (
        <p className="text-xs leading-[1.5] text-foreground" data-provision-summary="">
          {describeAppliedProvisions(total, applied, date, hasAccount)}
        </p>
      )}
      {notes.map((note) => (
        <p key={note} className="text-xs leading-[1.5] text-muted-foreground" data-provision-budget-note="">
          {note}
        </p>
      ))}

      {leftover > 0 && firstLeft && (
        <div className="space-y-2 border-t border-border/60 pt-3" data-provision-leftover="">
          <p className="text-sm font-medium">{describeLeftover(leftover)}</p>
          <SegmentedPill
            size="sm"
            semantics="radio"
            options={LEFTOVER_OPTIONS}
            value={leftoverChoice}
            onChange={onLeftoverChoice}
            layoutId="provision-leftover"
            ariaLabel="Che cosa fare di quanto avanza"
          />
          {leftoverChoice === 'move' && (
            <div className="space-y-2">
              <Label htmlFor="provisionMoveTarget">Nuova categoria</Label>
              <Select value={moveTargetId} onValueChange={onMoveTarget}>
                <SelectTrigger id="provisionMoveTarget">
                  <SelectValue placeholder="Scegli la categoria" />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((category) => (
                    <SelectItem key={category.id} value={category.id}>
                      {category.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <p className="text-xs leading-[1.5] text-muted-foreground">
            {describeLeftoverChoice(leftoverChoice, leftover, firstLeft, targetName)}
          </p>
        </div>
      )}
    </fieldset>
  );
}
