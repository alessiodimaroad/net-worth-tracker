'use client';

import { Suspense, type Ref } from 'react';
import { Pencil, PiggyBank } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { EXPENSE_BUDGET_EXCLUSION_CHIP } from '@/lib/utils/dialogNarrative';
import { cn } from '@/lib/utils';
import { cachedFormatCurrencyEUR, splitEuroCents } from '@/lib/utils/formatters';
import { LAZY_CATEGORY_ICONS } from '@/components/expenses/IconPickerPopover';
import { isJarRow, jarChip } from '@/lib/utils/savingsJars';
import type { Expense } from '@/types/expenses';
import { rowSubtitle, rowTitle } from '@/lib/utils/expenseRowSubtitle';
import { EXPENSE_TYPE_DOT_CLASS as TYPE_DOT_CLASS } from '@/lib/constants/expenseTypeColors';
import { isFixedExpense } from '@/lib/utils/expenseKind';
import { PROVISION_CHIP, describeCoveredRow, displayAmountOf } from '@/lib/utils/provisionNarrative';

export interface CompactExpenseRowProps {
  expense: Expense;
  onSelect: (expense: Expense) => void;
  categoryIcon?: string;
  /** Not drawn since CF8 (D-CF13: the icon sits on a neutral square); kept so callers and stories are unchanged. */
  categoryColor?: string;
  /** The row is dated after today — listed, not yet happened. */
  scheduled?: boolean;
  /**
   * The row sits inside the «Da qui a fine mese» group (CF8, D-CF13): the group says it, so the «In
   * calendario» chip is not printed (the amount stays muted, nothing has moved yet).
   */
  inUpcomingGroup?: boolean;
  /**
   * The pencil that appears when the pointer is over the row (a mouse only: on touch the row opens its
   * detail, which has «Modifica»). Absent = no pencil.
   */
  onEdit?: (expense: Expense) => void;
  /** The pencil is off (demo mode). */
  editDisabled?: boolean;
  /**
   * Whose row it is («Giuseppe», «Senza intestatario»), or null for a shared one — resolved by
   * the parent through `resolveOwnerLabel`, only with Divisione on.
   */
  ownerLabel?: string | null;
  /**
   * The name of the account the row moves, for the second line of a row with no note and no
   * sub-category (`rowSubtitle`); null = none, the line stays blank.
   */
  accountName?: string | null;
  /**
   * The row's button, for the one row the feed has to put the focus on — the row just saved on
   * a phone (`TransactionFeed.focusRowId`): the modal that saved it hands the focus back here.
   */
  buttonRef?: Ref<HTMLButtonElement>;
}

/**
 * Flat list row for mobile expense display (Trade Republic divide-y style).
 *
 * Tapping the row opens a detail bottom-sheet managed by the parent.
 *
 * A scheduled row (an instalment, a recurring occurrence dated ahead) takes an «In
 * calendario» chip and drops the sign colour on its amount: the sign tokens mean money
 * gained and money lost, and neither has happened yet. A row attributed to one person takes
 * that person's name as a chip; the shared default stays clean. `data-expense-id` names the
 * row for the feed's focus and for a spec; the row carried no id until 2026-10-12.
 */
