'use client';

/**
 * ExpenseTable — the dense «Tabella» view of the Movimenti tile (desktop only; the feed is the
 * default and the only view below `desktop:`).
 *
 * - Pagination: 20 rows by default, 10 · 20 · 50 · 100 offered
 * - Columns (CF8, D-CF13): Data · Voce · Categoria · Conto · Importo, the header fixed while the page scrolls;
 *   the rows still to come are one group «Da qui a fine mese» above the others, the total of what the
 *   list holds closes the table
 * - Sort: three columns (date, category, amount), each a three-state cycle
 * - Delete: a plain row is a two-click confirm ON the row (`useArmedDelete`, no timer, the row
 *   prints the consequence — «il conto viene riaccreditato di 373,81 €» — beside a compact
 *   «Conferma»); a row of an instalment plan or a recurring series opens `SeriesDeleteDialog`,
 *   the one question a series adds («solo questa o tutte?»). Until 2026-09-14 every delete went
 *   through a raw `AlertDialog` that asked «Sei sicuro?» and named neither the row nor the balance
 *   it moved back (one of the eight surfaces then outside the modal vocabulary — DESIGN.md → §5 Modal, Coverage).
 * - Every figure is mono (the Mono Mandate): dates and amounts share one tabular column each.
 *
 * Pagination behaviour: page 1 again when the list changes (add/delete/filter) or the sort or
 * page size changes; the page survives an edit.
 */

import { useState, useMemo, useRef, useEffect, useCallback, Suspense, Fragment } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { Expense, ExpenseCategory } from '@/types/expenses';
import { isJarRow, jarChip } from '@/lib/utils/savingsJars';
import { LAZY_CATEGORY_ICONS } from '@/components/expenses/IconPickerPopover';
import {
  deleteExpenseRows,
  getFeeOf,
  getFeesOf,
  deleteRecurringExpenses,
  deleteInstallmentExpenses,
  getExpensesByRecurringParentId,
  getExpensesByInstallmentParentId,
} from '@/lib/services/expenseService';
import { reverseAppliedBalances } from '@/lib/services/cashBalanceReconciliation';
import { rowsDeletedWith } from '@/lib/utils/expenseFee';
import { queryKeys } from '@/lib/query/queryKeys';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { RestingBin } from '@/components/ui/resting-bin';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Edit, PiggyBank, Calendar, ChevronLeft, ChevronRight, ExternalLink, ArrowUp, ArrowDown, ChevronsUpDown } from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { it } from 'date-fns/locale';
import { cn } from '@/lib/utils';
import { getExpenseDate } from '@/lib/utils/expenseHelpers';
import { isScheduledRow } from '@/lib/utils/tracciamentoSummary';
import { resolveOwnerLabel } from '@/lib/utils/movementsOwnerFilter';
import { UPCOMING_GROUP_LABEL, describeUpcomingTotal, splitUpcoming, sumSignedMovements } from '@/lib/utils/movementGroups';
import { rowTitle } from '@/lib/utils/expenseRowSubtitle';
import { cachedFormatCurrencyEUR, splitEuroCents, formatSignedEuro } from '@/lib/utils/formatters';
import { describeExpenseDeleteConsequence, describeWriteError, EXPENSE_BUDGET_EXCLUSION_CHIP } from '@/lib/utils/dialogNarrative';
import { displayAmountOf } from '@/lib/utils/provisionNarrative';
import { useAddedRows } from '@/lib/hooks/useAddedRows';
import { useArmedDelete } from '@/lib/hooks/useArmedDelete';
import { SeriesDeleteDialog, resolveSeriesDeleteMode, type SeriesDeleteRequest } from '@/components/expenses/SeriesDeleteDialog';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;
type PageSizeOption = (typeof PAGE_SIZE_OPTIONS)[number];

/** Every figure of the table in the mono face, tabular, at the table's 13px. */
const FIGURE_CLASS = 'font-mono text-[13px] tabular-nums';