export function CompactExpenseRow({
  expense,
  onSelect,
  categoryIcon,
  scheduled = false,
  inUpcomingGroup = false,
  onEdit,
  editDisabled = false,
  ownerLabel = null,
  accountName = null,
  buttonRef,
}: Readonly<CompactExpenseRowProps>) {
  const isIncome = expense.type === 'income';
  const isTransfer = expense.type === 'transfer';

  // A salvadanaio's movement: in sight, in no total (doc/guide/salvadanai.md).
  const jar = isJarRow(expense) ? expense : null;
  // «categoria · conto» (D-CF13); on a phone the category alone.
  const subtitle = jar ? (accountName ? `${jar.jarName} · da ${accountName}` : jar.jarName) : rowSubtitle(expense, accountName);
  const compactSubtitle = jar ? subtitle : rowSubtitle(expense, accountName, true);

  const title = rowTitle(expense);
  // The amount is the price paid; how much of it the month already had is said here.
  const coveredLine = describeCoveredRow(expense);

  const amountLabel = `${isIncome || (jar && jar.jarMovement.kind !== 'spending') ? '+' : ''}${cachedFormatCurrencyEUR(displayAmountOf(expense))}`;
  // The cents are drawn smaller (D-CF13); the two pieces joined are the label a reader hears.
  const { whole, cents } = splitEuroCents(amountLabel);

  const CatIcon = isJarRow(expense) ? PiggyBank : categoryIcon ? LAZY_CATEGORY_ICONS[categoryIcon] : undefined;
  const rowName = title;

  return (
    <div className="group flex items-center">
      <button
        ref={buttonRef}
        type="button"
        data-expense-id={expense.id}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onSelect(expense)}
        aria-label={jar ? `${title}, ${amountLabel}, ${jarChip(jar)}` : coveredLine ? `${title}, ${amountLabel}, ${coveredLine}` : `${title}, ${amountLabel}`}
      >
        {/* The category's icon on a NEUTRAL square (D-CF13): the colour of a category belongs to the mosaic,
            a list of rows in forty colours is noise. The icon is a LOOKUP in the shared module-level map,
            never a call: a component obtained from a call during render is a new type every render to the
            React Compiler (`react-hooks/static-components`). */}
        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-muted" data-movement-icon="">
          {CatIcon ? (
            <Suspense fallback={<span className={cn('h-2 w-2 rounded-full', TYPE_DOT_CLASS[expense.type] ?? 'bg-muted-foreground')} />}>
              <CatIcon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </Suspense>
          ) : (
            <span className={cn('h-2 w-2 flex-shrink-0 rounded-full', TYPE_DOT_CLASS[expense.type] ?? 'bg-muted-foreground')} />
          )}
        </div>

        {/* The voice in large, «categoria · conto» under it */}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="line-clamp-2 min-w-0 break-words text-[15px] font-medium text-foreground">{title}</span>
            {expense.isInstallment && expense.installmentNumber && expense.installmentTotal && (
              <Badge variant="outline" className="h-4 flex-shrink-0 px-1.5 py-0 font-mono text-[11px] tabular-nums">
                {expense.installmentNumber}/{expense.installmentTotal}
              </Badge>
            )}
            {/* «Fissa» is the row's own fact (D-CF42); a recurring debt keeps «Ric.», an instalment its n/N. */}
            {expense.isRecurring && !expense.isInstallment && (
              <Badge variant="outline" className="h-4 flex-shrink-0 px-1.5 py-0 text-[11px]">
                {isFixedExpense(expense) ? 'Fissa' : 'Ric.'}
              </Badge>
            )}
            {scheduled && !inUpcomingGroup && (
              <Badge variant="outline" className="h-4 flex-shrink-0 px-1.5 py-0 text-[11px] text-muted-foreground">
                In calendario
              </Badge>
            )}
            {ownerLabel && (
              <Badge variant="outline" className="h-4 flex-shrink-0 px-1.5 py-0 text-[11px] text-muted-foreground">
                {ownerLabel}
              </Badge>
            )}
            {jar && (
              <Badge variant="outline" className="h-4 flex-shrink-0 border-jar-figure/40 px-1.5 py-0 text-[11px] text-jar-figure">
                {jarChip(jar)}
              </Badge>
            )}
            {expense.provision === 'accrual' && (
              <Badge variant="outline" className="h-4 flex-shrink-0 px-1.5 py-0 text-[11px] text-muted-foreground">
                {PROVISION_CHIP}
              </Badge>
            )}
            {expense.excludeFromBudget && (
              <Badge variant="outline" className="h-4 flex-shrink-0 px-1.5 py-0 text-[11px] text-muted-foreground">
                {EXPENSE_BUDGET_EXCLUSION_CHIP}
              </Badge>
            )}
          </div>
          {coveredLine && <p className="mt-0.5 text-[12px] text-muted-foreground">{coveredLine}</p>}
          {subtitle && (
            <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
              <span className="desktop:hidden">{compactSubtitle}</span>
              <span className="hidden desktop:inline">{subtitle}</span>
            </p>
          )}
        </div>

        {/* Amount — the feed figure tokens for income and spending, muted for a net-zero transfer and for
            anything that has not happened yet; the cents smaller than the euros */}
        <span
          className={cn(
            'flex-shrink-0 font-mono text-[15px] font-bold tabular-nums',
            jar ? 'text-jar-figure' : scheduled || isTransfer ? 'text-muted-foreground' : isIncome ? 'text-feed-income-figure' : 'text-feed-expense-figure',
          )}
        >
          {whole}
          {cents && <span className="text-[11px] font-medium">{cents}</span>}
        </span>
      </button>

      {/* The pencil: only with a mouse, only while the pointer is over the row or the keyboard is on it. Its
          gutter is always there, so the amounts keep one right edge. */}
      {onEdit && (
        <span className="hidden w-9 flex-shrink-0 justify-end [@media(hover:hover)_and_(pointer:fine)]:flex">
          <button
            type="button"
            onClick={() => onEdit(expense)}
            disabled={editDisabled}
            aria-label={editDisabled ? 'Modifica — non disponibile in modalità demo' : `Modifica ${rowName}`}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 disabled:pointer-events-none"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </span>
      )}
    </div>
  );
}