interface ExpenseTableProps {
  expenses: Expense[];
  onEdit: (expense: Expense) => void;
  onRefresh: () => void;
  isDemo?: boolean;
  hasActiveFilters?: boolean;
  categories?: ExpenseCategory[];
  /**
   * The page's clock. Rows dated after it are marked «in calendario» and lose the sign
   * colour on their amount: the list carries scheduled rows (instalments, recurring
   * occurrences) that the figures above it do not count. Omitted → nothing is marked.
   */
  now?: Date;
  /**
   * memberId → name for the owner chip (Cashflow › Divisione); null or omitted when the feature
   * is off, so no row is labelled by a feature the account does not use.
   */
  memberNames?: Map<string, string> | null;
  /** Cash account names by id, for the «Conto» column; absent = the column stays empty. */
  accountNames?: Map<string, string>;
  /**
   * The period is the running month or a future one (D-CF13): the rows dated after today form the group
   * «Da qui a fine mese» above the others, and their «In calendario» chip gives way to it.
   */
  upcomingGroup?: boolean;
}

/** A heading row inside the table: a group's name and, when it has one, its total at the right (D-CF13). */
function GroupHeaderRow({ label, total }: { label: string; total: string | null }) {
  return (
    <TableRow data-group-row="" className="bg-muted/40 hover:bg-muted/40">
      <TableCell colSpan={4} className="py-2 text-xs font-medium text-foreground">
        {label}
      </TableCell>
      <TableCell colSpan={2} className={cn('py-2 text-right text-xs text-muted-foreground', FIGURE_CLASS)}>
        {total}
      </TableCell>
    </TableRow>
  );
}

/** «+3.100» + small «,00 €» for an income, the same without the plus for the rest: the feed's amount (D-CF13). */
function amountParts(expense: Expense) {
  const plus = expense.type === 'income' || (isJarRow(expense) && expense.jarMovement.kind !== 'spending');
  const { whole, cents } = splitEuroCents(`${plus ? '+' : ''}${cachedFormatCurrencyEUR(displayAmountOf(expense))}`);
  return (
    <>
      {whole}
      {cents && <span className="text-[11px]">{cents}</span>}
    </>
  );
}

// ─── The row ──────────────────────────────────────────────────────────────────

interface ExpenseTableRowProps {
  expense: Expense;
  scheduled: boolean;
  ownerLabel: string | null;
  /** The name of the account the row moves, or null. */
  accountName: string | null;
  /** The row sits in the «Da qui a fine mese» group: no chip, the group says it. */
  inUpcomingGroup: boolean;
  categoryMeta: { icon?: string; color?: string } | undefined;
  isDemo: boolean;
  /** A delete touching this row (or its series) is in flight. */
  busy: boolean;
  /** The reader just created this row: it fades in and its background fades out (AN3 G). */
  added: boolean;
  onEdit: (expense: Expense) => void;
  /** A plain row: called by the row's own armed confirm. A series row: opens the series modal. */
  onDelete: (expense: Expense) => void;
  /** The table's one live region: arm and disarm are sentences, spoken there. */
  announce: (text: string) => void;
}

/**
 * A module-level row, because the armed state of its delete lives here: the button stays a
 * compact «Conferma» and the ROW prints what the second press does to the account (AGENTS.md →
 * Accessibility, the Versamenti precedent). A row of a series does not arm — its first click
 * opens the question the series adds — and says so in its name.
 */
function ExpenseTableRow({ expense, scheduled, ownerLabel, accountName, inUpcomingGroup, categoryMeta, isDemo, busy, added, onEdit, onDelete, announce }: ExpenseTableRowProps) {
  const rowName = rowTitle(expense);
  const jar = isJarRow(expense) ? expense : null;
  const isSeries = resolveSeriesDeleteMode(expense) !== null;
  const deleteRef = useRef<HTMLButtonElement | null>(null);
  const { armed, onClick: onArmedClick, onBlur } = useArmedDelete(deleteRef, () => onDelete(expense));
  const wasArmed = useRef(false);
  useEffect(() => {
    if (armed) {
      wasArmed.current = true;
      announce(`Premi di nuovo per eliminare ${rowName}`);
    } else if (wasArmed.current) {
      wasArmed.current = false;
      announce('Eliminazione annullata');
    }
  }, [armed, announce, rowName]);

  const consequence = armed
    ? describeExpenseDeleteConsequence({ type: expense.type, amount: displayAmountOf(expense), hasAccount: !!expense.linkedCashAssetId, hasFee: !!expense.transferFeeExpenseId, usesProvision: expense.provision === 'use' })
    : null;
  const disabled = isDemo || busy;
  // A LOOKUP in the module-level map, never a call: a component obtained from a call during
  // render is a new type every render (`react-hooks/static-components`).
  const CatIcon = isJarRow(expense) ? PiggyBank : categoryMeta?.icon ? LAZY_CATEGORY_ICONS[categoryMeta.icon] : undefined;

  return (
    <TableRow data-row="" data-row-added={added ? '' : undefined} className={cn(armed && 'bg-destructive/5')}>
      <TableCell className={cn(FIGURE_CLASS, 'text-foreground')}>
        {format(getExpenseDate(expense.date), 'dd/MM/yyyy', { locale: it })}
      </TableCell>
      {/* Voce: the note, or the category when there is none; what qualifies the row travels with it */}
      <TableCell className="max-w-[320px]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 truncate text-sm font-medium text-foreground">{rowName}</span>
          {expense.isRecurring && !expense.isInstallment && <Calendar className="h-3 w-3 text-muted-foreground" aria-label="Voce ricorrente" />}
          {expense.isInstallment && expense.installmentNumber && expense.installmentTotal && (
            <Badge variant="outline" className="flex-shrink-0 font-mono text-[11px] font-normal tabular-nums">
              Rata {expense.installmentNumber}/{expense.installmentTotal}
            </Badge>
          )}
          {scheduled && !inUpcomingGroup && (
            <Badge variant="outline" className="flex-shrink-0 font-sans text-[11px] font-normal text-muted-foreground">
              In calendario
            </Badge>
          )}
          {ownerLabel && (
            <Badge variant="outline" className="flex-shrink-0 text-[11px] font-normal text-muted-foreground">
              {ownerLabel}
            </Badge>
          )}
          {jar && (
            <Badge variant="outline" className="flex-shrink-0 border-jar-figure/40 text-[11px] font-normal text-jar-figure">
              {jarChip(jar)}
            </Badge>
          )}
          {expense.excludeFromBudget && (
            <Badge variant="outline" className="flex-shrink-0 text-[11px] font-normal text-muted-foreground">
              {EXPENSE_BUDGET_EXCLUSION_CHIP}
            </Badge>
          )}
          {expense.link && (
            <a
              href={expense.link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center text-primary transition-colors hover:text-primary/70"
              aria-label="Apri link esterno"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
        {/* The consequence of the armed delete: the row says it, the button stays short. A block
            with its own max-width, because `max-w` on a `td` does not bind an auto-layout table and
            the sentence widened the column until the table ran past the tile (seen on the mirror). */}
        {consequence && <p className="mt-1 max-w-[220px] text-xs leading-snug text-destructive">{consequence}</p>}
      </TableCell>
      {/* Categoria: the icon on a neutral square (D-CF13), the sub-category as a second line */}
      <TableCell>
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md bg-muted">
            {CatIcon ? (
              <Suspense fallback={null}>
                <CatIcon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              </Suspense>
            ) : (
              <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" />
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm">{expense.categoryName}</p>
            {expense.subCategoryName && <p className="truncate text-xs text-muted-foreground">{expense.subCategoryName}</p>}
          </div>
        </div>
      </TableCell>
      <TableCell className="text-sm text-muted-foreground">{accountName ?? ''}</TableCell>
      <TableCell className={cn('text-right', FIGURE_CLASS)}>
        {/* The feed figure tokens (--feed-income-figure / --feed-expense-figure) carry the theme's rule on movements; a scheduled row is muted. */}
        <span
          className={cn(
            'font-medium',
            jar ? 'text-jar-figure' : scheduled || expense.type === 'transfer' ? 'text-muted-foreground' : expense.type === 'income' ? 'text-feed-income-figure' : 'text-feed-expense-figure',
          )}
        >
          {amountParts(expense)}
        </span>
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1">
          {/* While the delete is armed the row has one action; the pencil gives its room to «Conferma»
              so the column keeps its width (the armed row grew the table 40px past the tile). */}
          {!armed && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onEdit(expense)}
              // Disabled during a delete: an edit racing a delete could leave a balance moved twice.
              disabled={disabled}
              aria-label={isDemo ? 'Modifica — non disponibile in modalità demo' : `Modifica ${rowName}`}
              title={isDemo ? 'Non disponibile in modalità demo' : undefined}
            >
              <Edit className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
          {/* A salvadanaio's movement is corrected and deleted in its own window. */}
          {!jar && (
          <Button
            ref={deleteRef}
            variant={armed ? 'destructive' : 'ghost'}
            size="sm"
            className="group"
            onClick={isSeries ? () => onDelete(expense) : onArmedClick}
            onBlur={isSeries ? undefined : onBlur}
            disabled={disabled}
            aria-pressed={isSeries ? undefined : armed}
            aria-label={
              isDemo
                ? 'Elimina — non disponibile in modalità demo'
                : isSeries
                  ? `Elimina ${rowName} o la sua serie`
                  : armed
                    ? `Premi di nuovo per eliminare ${rowName}`
                    : `Elimina ${rowName}`
            }
            title={isDemo ? 'Non disponibile in modalità demo' : undefined}
          >
            {armed ? <span className="px-1 text-xs">Conferma</span> : <RestingBin />}
          </Button>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}

// ─── The table ────────────────────────────────────────────────────────────────

export function ExpenseTable({ expenses, onEdit, onRefresh, isDemo = false, hasActiveFilters = false, categories = [], now, memberNames = null, accountNames, upcomingGroup = false }: ExpenseTableProps) {
  const { user } = useAuth();
  const { ownerId } = useActiveAccount();
  const queryClient = useQueryClient();

  // categoryId → { icon, color } for icon display in the category cell
  const categoryMetaMap = useMemo(
    () => new Map(categories.map(c => [c.id, { icon: c.icon, color: c.color }])),
    [categories]
  );

  // ========== State Management ==========

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(20);
  // Multi-column sort: col determines which column, dir the direction
  const [sortCol, setSortCol] = useState<'amount' | 'date' | 'category' | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  // The one question a series adds to a delete: «solo questa o tutte?»
  const [seriesRequest, setSeriesRequest] = useState<SeriesDeleteRequest | null>(null);
  // One live region for the whole table (one per row made a reader hear «annullata» on every Tab).
  const [announcement, setAnnouncement] = useState('');
  const announce = useCallback((text: string) => setAnnouncement(text), []);

  // ========== Delete Handlers ==========

  const deleteSingleExpense = async (expense: Expense) => {
    // Read before the try, and the reset after the catch rather than in a finally: the React
    // Compiler does not compile a logical expression inside a try/catch, nor a try/finally.
    const invalidationOwner = user && ownerId ? ownerId : null;
    try {
      setDeletingId(expense.id);
      // Give back what the row has applied — both accounts of a transfer — before deleting it;
      // a row still waiting for its date moved nothing (lib/utils/cashSettlement.ts).
      // The row's fee goes with it (lib/utils/expenseFee.ts), its balance given back too.
      const rows = rowsDeletedWith(expense, await getFeeOf(expense));
      if (await reverseAppliedBalances(rows)) {
        if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(invalidationOwner) });
      }
      await deleteExpenseRows(expense.userId, rows);
      toast.success('Voce eliminata con successo');
      onRefresh();
    } catch (error) {
      console.error('Error deleting expense:', error);
      toast.error('Errore nell\'eliminazione della voce', { description: describeWriteError(error) });
    }
    setDeletingId(null);
  };

  const deleteAllRecurringExpenses = async (recurringParentId: string) => {
    // The series query is scoped by owner (firestore.rules refuses an unscoped list), so
    // without an owner there is nothing to delete — and no way to ask for it.
    if (!ownerId) return;
    const invalidationOwner = user && ownerId ? ownerId : null;
    try {
      setDeletingId(recurringParentId);
      // Give back what the occurrences already happened have applied, their fees included, in one
      // transaction (lib/utils/expenseFee.ts); the ones still waiting for their date moved nothing.
      const seriesExpenses = await getExpensesByRecurringParentId(ownerId, recurringParentId);
      if (await reverseAppliedBalances([...seriesExpenses, ...(await getFeesOf(ownerId, seriesExpenses))])) {
        if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(invalidationOwner) });
      }
      await deleteRecurringExpenses(ownerId, recurringParentId);
      toast.success('Tutte le voci ricorrenti sono state eliminate');
      onRefresh();
    } catch (error) {
      console.error('Error deleting recurring expenses:', error);
      toast.error('Errore nell\'eliminazione delle voci ricorrenti');
    }
    setDeletingId(null);
  };

  const deleteAllInstallmentExpenses = async (installmentParentId: string) => {
    // The series query is scoped by owner (firestore.rules refuses an unscoped list), so
    // without an owner there is nothing to delete — and no way to ask for it.
    if (!ownerId) return;
    const invalidationOwner = user && ownerId ? ownerId : null;
    try {
      setDeletingId(installmentParentId);
      // Give back what the instalments already due have applied, their fees included, in one
      // transaction; the ones still waiting for their date moved nothing.
      const seriesExpenses = await getExpensesByInstallmentParentId(ownerId, installmentParentId);
      if (await reverseAppliedBalances([...seriesExpenses, ...(await getFeesOf(ownerId, seriesExpenses))])) {
        if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(invalidationOwner) });
      }
      await deleteInstallmentExpenses(ownerId, installmentParentId);
      toast.success('Tutte le rate sono state eliminate');
      onRefresh();
    } catch (error) {
      console.error('Error deleting installment expenses:', error);
      toast.error('Errore nell\'eliminazione delle rate');
    }
    setDeletingId(null);
  };

  /** A plain row arrives here from its own armed confirm; a series row opens the question. */
  const handleDelete = (expense: Expense) => {
    const mode = resolveSeriesDeleteMode(expense);
    if (mode) {
      setSeriesRequest({ expense, mode });
      return;
    }
    void deleteSingleExpense(expense);
  };

  const handleDeleteSeries = (expense: Expense) => {
    setSeriesRequest(null);
    if (expense.isInstallment && expense.installmentParentId) {
      void deleteAllInstallmentExpenses(expense.installmentParentId);
    } else if (expense.isRecurring && expense.recurringParentId) {
      void deleteAllRecurringExpenses(expense.recurringParentId);
    }
  };

  // ========== Pagination and Sorting Logic ==========

  const totalPages = Math.ceil(expenses.length / pageSize);
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = startIndex + pageSize;

  /**
   * Three-state sort: a column cycles through its default direction, the other, then no sort
   * (the original date order) — the third state is the way back to the default view.
   */
  const sortedExpenses = useMemo(() => {
    if (sortCol === null) return expenses;
    return [...expenses].sort((a, b) => {
      let cmp = 0;
      if (sortCol === 'amount') {
        cmp = displayAmountOf(b) - displayAmountOf(a);
      } else if (sortCol === 'date') {
        cmp = getExpenseDate(b.date).getTime() - getExpenseDate(a.date).getTime();
      } else if (sortCol === 'category') {
        cmp = b.categoryName.localeCompare(a.categoryName, 'it');
      }
      return sortDir === 'desc' ? cmp : -cmp;
    });
  }, [expenses, sortCol, sortDir]);

  // The group of what is still to come goes first, each side keeping the order the sort gave it (D-CF13).
  const upcomingSplit = useMemo(() => {
    if (!upcomingGroup || !now) return { rows: sortedExpenses, upcoming: [] as Expense[] };
    const { upcoming, happened } = splitUpcoming(sortedExpenses, now);
    return { rows: [...upcoming, ...happened], upcoming };
  }, [sortedExpenses, upcomingGroup, now]);
  const upcomingTotal = useMemo(() => describeUpcomingTotal(upcomingSplit.upcoming), [upcomingSplit.upcoming]);
  // What the list holds, as one net figure at the foot: the sum of the rows it lists, filters included.
  const listTotal = useMemo(() => sumSignedMovements(expenses), [expenses]);

  // Paginate sorted expenses
  const paginatedExpenses = useMemo(() => {
    return upcomingSplit.rows.slice(startIndex, endIndex);
  }, [upcomingSplit.rows, startIndex, endIndex]);
  const addedIds = useAddedRows(paginatedExpenses.map((expense) => expense.id));

  /**
   * Why reset sort when the expenses array changes, and page 1 when the view changes?
   *
   * The expenses prop is pre-filtered by parent (e.g., by month, type, category).
   * When filters change, user likely wants to see the new filtered data in default
   * date order, not in whatever sort state was previously active. Clearing sort
   * provides a predictable "reset" behavior when switching filters.
   *
   * - If expenses.length changes (add/delete), staying on page 3 might show empty results
   * - If sort or page size changes, the "page 3" items are now completely different items
   *
   * Both adjustments happen during render, keyed on the previous values (React's "adjusting
   * state when a prop changes"): a setter called synchronously in an effect is banned by
   * `react-hooks/set-state-in-effect`, and this way the reset lands in the same commit.
   */
  const [prevView, setPrevView] = useState({ length: expenses.length, sortCol, sortDir, pageSize });
  if (prevView.length !== expenses.length) {
    // A new list clears the sort, and the cleared sort is what the next render will see.
    setPrevView({ length: expenses.length, sortCol: null, sortDir, pageSize });
    setSortCol(null);
    setCurrentPage(1);
  } else if (prevView.sortCol !== sortCol || prevView.sortDir !== sortDir || prevView.pageSize !== pageSize) {
    setPrevView({ length: expenses.length, sortCol, sortDir, pageSize });
    setCurrentPage(1);
  }

  const handlePreviousPage = () => {
    setCurrentPage((prev: number) => Math.max(1, prev - 1));
  };

  const handleNextPage = () => {
    setCurrentPage((prev: number) => Math.min(totalPages, prev + 1));
  };

  // ========== Event Handlers ==========

  /**
   * Multi-column sort handler.
   * Click a new column: activates it with its default direction.
   * Click active column: flips direction. Click again: resets.
   * Default directions: amount=desc (high→low), date=desc (newest→oldest), category=asc (A→Z).
   */
  const handleSort = (col: 'amount' | 'date' | 'category') => {
    const defaultDir: 'asc' | 'desc' = col === 'category' ? 'asc' : 'desc';
    if (sortCol !== col) {
      setSortCol(col);
      setSortDir(defaultDir);
    } else if (sortDir === defaultDir) {
      setSortDir(defaultDir === 'desc' ? 'asc' : 'desc');
    } else {
      setSortCol(null);
    }
  };

  /** `aria-sort` of a sortable header: the sorted column says its direction, the others nothing. */
  const ariaSortOf = (col: 'amount' | 'date' | 'category'): 'ascending' | 'descending' | undefined =>
    sortCol === col ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined;

  const sortIcon = (col: 'amount' | 'date' | 'category') =>
    sortCol === col ? (
      sortDir === 'desc' ? <ArrowDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" /> : <ArrowUp className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
    ) : (
      <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground/50" aria-hidden="true" />
    );

  // ========== Render ==========

  if (expenses.length === 0) {
    return (
      <EmptyState
        message={
          hasActiveFilters
            ? 'Nessun movimento passa i filtri applicati: azzerali per rivedere il periodo intero.'
            : 'Nessun movimento registrato nel periodo: aggiungi la prima voce per iniziare a tracciare.'
        }
      />
    );
  }

  const busyFor = (expense: Expense) =>
    deletingId === expense.id || (!!expense.recurringParentId && deletingId === expense.recurringParentId) || (!!expense.installmentParentId && deletingId === expense.installmentParentId);

  return (
    <>
      <div className="space-y-4">
        <div className="rounded-md border">
          {/* `overflow-visible`: the container of the shared Table scrolls on x and would take the sticky header with it */}
          <Table containerClassName="overflow-visible">
            <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)] [&_tr]:border-b-0">
              <TableRow>
                <TableHead className="w-[110px]" aria-sort={ariaSortOf('date')}>
                  <button
                    onClick={() => handleSort('date')}
                    className="flex cursor-pointer items-center gap-1 transition-colors hover:text-foreground"
                    aria-label="Ordina per data"
                    type="button"
                  >
                    <span>Data</span>
                    {sortIcon('date')}
                  </button>
                </TableHead>
                <TableHead>Voce</TableHead>
                <TableHead aria-sort={ariaSortOf('category')}>
                  <button
                    onClick={() => handleSort('category')}
                    className="flex cursor-pointer items-center gap-1 transition-colors hover:text-foreground"
                    aria-label="Ordina per categoria"
                    type="button"
                  >
                    <span>Categoria</span>
                    {sortIcon('category')}
                  </button>
                </TableHead>
                <TableHead>Conto</TableHead>
                <TableHead className="w-[120px] text-right" aria-sort={ariaSortOf('amount')}>
                  <button
                    onClick={() => handleSort('amount')}
                    className="flex w-full cursor-pointer items-center justify-end gap-1 transition-colors hover:text-foreground"
                    aria-label="Ordina per importo"
                    type="button"
                  >
                    <span>Importo</span>
                    {sortIcon('amount')}
                  </button>
                </TableHead>
                <TableHead className="w-[100px]"><span className="sr-only">Azioni</span></TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {paginatedExpenses.map((expense: Expense, index) => (
                <Fragment key={expense.id}>
                  {index === 0 && startIndex < upcomingSplit.upcoming.length && (
                    <GroupHeaderRow label={UPCOMING_GROUP_LABEL} total={upcomingTotal} />
                  )}
                  <ExpenseTableRow
                    expense={expense}
                    scheduled={now ? isScheduledRow(expense, now) : false}
                    ownerLabel={memberNames ? resolveOwnerLabel(expense, memberNames) : null}
                    accountName={expense.linkedCashAssetId ? (accountNames?.get(expense.linkedCashAssetId) ?? null) : null}
                    inUpcomingGroup={upcomingSplit.upcoming.length > 0 && startIndex + index < upcomingSplit.upcoming.length}
                    categoryMeta={categoryMetaMap.get(expense.categoryId)}
                    isDemo={isDemo}
                    busy={busyFor(expense)}
                    added={addedIds.has(expense.id)}
                    onEdit={onEdit}
                    onDelete={handleDelete}
                    announce={announce}
                  />
                </Fragment>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow data-table-total="">
                <TableCell colSpan={4} className="text-sm font-medium text-muted-foreground">
                  Totale delle {expenses.length} {expenses.length === 1 ? 'voce' : 'voci'}
                </TableCell>
                <TableCell className={cn('text-right font-medium', FIGURE_CLASS)}>{formatSignedEuro(listTotal, false)}</TableCell>
                <TableCell />
              </TableRow>
            </TableFooter>
          </Table>
        </div>

        {/* Pagination Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-2">
          {/* Left: rows-per-page selector + count */}
          <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
            <span className="hidden shrink-0 sm:inline">Righe per pagina</span>
            <Select
              value={String(pageSize)}
              onValueChange={(v) => setPageSize(Number(v) as PageSizeOption)}
            >
              <SelectTrigger
                className="h-8 w-[70px] text-sm"
                aria-label="Righe per pagina"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZE_OPTIONS.map(n => (
                  <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className={cn('shrink-0', FIGURE_CLASS)}>
              {startIndex + 1}-{Math.min(endIndex, expenses.length)} di {expenses.length}
            </span>
          </div>

          {/* Right: prev / page indicator / next */}
          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handlePreviousPage}
                disabled={currentPage === 1}
              >
                <ChevronLeft className="mr-1 h-4 w-4" aria-hidden="true" />
                Precedente
              </Button>
              <div className={cn('text-sm font-medium', FIGURE_CLASS)}>
                {currentPage} / {totalPages}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleNextPage}
                disabled={currentPage === totalPages}
              >
                Successiva
                <ChevronRight className="ml-1 h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>

        {/* The table's one live region: arm and disarm are sentences, spoken here. */}
        <span className="sr-only" role="status" aria-live="polite">
          {announcement}
        </span>
      </div>

      <SeriesDeleteDialog
        request={seriesRequest}
        onClose={() => setSeriesRequest(null)}
        busy={!!deletingId}
        onDeleteOne={(expense) => {
          setSeriesRequest(null);
          void deleteSingleExpense(expense);
        }}
        onDeleteAll={handleDeleteSeries}
      />
    </>
  );
}
