/**
 * Cashflow › Tracciamento — a verdict over a tile grid (2026-08-22).
 *
 * The tab answers «come sta andando il mese (o il periodo scelto)?» before any number: the
 * rule-generated verdict (lib/utils/cashflowNarrative.ts) sits at the top next to the period
 * picker, and under it a 12-column bento of tiles, each answering ONE question with a reading
 * line over its figures. The inventory (TransactionFeed / ExpenseTable) is the last tile.
 *
 *   Below desktop:    ONE sequence, the desktop DOM (DESIGN.md → The First-Screen Rule;
 *                     composed since 2026-10-12): title → [periodo · Aggiungi] in the
 *                     verdict's axis slot → the first sentence (or the title alone) → the strip of
 *                     three — Entrate, Spese, Risparmio, the trio of THE tile lifted whole — → the
 *                     calendar's scope line → «Il perché» → Cashflow del periodo, open, its trio's
 *                     values hidden and its chart at 120px → «Il resto della pagina» → Spese,
 *                     Entrate, Andamento del mese (a month only), Risparmio nel tempo, Movimenti as closed rows (`useMobileSections`,
 *                     doc/guide/cashflow-tracciamento.md § Composizione mobile). The «+» saves and
 *                     opens Movimenti on the row it wrote, the focus on it.
 *   Desktop (12 col): Cashflow del periodo (5, 2 rows) | Spese (4) | Entrate (3)
 *                                                      | Andamento del mese (7, a month only)
 *                     Risparmio nel tempo (12; 7 beside the lead when the period is not a month)
 *                     Movimenti (12)
 *
 * ONE period axis governs the verdict and every tile — and what the tab READS: the page hands it
 * the rows of `trackingWindow(period)` (lib/utils/expenseWindows.ts: the period and the twelve
 * months before it), not the account's history, so the period lives in the page beside that read
 * and a new period is a new read. While one is in flight the pickers stay mounted and the tiles
 * wait as a skeleton. The toolbar filters (search, categories,
 * subcategory, account, owner, sort) narrow ONLY the Movimenti list: a verdict computed on the
 * «Alimentari» filter would read «speso più di quanto è entrato» over a slice that has no
 * income by construction.
 *
 * FILTER ARCHITECTURE (unchanged): period → type/category → subcategory, with the cascading
 * reset (changing the category selection resets the subcategory). The owner filter
 * («Intestatario», lib/utils/movementsOwnerFilter.ts) exists only with Divisione on. Every
 * number the tiles show is born in lib/utils/tracciamentoSummary.ts; the words in
 * cashflowNarrative.ts.
 */
'use client';

import { Fragment, useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getBudgetConfig, saveBudgetConfig } from '@/lib/services/budgetService';
import { useAuth } from '@/contexts/AuthContext';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { Expense, ExpenseCategory, ExpenseType, EXPENSE_TYPE_LABELS } from '@/types/expenses';
import type { FamilyMember } from '@/types/assets';
import {
  OWNER_FILTER_ALL,
  listOwnerFilterOptions,
  matchesOwnerFilter,
} from '@/lib/utils/movementsOwnerFilter';
import { MOVEMENT_TYPE_ORDER, splitCategorySelection } from '@/lib/utils/movementsTypeFilter';
import {
  getExpensesByRecurringParentId,
  getExpensesByInstallmentParentId,
} from '@/lib/services/expenseService';
import { reverseAppliedBalances } from '@/lib/services/cashBalanceReconciliation';
import { rowsDeletedWith } from '@/lib/utils/expenseFee';
import { isRepayableDebt } from '@/lib/utils/mortgageRepayment';
import { queryKeys } from '@/lib/query/queryKeys';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { X, Search, Download, Plus, ArrowRight } from 'lucide-react';

import { ExpenseDialog, type SavedExpense } from '@/components/expenses/ExpenseDialog';
import { ExpenseTable } from '@/components/expenses/ExpenseTable';
import { SeriesDeleteDialog, resolveSeriesDeleteMode, type SeriesDeleteRequest } from '@/components/expenses/SeriesDeleteDialog';
import { LinkSeriesDialog, type LinkSeriesRequest } from '@/components/expenses/LinkSeriesDialog';
import { useAssets } from '@/lib/hooks/useAssets';
import { TransactionFeed } from '@/components/cashflow/TransactionFeed';
import { SegmentedPill } from '@/components/ui/segmented-pill';
import { MobileFiltersDrawer } from '@/components/cashflow/MobileFiltersDrawer';
import { PageVerdict, type PendingVerdict } from '@/components/ui/page-verdict';
import { TILE_CELL_CLASS, TILE_FOOTER_ACTION_CLASS, TILE_ROW_CELL_CLASS } from '@/components/ui/tile';
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import { ErrorNotice } from '@/components/ui/error-notice';
import { VerdictStrip } from '@/components/ui/verdict-strip';
import { PageRest } from '@/components/ui/page-rest';
import { useMobileSections, type SectionSpec } from '@/lib/hooks/useMobileSections';
import { useTabletComposition, useTabletStage } from '@/lib/hooks/useTabletComposition';
import {
  COMPACT_GRID_CLASS,
  COMPACT_GRID_WRAPPER_CLASS,
  INDEX_CLASS,
  LEAD_CELL_CLASS,
  REST_CELL_CLASS,
  STAGE_CLASS,
  STAGE_WRAPPER_CLASS,
  VERDICT_CELL_CLASS,
} from '@/lib/utils/tabletComposition';
import { narrativeToText } from '@/lib/utils/narrative';
import { describeReadFailure, resolveSurfaceState } from '@/lib/utils/statesNarrative';
import { CategoryTile } from '@/components/dashboard/overview/CategoryTile';
import { MealVoucherBadge } from '@/components/cashflow/MealVoucherBadge';
import { PeriodFigures } from '@/components/cashflow/PeriodFigures';
import { EntrateSpeseRisparmioTile, type FlowsView } from '@/components/cashflow/tiles/EntrateSpeseRisparmioTile';
import { MovimentiTile } from '@/components/cashflow/tiles/MovimentiTile';
import { MosaicoTile } from '@/components/cashflow/tiles/MosaicoTile';
import { buildAnnualQuota } from '@/lib/utils/annualQuota';
import { TettoEBudgetDialog, type BudgetWindowValues } from '@/components/cashflow/budget/TettoEBudgetDialog';
import {
  buildAnnualMosaic,
  buildBudgetMosaic,
  buildCategoryEntries,
  buildBudgetRows,
  collectMosaicSpending,
  type MosaicCell,
} from '@/lib/utils/budgetMosaic';
import { describeBudgetMosaic, describeCategoryEntries, describeExcludedLine, describeMosaicAnswer, describeMosaicHead } from '@/lib/utils/budgetMosaicNarrative';
import { countsTowardBudget, reconcileBudgetItems } from '@/lib/utils/budgetUtils';
import { DaControllareTile } from '@/components/cashflow/tiles/DaControllareTile';
import { useRecurringReminders } from '@/lib/hooks/useRecurringReminders';
import { buildRenewal, describeDebitRemoved, describeRenewed, periodContainsToday, reminderName, type SeriesEnd } from '@/lib/utils/recurringReminders';
import { DEFAULT_ALERT_THRESHOLDS } from '@/types/budget';
import { monthKeyOf } from '@/lib/utils/budgetHistory';
import { readSavingsGoal, savingsGoalAt, withSavingsGoal } from '@/lib/utils/savingsGoal';
import { getItalyMonthYear, getItalyYear } from '@/lib/utils/dateHelpers';
import { SalvadanaiTile } from '@/components/savings-jars/SalvadanaiTile';
import { SavingsJarDialog, type JarTarget } from '@/components/savings-jars/SavingsJarDialog';
import { useSavingsJars } from '@/lib/hooks/useSavingsJars';
import { isJarRow, summarizeJars, toJarRows, withJarRows } from '@/lib/utils/savingsJars';
import { AccantonamentiTile } from '@/components/cashflow/tiles/AccantonamentiTile';
import { ProvisionDialog } from '@/components/cashflow/ProvisionDialog';
import { useProvisions } from '@/lib/hooks/useProvisions';
import { cashAmountOf, coveredAmountOf } from '@/lib/utils/provisions';
import { findAvoidedOverruns } from '@/lib/utils/provisionBudget';
import { PROVISION_LABEL, describeAvoidedOverrun, displayAmountOf } from '@/lib/utils/provisionNarrative';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import { useTrendExcludedMonths } from '@/lib/hooks/useTrendExcludedMonths';
import { AndamentoTile } from '@/components/cashflow/tiles/AndamentoTile';
import {
  TREND_STORAGE_KEY,
  TREND_VIEW_STORAGE_KEY,
  buildMonthsAtDay,
  buildSpendingTrend,
  parseTrendChoice,
  parseTrendView,
  readSpendingTrend,
  resolveTrendComparison,
  type TrendComparisonId,
  type TrendView,
} from '@/lib/utils/spendingTrend';

import { format } from 'date-fns';
import { toast } from 'sonner';
import { PeriodPicker } from '@/components/ui/period-picker';
import { type Period } from '@/lib/utils/period';
import { MultiSelect, type MultiSelectGroup } from '@/components/ui/multi-select';
import { getExpenseDate } from '@/lib/utils/expenseHelpers';
import { cn } from '@/lib/utils';
import { resolveTrackingBudget, selectTrackingBudgetStrip } from '@/lib/utils/trackingBudget';
import {
  TRACKING_REST_ID,
  TRACKING_SECTION_IDS,
  TRACKING_TRIO_BLOCK,
  buildTrailingMonthFlows,
  selectSavingsCells,
  computePeriodDelta,
  currentComparisonWindow,
  filterExpensesByPeriod,
  previousComparisonWindow,
  rankCategories,
  resolveAnchorMonth,
  resolveFlowWindow,
  resolvePeriodCalendar,
  FEED_PAGE_SIZE,
  growFeedWindow,
  summarizeMovements,
  summarizePeriodCashflow,
  summarizeScheduled,
  summarizeSavingsHistory,
} from '@/lib/utils/tracciamentoSummary';
import {
  TRACKING_CLOSED_ASIDES,
  buildCashflowVerdict,
  describeCategoryShare,
  describeFlowsReading,
  describeFlowsWindow,
  describeMovements,
  describeFilteredMovements,
  describeMovementsCount,
  describePreviousPeriodLabel,
  describeSavingsViewReading,
  describeMonthsAtDay,
  describeSpendingTrend,
  describeTrackingClosedAnswers,
  describePeriodSubject,
  buildTrackingBudgetVerdict,
  describeCeilingClosing,
} from '@/lib/utils/cashflowNarrative';
import { RowAnswers } from '@/components/ui/row-answers';

/**
 * The rows of the phone composition, in the DOM's order (The Closed-Row Rule; CF10, D-CF17): with a month
 * «Andamento del mese» is THE tile and every other tile a row — Spese e budget, Entrate spese e risparmio,
 * Movimenti, Entrate per categoria; with any other period there is no Andamento and «Entrate, spese e
 * risparmio» is THE tile. Module-level, as the controller asks (a literal array would rebuild every handler
 * on every render). No row ever carries `failed`: the tab reads two keys, and a failed read is the whole
 * tab's `ErrorNotice`.
 */
const TRACKING_SECTIONS: readonly SectionSpec[] = [
  { id: TRACKING_SECTION_IDS.spese, eyebrow: 'Spese e budget per categoria' },
  { id: TRACKING_SECTION_IDS.periodo, eyebrow: 'Entrate, spese e risparmio' },
  { id: TRACKING_SECTION_IDS.movimenti, eyebrow: 'Movimenti' },
  { id: TRACKING_SECTION_IDS.entrate, eyebrow: 'Entrate per categoria' },
];
/** Not a month: «Entrate, spese e risparmio» leads, the other three are the rows. */
const TRACKING_SECTIONS_WITHOUT_TREND: readonly SectionSpec[] = TRACKING_SECTIONS.filter((section) => section.id !== TRACKING_SECTION_IDS.periodo);
/**
 * The rows of the composed tab, in DOM order (the tablet's since 2026-10-16). An open accantonamento and a salvadanaio
 * bring a row of their own before Movimenti (D-CF43, D-CF56); without them there is no tile and no row.
 */
function trackingSectionsOf(hasTrend: boolean, hasProvisions: boolean, hasJars: boolean): readonly SectionSpec[] {
  const extra: SectionSpec[] = [
    ...(hasProvisions ? [{ id: TRACKING_SECTION_IDS.accantonamenti, eyebrow: 'Accantonamenti' }] : []),
    ...(hasJars ? [{ id: TRACKING_SECTION_IDS.salvadanai, eyebrow: 'Salvadanai' }] : []),
  ];
  return (hasTrend ? TRACKING_SECTIONS : TRACKING_SECTIONS_WITHOUT_TREND).flatMap((section) => (section.id === TRACKING_SECTION_IDS.movimenti ? [...extra, section] : [section]));
}

/**
 * Where each cell sits at 1440 (D-CF16): placed explicitly, because the DOM keeps the phone's order (Andamento,
 * the mosaic, Entrate spese e risparmio, Movimenti, Entrate per categoria) and the grid reads otherwise.
 */
const LAYOUT_WITH_TREND = {
  spese: 'desktop:col-span-6 desktop:col-start-7 desktop:row-start-1',
  periodo: 'desktop:col-span-8 desktop:col-start-1 desktop:row-start-2',
  entrate: 'desktop:col-span-4 desktop:col-start-9 desktop:row-start-2',
  movimenti: 'desktop:col-span-12 desktop:col-start-1 desktop:row-start-3',
} as const;
/**
 * Not a month, no Andamento (D-CF35): «Entrate, spese e risparmio» 8 + «Entrate per categoria» 4 lead the page,
 * the mosaic takes row 2 whole, Movimenti row 3.
 */
const LAYOUT_WITHOUT_TREND = {
  spese: 'desktop:col-span-12 desktop:col-start-1 desktop:row-start-2',
  periodo: 'desktop:col-span-8 desktop:col-start-1 desktop:row-start-1',
  entrate: 'desktop:col-span-4 desktop:col-start-9 desktop:row-start-1',
  movimenti: 'desktop:col-span-12 desktop:col-start-1 desktop:row-start-3',
} as const;

const SKELETON_CELLS_WITH_TREND = [
  { span: 6, lines: 8 },
  { span: 6, lines: 8 },
  { span: 8, lines: 6 },
  { span: 4, lines: 4 },
  { span: 12, lines: 8 },
];
/** Not a month (D-CF35): Entrate spese e risparmio 8 + Entrate 4, the mosaic 12, Movimenti 12. */
const SKELETON_CELLS = [
  { span: 8, lines: 6 },
  { span: 4, lines: 6 },
  { span: 12, lines: 6 },
  { span: 12, lines: 8 },
];

// ─── Main component ───────────────────────────────────────────────────────────

interface ExpenseTrackingTabProps {
  /** Opens the sibling tab «Analisi spese»: a button, not a link — the route does not change. */
  onOpenAnalisi: () => void;
  /**
   * The rows of `trackingWindow(period)`: the period whole, scheduled rows included, and the twelve
   * months before it — what the delta, the flow chart and the savings history read behind the
   * period. NOT the account's history: a row outside the window is simply not here.
   */
  windowExpenses: Expense[];
  /** The page's axis, owned by the page because the window it reads follows it. */
  period: Period;
  onPeriodChange: (period: Period) => void;
  /** The oldest and newest row of the account: the pickers' month grid is on between them (`pickerMonthRange`). */
  bounds: { oldest: Date; newest: Date } | null | undefined;
  categories: ExpenseCategory[];
  /** «last year» for the suggested amount of a new budget (the window «Tetto e budget»). */
  historyStartYear: number;
  /** The period's window or the categories are being read for the first time. */
  loading: boolean;
  /** The queries behind `windowExpenses`/`categories` failed: say so, never render zeros. */
  loadFailed: boolean;
  onRefresh: () => Promise<void>;
  /** id→name map for cash assets; built in the parent to avoid a cross-domain subscription here. */
  assetNameMap: Map<string, string>;
  /** Cashflow › Divisione is on: the owner filter and the owner chips exist. */
  splitEnabled: boolean;
  /** The household, from the settings — the people a row can be attributed to. */
  familyMembers: FamilyMember[];
  /**
   * The «Intestatario» filter this tab should open on, from `?owner=` — how «Attribuisci spese»
   * on Divisione hands over the rows to work through. Null on every other entry, which leaves
   * the filter where the reader left it.
   */
  initialOwnerId?: string | null;
  /**
   * The tab is the one on screen. Every Cashflow tab stays mounted (`forceMount`), and a
   * `role="alert"` under `display: none` is never heard: `PageRest` remounts on activation
   * (`key`), so the failed-reads announcement — were there one — speaks for the tab that shows.
   */
  active: boolean;
}

interface ListFilters {
  selectedTypes: ExpenseType[];
  selectedCatIds: string[];
  /** 'all', or a subcategory id — only meaningful when ONE plain category is selected. */
  subCategoryId: string;
  searchQuery: string;
  /** 'all', or an account id present in the period. */
  accountId: string;
  /** 'all', 'common', 'unassigned' or a member id (movementsOwnerFilter.ts). */
  ownerId: string;
  /** The members that still exist, for the «unassigned» case. */
  knownMemberIds: Set<string>;
}

/**
 * Cumulative AND filtering (progressive narrowing): every active filter must match —
 * type/category, then subcategory, then the free-text search, then the account, then the
 * owner. OR would widen the list (Type="income" OR Category="groceries"); AND narrows it.
 */
function applyListFilters(expenses: Expense[], filters: ListFilters): Expense[] {
  let filtered = expenses;

  if (filters.selectedTypes.length > 0 || filters.selectedCatIds.length > 0) {
    const typeSet = new Set(filters.selectedTypes);
    const catIdSet = new Set(filters.selectedCatIds);
    filtered = filtered.filter((e) => typeSet.has(e.type) || catIdSet.has(e.categoryId));
  }

  if (filters.subCategoryId !== 'all') {
    filtered = filtered.filter((e) => e.subCategoryId === filters.subCategoryId);
  }

  // Free-text search across notes, category name, subcategory name — plus amount. The
  // Italian decimal comma is normalised to a dot so "76,45" and "76.45" both work, then
  // substring-matched against the absolute amount with two decimals: "76" matches 76,45 /
  // 176 / 1276, "76,45" the exact amount. The sign is ignored — the UI never shows it.
  const q = filters.searchQuery.trim().toLowerCase();
  if (q) {
    const amountQuery = q.replace(',', '.');
    const isNumericQuery = amountQuery !== '' && !Number.isNaN(Number(amountQuery));
    filtered = filtered.filter((e) => {
      if (
        e.notes?.toLowerCase().includes(q) ||
        e.categoryName.toLowerCase().includes(q) ||
        e.subCategoryName?.toLowerCase().includes(q)
      ) {
        return true;
      }
      return isNumericQuery && displayAmountOf(e).toFixed(2).includes(amountQuery);
    });
  }

  if (filters.accountId !== 'all') {
    filtered = filtered.filter((e) => e.linkedCashAssetId === filters.accountId);
  }

  if (filters.ownerId !== OWNER_FILTER_ALL) {
    filtered = filtered.filter((e) => matchesOwnerFilter(e, filters.ownerId, filters.knownMemberIds));
  }

  return filtered;
}

/** A salvadanaio's movement has no category, type or member: a filter on one of those leaves it out. */
function filterJarRows(rows: Expense[], filters: ListFilters): Expense[] {
  if (filters.selectedTypes.length > 0 || filters.selectedCatIds.length > 0 || filters.ownerId !== OWNER_FILTER_ALL) return [];
  return applyListFilters(rows, filters);
}

type MobileSortKey = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc' | 'category-asc';

function sortRows(rows: readonly Expense[], sortKey: MobileSortKey): Expense[] {
  return [...rows].sort((a, b) => {
    switch (sortKey) {
      case 'date-desc':
        return getExpenseDate(b.date).getTime() - getExpenseDate(a.date).getTime();
      case 'date-asc':
        return getExpenseDate(a.date).getTime() - getExpenseDate(b.date).getTime();
      case 'amount-desc':
        return displayAmountOf(b) - displayAmountOf(a);
      case 'amount-asc':
        return displayAmountOf(a) - displayAmountOf(b);
      case 'category-asc':
        return a.categoryName.localeCompare(b.categoryName, 'it');
      default:
        return 0;
    }
  });
}

// Module-level loader: an `import()` inside the component keeps the React Compiler from compiling it.
const loadExpenseService = () => import('@/lib/services/expenseService');
const loadReminderService = () => import('@/lib/services/recurringReminderService');

/** One row answers with `markDebitChecked`, several with `markDebitsChecked` (kept out of the component: it branches). */
async function writeArrivedAnswer(
  markOne: (id: string, day: string) => Promise<void>,
  markMany: (ids: readonly string[], day: string) => Promise<void>,
  ids: string[],
  day: string,
): Promise<void> {
  if (ids.length === 1) await markOne(ids[0], day);
  else await markMany(ids, day);
}

/** What «Non è arrivato» frees in the month's «puoi spendere ancora»: the row's amount, only with a ceiling, in the running month and inside the budget; else null. */
function amountFreedInRunningMonth(
  hasCeiling: boolean,
  expense: Expense,
  today: { year: number; month: number },
  expenseMonth: { year: number; month: number },
): number | null {
  const inRunningMonth = expenseMonth.year === today.year && expenseMonth.month === today.month;
  return hasCeiling && inRunningMonth && countsTowardBudget(expense) ? Math.abs(expense.amount) : null;
}

/** The message after «Rinnova», when it wrote rows. */
function toastRenewed(name: string, written: { count: number; first: Date | null; last: Date | null }): void {
  if (written.first && written.last) toast.success(describeRenewed(name, written.count, written.first, written.last));
}

/** Where the desktop list view is remembered; read once at mount, written on every switch. */
const LIST_VIEW_STORAGE_KEY = 'cashflow.movimenti.vista';

function readStoredListView(): 'feed' | 'table' {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(LIST_VIEW_STORAGE_KEY) === 'table' ? 'table' : 'feed';
  } catch {
    return 'feed';
  }
}

/** The comparison of «Andamento del mese» the reader chose on this device, null when none (or no storage). */
function readStoredTrendChoice(): TrendComparisonId | null {
  try {
    return typeof window === 'undefined' ? null : parseTrendChoice(window.localStorage.getItem(TREND_STORAGE_KEY));
  } catch {
    return null;
  }
}

function writeStoredTrendChoice(choice: TrendComparisonId): void {
  try {
    window.localStorage.setItem(TREND_STORAGE_KEY, choice);
  } catch {
    // A blocked storage loses only the memory of the choice, never the choice.
  }
}

function readStoredTrendView(): TrendView {
  try {
    return typeof window === 'undefined' ? 'giorni' : parseTrendView(window.localStorage.getItem(TREND_VIEW_STORAGE_KEY));
  } catch {
    return 'giorni';
  }
}

/** What the head's three figures already print, when «Entrate, spese e risparmio» is THE tile. */
const LIFTED_TRIO = [TRACKING_TRIO_BLOCK] as const;

/** The view of «Entrate, spese e risparmio» the reader chose on this device (`cashflow.periodo.vista`). */
const FLOWS_VIEW_STORAGE_KEY = 'cashflow.periodo.vista';

function readStoredFlowsView(): FlowsView {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(FLOWS_VIEW_STORAGE_KEY) === 'risparmio' ? 'risparmio' : 'flussi';
  } catch {
    return 'flussi';
  }
}

function writeStoredFlowsView(view: FlowsView): void {
  try {
    window.localStorage.setItem(FLOWS_VIEW_STORAGE_KEY, view);
  } catch {
    // A blocked storage loses only the memory of the switch, never the switch.
  }
}

function writeStoredListView(view: 'feed' | 'table'): void {
  try {
    window.localStorage.setItem(LIST_VIEW_STORAGE_KEY, view);
  } catch {
    // A blocked storage loses only the memory of the switch, never the switch.
  }
}

/** Stable: the window lands on the field once, when it opens. */
const SAVINGS_GOAL_INTENT = { focusSavingsGoal: true } as const;

/**
 * CHECKLIST: When adding new ExpenseType values:
 * 1. Update EXPENSE_TYPE_LABELS in types/expenses.ts
 * 2. Add the dot, badge (and series, if it is a flow) colour in lib/constants/expenseTypeColors.ts
 * 3. Update the ORDER arrays in this file
 * 4. Add type validation in ExpenseDialog schema
 */
export function ExpenseTrackingTab({
  onOpenAnalisi,
  windowExpenses,
  period,
  onPeriodChange,
  bounds,
  categories,
  historyStartYear,
  loading,
  loadFailed,
  onRefresh,
  assetNameMap,
  splitEnabled,
  familyMembers,
  initialOwnerId = null,
  active,
}: ExpenseTrackingTabProps) {
  const { user } = useAuth();
  const { ownerId } = useActiveAccount();
  const now = useMemo(() => new Date(), []);
  const isDemo = useDemoMode();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  // «Rinnova con modifiche» (the tile «Da controllare»): the dialog opens in creation with the series' last row as its template.
  const [renewal, setRenewal] = useState<{ seriesId: string; template: Expense; term: number; startDate: Date } | null>(null);
  // The reminder rows answered and not yet gone from the reread: hidden at once, the refetch confirms.
  const [answeredReminders, setAnsweredReminders] = useState<ReadonlySet<string>>(new Set());

  // The rows of the phone composition and the verdict's «Il perché» (The Closed-Row Rule, since
  // 2026-10-12): at 1440 every `collapse()` is `undefined` and the tab is the tab of every width.
  // The memory is per tab (`mobile-sections:cashflow:tracking`), the rest id prefixed — five
  // verdicts share one DOM.
  const hasTrend = period.kind === 'month';
  // With a month «Andamento del mese» is THE tile (D-CF17); with any other period it does not exist.
  const andamentoLeads = hasTrend;
  const LAYOUT = andamentoLeads ? LAYOUT_WITH_TREND : LAYOUT_WITHOUT_TREND;
  // The accantonamenti still open (D-CF43), whatever the period: with one, the tile and its row exist.
  const provisions = useProvisions(ownerId ?? undefined, now);
  const openProvisions = useMemo(() => provisions.items.filter((item) => item.left > 0), [provisions]);
  const hasProvisions = openProvisions.length > 0;
  const [provisionOpenId, setProvisionOpenId] = useState<string | null>(null);
  // The salvadanai (D-CF56): in sight here, in no figure of the page.
  const { data: jarsDocument } = useSavingsJars(ownerId);
  const jars = useMemo(() => summarizeJars(jarsDocument), [jarsDocument]);
  const hasJars = jars.length > 0;
  const [jarTarget, setJarTarget] = useState<JarTarget | null>(null);
  const trackingSections = useMemo(() => trackingSectionsOf(hasTrend, hasProvisions, hasJars), [hasTrend, hasProvisions, hasJars]);
  const trackingOrder = useMemo(() => trackingSections.map((section) => section.id), [trackingSections]);
  const sections = useMobileSections({
    route: 'cashflow',
    tab: 'tracking',
    sections: trackingSections,
    restId: TRACKING_REST_ID,
  });
  // At 768 the same rows on two columns, in landscape in the index (2026-10-16, lib/utils/tabletComposition.ts).
  const stageRef = useTabletStage();
  const tablet = useTabletComposition({ sections, order: trackingOrder });

  // The row the «+» just saved, on a phone: Movimenti opens on it and the focus lands on its
  // button (`TransactionFeed.focusRowId`, the modal's `returnFocusTo`). Forgotten by the next
  // gesture — a period, a filter, «Carica altri», another save — never by an effect (2026-10-12).
  const [savedRowId, setSavedRowId] = useState<string | null>(null);
  const savedRowRef = useRef<HTMLButtonElement | null>(null);
  const forgetSavedRow = () => setSavedRowId(null);

  // Opens the add-expense dialog when the bottom-nav "+" button fires the custom event — never
  // in demo (2026-10-12): the FAB is not drawn there (`isAddExpenseFabShown`), and a stray event
  // must not open a form that writes to the shared account (`useDemoMode` gates every mutation).
  useEffect(() => {
    const handler = () => {
      if (isDemo) return;
      setEditingExpense(null);
      setDialogOpen(true);
    };
    window.addEventListener('cashflow:add-expense', handler);
    return () => window.removeEventListener('cashflow:add-expense', handler);
  }, [isDemo]);
  // The one question a series adds to a delete from the feed: «solo questa o tutte?»
  const [seriesRequest, setSeriesRequest] = useState<SeriesDeleteRequest | null>(null);
  // «Collega la serie…» from a series row's detail (LinkSeriesDialog).
  const [linkRequest, setLinkRequest] = useState<LinkSeriesRequest | null>(null);
  // The cash accounts: the detail names the account a row moves, and a series is linked to one.
  const { data: allAssets } = useAssets(ownerId ?? undefined);
  const cashAccounts = useMemo(() => (allAssets ?? []).filter((a) => a.type === 'cash' && a.assetClass === 'cash'), [allAssets]);
  const voucherAccounts = useMemo(() => cashAccounts.filter((a) => (a.mealVouchers ?? []).length > 0), [cashAccounts]);
  // Every asset's name: a transfer can land on a property (a deposit on a house, 2026-10-10), not only on an account.
  const accountNames = useMemo(() => new Map((allAssets ?? []).map((a) => [a.id, a.name.trim()])), [allAssets]);
  // Loans an instalment can repay (lib/utils/mortgageRepayment.ts); the names cover every loan
  // and property, so a row whose debt was repaid in full still names what it repaid.
  const repayableLoans = useMemo(() => (allAssets ?? []).filter(isRepayableDebt), [allAssets]);
  const propertyNames = useMemo(() => new Map((allAssets ?? []).filter((a) => a.type === 'loan' || a.type === 'realestate').map((a) => [a.id, a.name.trim()])), [allAssets]);

  // Desktop list view: the day-grouped feed (default, shared with mobile) or the dense table.
  // Remembered (localStorage), like Patrimonio's toggles: a reader who works in the table
  // should not re-pick it on every visit (it reset to «Feed» until 2026-09-14).
  const [desktopListView, setDesktopListView] = useState<'feed' | 'table'>(() => readStoredListView());
  const changeListView = (view: 'feed' | 'table') => {
    setDesktopListView(view);
    writeStoredListView(view);
  };

  // The comparison of «Andamento del mese»: written only when the reader touches the pill, so an
  // off comparison never erases what they chose (doc/andamento-spese/README.md § 5.4).
  const { excluded: excludedTrendMonths, toggle: toggleTrendMonth } = useTrendExcludedMonths();
  const [trendChoice, setTrendChoice] = useState<TrendComparisonId | null>(() => readStoredTrendChoice());
  const chooseTrend = (id: TrendComparisonId) => {
    setTrendChoice(id);
    writeStoredTrendChoice(id);
  };

  // Which of its two drawings «Andamento del mese» shows, remembered on this device (D-CF48).
  const [trendView, setTrendView] = useState<TrendView>(() => readStoredTrendView());
  const chooseTrendView = (view: TrendView) => {
    setTrendView(view);
    try {
      window.localStorage.setItem(TREND_VIEW_STORAGE_KEY, view);
    } catch {
      // Only the memory of the view is lost.
    }
  };

  // Which view of «Entrate, spese e risparmio» is open, remembered on this device (D-CF12).
  const [flowsView, setFlowsView] = useState<FlowsView>(() => readStoredFlowsView());
  const chooseFlowsView = (view: FlowsView) => {
    setFlowsView(view);
    writeStoredFlowsView(view);
  };

  // The feed's visible window, stored WITH the filters it belongs to: when the filters change
  // the key no longer matches and the window falls back to the first page, with no effect
  // and no extra render (AGENTS.md → React Query and Derived State).
  const [feedWindow, setFeedWindow] = useState<{ filterKey: string; count: number } | null>(null);

  // Free-text search — applied after type/category filters.
  const [searchQuery, setSearchQuery] = useState('');

  // Sort key for the mobile/tablet flat list.
  const [mobileSortKey, setMobileSortKey] = useState<MobileSortKey>('date-desc');

  // Multi-select category filter: selectedTypes covers all categories of a type;
  // selectedCatIds covers individually picked categories.
  const [selectedTypes, setSelectedTypes] = useState<ExpenseType[]>([]);
  const [selectedCatIds, setSelectedCatIds] = useState<string[]>([]);
  const [selectedSubCategoryId, setSelectedSubCategoryId] = useState<string>('all');

  // Conto corrente filter — 'all' means no account filter applied.
  const [selectedAccountId, setSelectedAccountId] = useState<string>('all');

  // Intestatario filter (Divisione only) — 'all' means no owner filter applied.
  const [selectedOwnerId, setSelectedOwnerId] = useState<string>(initialOwnerId ?? OWNER_FILTER_ALL);
  // A link arriving from Divisione changes `?owner=` without remounting this tab (it is
  // `forceMount`), so the initializer above would never run again. Settled DURING render on the
  // param as its subject — never `useEffect + setState`, which would paint one frame of the old
  // filter (AGENTS.md § Motion → react-hooks/set-state-in-effect, answer 3).
  const [ownerParamSeen, setOwnerParamSeen] = useState<string | null | undefined>(initialOwnerId);
  if (ownerParamSeen !== initialOwnerId) {
    setOwnerParamSeen(initialOwnerId);
    setSelectedOwnerId(initialOwnerId ?? OWNER_FILTER_ALL);
  }

  // Receives individual category IDs from MultiSelect; promotes to type-level when
  // ALL categories of a type are selected (covers deleted-category edge case).
  const handleSelectCategories = (values: string[]) => {
    forgetSavedRow();
    const { selectedTypes: newTypes, selectedCatIds: newCatIds } = splitCategorySelection(values, categories);
    setSelectedTypes(newTypes);
    setSelectedCatIds(newCatIds);
    setSelectedSubCategoryId('all');
  };

  // Resets what the toolbar owns — never the period, which is the page's axis (the picker's).
  const handleResetFilters = () => {
    forgetSavedRow();
    setSelectedTypes([]);
    setSelectedCatIds([]);
    setSelectedSubCategoryId('all');
    setSearchQuery('');
    setSelectedAccountId('all');
    setSelectedOwnerId(OWNER_FILTER_ALL);
    setMobileSortKey('date-desc');
  };

  // Every gesture that moves the list forgets the saved row: the same setters, one line each.
  const handlePeriodChange = (next: Period) => {
    forgetSavedRow();
    onPeriodChange(next);
  };
  const handleSearchChange = (query: string) => {
    forgetSavedRow();
    setSearchQuery(query);
  };
  const handleSubCategoryChange = (id: string) => {
    forgetSavedRow();
    setSelectedSubCategoryId(id);
  };
  const handleAccountChange = (id: string) => {
    forgetSavedRow();
    setSelectedAccountId(id);
  };
  const handleOwnerChange = (id: string) => {
    forgetSavedRow();
    setSelectedOwnerId(id);
  };
  const handleSortChange = (key: typeof mobileSortKey) => {
    forgetSavedRow();
    setMobileSortKey(key);
  };

  // One clock per mount, like the Panoramica: the verdict's tense, the projection's day, the
  // end of a year still running.

  // The period slice: the calendar's bounds, whole. «Il 2026» is January → December even in
  // August, so a materialised instalment due in October is in the tiles AND in the list.
  // `scheduled` is the part of it that has not happened yet: the verdict names it, the list
  // marks each such row, and no figure passes a forecast off as a fact.
  //
  // The toolbar filters below narrow `filteredExpenses` (the Movimenti list), never this.
  const expenses = useMemo(() => filterExpensesByPeriod(windowExpenses, period), [windowExpenses, period]);
  const scheduled = useMemo(() => summarizeScheduled(expenses, now), [expenses, now]);

  const handleAddExpense = () => {
    setEditingExpense(null);
    setDialogOpen(true);
  };

  /**
   * Export the current filtered view as a semicolon-delimited CSV.
   * Semicolon delimiter is standard in Italian Excel. BOM ensures UTF-8 recognition.
   */
  // Sanitize a cell value against CSV formula injection (OWASP A03).
  // Strings starting with =, +, -, @, TAB, or CR are prefixed with a single quote,
  // which Excel/LibreOffice treat as a text literal, not a formula.
  const sanitizeCSVCell = (s: string): string => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);

  const handleExportCSV = () => {
    // The two columns exist only when a listed row has an accantonamento: the price paid, what was set aside.
    const withProvisions = filteredExpenses.some((e) => e.provision);
    const decimal = (value: number) => value.toFixed(2).replace('.', ',');
    const headers = [
      'Data',
      'Tipo',
      'Categoria',
      'Sottocategoria',
      'Importo (\u20ac)',
      ...(withProvisions ? ['Accantonato (\u20ac)', 'Conta nel mese (\u20ac)'] : []),
      'Note',
      'Conto',
      'Link',
    ];
    const rows = filteredExpenses.map((e) => [
      format(getExpenseDate(e.date), 'dd/MM/yyyy'),
      e.provision === 'accrual' ? PROVISION_LABEL : EXPENSE_TYPE_LABELS[e.type] || e.type,
      sanitizeCSVCell(e.categoryName),
      sanitizeCSVCell(e.subCategoryName || ''),
      decimal(cashAmountOf(e)),
      ...(withProvisions ? [decimal(e.provision === 'accrual' ? Math.abs(e.amount) : coveredAmountOf(e)), decimal(e.amount)] : []),
      sanitizeCSVCell(e.notes || ''),
      sanitizeCSVCell(e.linkedCashAssetId ? (assetNameMap.get(e.linkedCashAssetId) ?? '') : ''),
      sanitizeCSVCell(e.link || ''),
    ]);
    const csvContent = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(';'))
      .join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cashflow-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 100);
    toast.success('Export completato');
  };

  const handleEditExpense = (expense: Expense) => {
    setEditingExpense(expense);
    setDialogOpen(true);
  };

  const handleDialogClose = () => {
    setDialogOpen(false);
    setEditingExpense(null);
    setRenewal(null);
  };

  /**
   * A save on a phone opens Movimenti on the row it wrote (since 2026-10-12): only when the row is in
   * the period and passes the list's filters — read off the ROW, since the list in this closure
   * precedes the refetch — otherwise nothing opens, period and filters stay, the toast says it
   * saved. `reveal` opens the row, scrolls to it and focuses its trigger; the feed then moves the
   * focus to the row's button when it lands (or the modal does, closing on `returnFocusTo`).
   */
  const handleSuccess = async (saved: SavedExpense | null) => {
    forgetSavedRow();
    if (saved && sections.compact) {
      const inPeriod = filterExpensesByPeriod([saved.row], period).length === 1;
      const passesFilters = applyListFilters([saved.row], listFilters).length === 1;
      if (inPeriod && passesFilters) {
        setSavedRowId(saved.id);
        sections.reveal(TRACKING_SECTION_IDS.movimenti);
      }
    }
    // Trigger parent refresh (re-fetch all data)
    await onRefresh();
  };

  const deleteSingleExpense = useCallback(
    async (expense: Expense) => {
      // Read before the try: the React Compiler refuses a logical expression inside a try/catch.
      const invalidationOwner = user && ownerId ? ownerId : null;
      try {
        // Give back what the row has applied — both accounts of a transfer — before deleting
        // it; a row still waiting for its date moved nothing (mirror of ExpenseTable's delete).
        // The row's fee goes with it (lib/utils/expenseFee.ts), its balance given back too.
        const { deleteExpenseRows, getFeeOf } = await loadExpenseService();
        const rows = rowsDeletedWith(expense, await getFeeOf(expense));
        if (await reverseAppliedBalances(rows)) {
          if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(invalidationOwner) });
        }
        await deleteExpenseRows(expense.userId, rows);
        if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.costCenters.all(invalidationOwner) });
        toast.success('Voce eliminata con successo');
        await onRefresh();
      } catch (error) {
        console.error('Error deleting expense:', error);
        toast.error("Errore nell'eliminazione della voce", { description: describeWriteError(error) });
      }
    },
    [user, ownerId, queryClient, onRefresh],
  );

  /**
   * Delete a transaction from the feed's detail. A plain row reaches here on the SECOND press
   * of the detail's armed «Elimina» (the reading printed the consequence in between), so it is
   * deleted immediately. A row of an instalment plan or a recurring series reaches here on the
   * first press, unarmed, and opens `SeriesDeleteDialog` — the one question the series adds,
   * «solo questa o tutte?» (the same modal the table uses) — which is its confirmation.
   */
  const handleDeleteExpense = useCallback(
    (expense: Expense) => {
      const mode = resolveSeriesDeleteMode(expense);
      if (mode) {
        setSeriesRequest({ expense, mode });
        return;
      }
      void deleteSingleExpense(expense);
    },
    [deleteSingleExpense],
  );

  const deleteAllRecurringExpenses = async (recurringParentId: string) => {
    // The series query is scoped by owner (firestore.rules refuses an unscoped list), so
    // without an owner there is nothing to delete — and no way to ask for it.
    if (!ownerId) return;
    const invalidationOwner = user && ownerId ? ownerId : null;
    try {
      // Give back what the occurrences already happened have applied, their fees included, in one
      // transaction (lib/utils/expenseFee.ts: each occurrence may carry a fee row of its own).
      const seriesExpenses = await getExpensesByRecurringParentId(ownerId, recurringParentId);
      const { deleteRecurringExpenses, getFeesOf } = await loadExpenseService();
      if (await reverseAppliedBalances([...seriesExpenses, ...(await getFeesOf(ownerId, seriesExpenses))])) {
        if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(invalidationOwner) });
      }
      await deleteRecurringExpenses(ownerId, recurringParentId);
      if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.costCenters.all(invalidationOwner) });
      toast.success('Tutte le voci ricorrenti sono state eliminate');
      await onRefresh();
    } catch (error) {
      console.error('Error deleting recurring expenses:', error);
      toast.error("Errore nell'eliminazione delle voci ricorrenti");
    }
  };

  const deleteAllInstallmentExpenses = async (installmentParentId: string) => {
    // The series query is scoped by owner (firestore.rules refuses an unscoped list), so
    // without an owner there is nothing to delete — and no way to ask for it.
    if (!ownerId) return;
    const invalidationOwner = user && ownerId ? ownerId : null;
    try {
      // Give back what the instalments already due have applied, their fees included, in one transaction.
      const seriesExpenses = await getExpensesByInstallmentParentId(ownerId, installmentParentId);
      const { deleteInstallmentExpenses, getFeesOf } = await loadExpenseService();
      if (await reverseAppliedBalances([...seriesExpenses, ...(await getFeesOf(ownerId, seriesExpenses))])) {
        if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(invalidationOwner) });
      }
      await deleteInstallmentExpenses(ownerId, installmentParentId);
      if (invalidationOwner) queryClient.invalidateQueries({ queryKey: queryKeys.costCenters.all(invalidationOwner) });
      toast.success('Tutte le rate sono state eliminate');
      await onRefresh();
    } catch (error) {
      console.error('Error deleting installment expenses:', error);
      toast.error("Errore nell'eliminazione delle rate");
    }
  };

  // Build grouped MultiSelect options: one group per ExpenseType with real categories.
  // The MultiSelect component handles group-level select-all natively via its toggleGroup.
  const categoryMultiSelectOptions = useMemo((): MultiSelectGroup[] => {
    return MOVEMENT_TYPE_ORDER.map((type) => {
      const cats = categories.filter((c) => c.type === type);
      if (cats.length === 0) return null;
      return {
        heading: EXPENSE_TYPE_LABELS[type],
        options: cats.map((cat) => ({ value: cat.id, label: cat.name })),
        collapseGroupBadge: true,
      };
    }).filter((g): g is NonNullable<typeof g> => g !== null);
  }, [categories]);

  // Expand type-level selections to individual IDs so MultiSelect checkboxes stay in sync.
  const multiSelectValue = useMemo(() => {
    const result: string[] = [];
    for (const type of selectedTypes) {
      categories.filter((c) => c.type === type).forEach((c) => result.push(c.id));
    }
    result.push(...selectedCatIds);
    return result;
  }, [selectedTypes, selectedCatIds, categories]);

  // Subcategory options: only when exactly ONE plain category is selected.
  const soloSelectedCategory = useMemo(() => {
    if (selectedCatIds.length !== 1) return null;
    return categories.find((c) => c.id === selectedCatIds[0]) ?? null;
  }, [categories, selectedCatIds]);

  const subCategoryOptions = useMemo(() => {
    if (!soloSelectedCategory) return [];
    return soloSelectedCategory.subCategories.map((sub) => ({
      ...sub,
      categoryName: soloSelectedCategory.name,
      categoryId: soloSelectedCategory.id,
    }));
  }, [soloSelectedCategory]);

  // Account options: accounts that appear in the LISTED rows — the filter narrows the list,
  // so an account that only a scheduled row touches must still be offered.
  // Only shown when at least 2 distinct accounts exist (otherwise the filter is useless).
  const accountOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const e of expenses) {
      if (e.linkedCashAssetId) ids.add(e.linkedCashAssetId);
    }
    return Array.from(ids).map((id) => ({
      id,
      name: assetNameMap.get(id) ?? id,
    }));
  }, [expenses, assetNameMap]);

  // A selected account that no longer appears in the period (the user moved to a month with
  // no movement on it) is no filter at all: derived, never reset through an effect.
  const effectiveAccountId = accountOptions.some((a) => a.id === selectedAccountId) ? selectedAccountId : 'all';

  // Owner options exist only with Divisione on: «Tutti · In comune · {members}», plus «Senza
  // intestatario» when the period holds rows of a deleted member. A selection the options no
  // longer offer (the feature switched off, a member removed) is no filter — derived, never reset.
  const ownerOptions = useMemo(
    () => (splitEnabled ? listOwnerFilterOptions(expenses, familyMembers) : []),
    [splitEnabled, expenses, familyMembers],
  );
  const knownMemberIds = useMemo(() => new Set(familyMembers.map((member) => member.id)), [familyMembers]);
  const memberNames = useMemo(
    () => (splitEnabled ? new Map(familyMembers.map((member) => [member.id, member.name])) : null),
    [splitEnabled, familyMembers],
  );
  const effectiveOwnerId = ownerOptions.some((option) => option.value === selectedOwnerId)
    ? selectedOwnerId
    : OWNER_FILTER_ALL;

  // A list filter is active when the toolbar narrows the inventory — the period is not a filter.
  const hasActiveFilters =
    selectedTypes.length > 0 ||
    selectedCatIds.length > 0 ||
    selectedSubCategoryId !== 'all' ||
    searchQuery !== '' ||
    effectiveAccountId !== 'all' ||
    effectiveOwnerId !== OWNER_FILTER_ALL;

  // Count of active drawer-internal filters shown on the mobile "Filtri" badge.
  // Period and search are excluded — they are always visible inline on mobile.
  const mobileActiveFilterCount = useMemo(() => {
    let count = 0;
    if (searchQuery.trim() !== '') count++;
    if (selectedTypes.length > 0 || selectedCatIds.length > 0) count++;
    if (selectedSubCategoryId !== 'all') count++;
    if (effectiveAccountId !== 'all') count++;
    if (effectiveOwnerId !== OWNER_FILTER_ALL) count++;
    return count;
  }, [searchQuery, selectedTypes, selectedCatIds, selectedSubCategoryId, effectiveAccountId, effectiveOwnerId]);

  // The list's filters, as one object: the Movimenti list reads them, and so does a save on a
  // phone, to know whether the row it wrote would be listed.
  const listFilters: ListFilters = {
    selectedTypes,
    selectedCatIds,
    subCategoryId: soloSelectedCategory ? selectedSubCategoryId : 'all',
    searchQuery,
    accountId: effectiveAccountId,
    ownerId: effectiveOwnerId,
    knownMemberIds,
  };

  // Left to the React Compiler: a manual useMemo here could not be preserved (its inputs are
  // themselves derived) and the skip would have un-memoized the whole component.
  const filteredExpenses = applyListFilters(expenses, listFilters);

  // The salvadanai's movements join the LIST alone: never `expenses` or `filteredExpenses`, which every figure, the
  // reading and the CSV read. They have no category, type or member, so a filter on one of those leaves them out.
  const jarRows = filterExpensesByPeriod(toJarRows(jarsDocument, ownerId ?? ''), period);
  const listedJarRows = filterJarRows(jarRows, listFilters);
  // Newest first, the order the table is given; without salvadanai the list is the one read.
  const listedExpenses = listedJarRows.length === 0 ? filteredExpenses : sortRows([...filteredExpenses, ...listedJarRows], 'date-desc');
  const listableCount = expenses.length + jarRows.length;

  // The feed shows the first page again whenever the filters change (the stored window
  // belongs to the filters it was opened under).
  const filterKey = JSON.stringify([period, selectedTypes, selectedCatIds, selectedSubCategoryId, searchQuery, effectiveAccountId, effectiveOwnerId]);
  const mobileShowCount = feedWindow?.filterKey === filterKey ? feedWindow.count : FEED_PAGE_SIZE;
  // `shown` is what the feed draws, which may exceed the stored window after a save from the «+»
  // (the feed widens to the saved row): the next page starts from there, or rows went away.
  const showMore = (shown: number) => {
    forgetSavedRow();
    setFeedWindow({ filterKey, count: growFeedWindow({ stored: mobileShowCount, shown }) });
  };

  // categoryId → { icon, color } lookup for mobile row icon badges.
  const categoryMetaMap = useMemo(
    () => new Map(categories.map((c) => [c.id, { icon: c.icon, color: c.color }])),
    [categories],
  );

  // Sort the filtered list for the mobile/tablet flat list.
  // date-desc also gets an explicit sort — never rely on Firestore document order.
  const mobileSortedExpenses = sortRows(listedExpenses, mobileSortKey);

  // ─── Tile figures (lib/utils/tracciamentoSummary.ts) and words (cashflowNarrative.ts) ──

  const totals = useMemo(() => summarizePeriodCashflow(expenses), [expenses]);

  // The delta compares like with like. `totals` spans the whole period — for a year still
  // running that includes months the previous year cannot match, for the month in progress the
  // days not yet lived — so the percentages are computed on the two comparable windows instead
  // (`describeComparisonPhrase` names them: «su gen–ago 2025», «sui primi 14 giorni di agosto»).
  // Only the delta is scoped; every figure the tiles print stays the period's own.
  const delta = useMemo(() => {
    const current = currentComparisonWindow(period, now);
    const previous = previousComparisonWindow(period, now);
    if (!current || !previous) return null;
    return computePeriodDelta(
      summarizePeriodCashflow(filterExpensesByPeriod(windowExpenses, current)),
      summarizePeriodCashflow(filterExpensesByPeriod(windowExpenses, previous)),
    );
  }, [windowExpenses, period, now]);

  const previousLabel = describePreviousPeriodLabel(period, now);

  // ONE window of months for both views of «Entrate, spese e risparmio» (D-CF12, CF7, D-CF38): a month among the last
  // twelve sits in the twelve that end at today's month (highlighted), an older or future one in the twelve that end at
  // it; a year's own twelve, January → the month of a year to date, a range's own months.
  const flows = useMemo(() => {
    const window = resolveFlowWindow(period, now);
    return buildTrailingMonthFlows(windowExpenses, window.endYear, window.endMonth, window.count, now);
  }, [windowExpenses, period, now]);
  const anchor = useMemo(() => resolveAnchorMonth(period, now), [period, now]);
  // Only a month is ONE highlighted column; a year or a range is the whole axis.
  const highlightKey = period.kind === 'month' ? `${anchor.year}-${String(anchor.month).padStart(2, '0')}` : null;

  // The window's closed months are ranked once (mean, best, worst, deficits); the running month is drawn, never ranked.
  const savingsHistory = useMemo(() => summarizeSavingsHistory(flows, now), [flows, now]);
  const hasCalendar = scheduled.count > 0;
  const savingsCells = useMemo(() => selectSavingsCells({ period, totals, history: savingsHistory, hasCalendar }), [period, totals, savingsHistory, hasCalendar]);
  const flowsReading = useMemo(
    () => (flowsView === 'flussi' ? describeFlowsReading({ period, now, totals, history: savingsHistory, hasCalendar }) : describeSavingsViewReading({ period, now, totals, history: savingsHistory, hasCalendar })),
    [flowsView, period, now, totals, savingsHistory, hasCalendar],
  );

  // «giorno 14 di 30» beside the running month's tiles.
  const calendar = resolvePeriodCalendar(period, now);

  // D-CF40: «2026» or «da inizio anno» of the running year show the year's budgets; a closed year and a range do not.
  const currentYear = (period.kind === 'year' || period.kind === 'ytd') && period.year === getItalyMonthYear(now).year ? period.year : null;
  const currentYearView = currentYear !== null;

  // «Andamento del mese»: a month only, from the rows the tab already reads (no new read, D-AM10).
  const trend = useMemo(() => (period.kind === 'month' ? buildSpendingTrend(windowExpenses, period, now, excludedTrendMonths) : null), [windowExpenses, period, now, excludedTrendMonths]);
  const trendChosen = useMemo(() => (trend ? resolveTrendComparison(trend, trendChoice) : null), [trend, trendChoice]);
  const monthsAtDay = useMemo(() => (trend ? buildMonthsAtDay(trend) : null), [trend]);
  const [budgetWindowOpen, setBudgetWindowOpen] = useState(false);
  // The monthly ceiling, drawn as the «oltre il tetto» zone in a running or future month (D-CF8, CF2).
  const { data: budgetConfig, isSuccess: budgetConfigRead } = useQuery({
    queryKey: ['budget-config', ownerId],
    queryFn: () => getBudgetConfig(ownerId as string),
    // A month for the ceiling and the budgets; the running year for its «Budget dell'anno» block (D-CF40).
    // Any period once «Tetto e budget» is asked for: its save rewrites the whole document.
    enabled: !!ownerId && (period.kind === 'month' || currentYearView || budgetWindowOpen),
    staleTime: 5 * 60 * 1000,
  });
  const trendCap = budgetConfig?.overallMonthlyAmount && budgetConfig.overallMonthlyAmount > 0 ? budgetConfig.overallMonthlyAmount : null;
  const trendReading = useMemo(() => (trend ? readSpendingTrend(trend, trendChosen, trendCap) : null), [trend, trendChosen, trendCap]);

  // ─── The mosaic «Spese e budget per categoria» (CF6, § 5.5) ─────────────────────
  // Budgets apply to a running or a future month once the configuration is read; any other period says only
  // where the money went (rule 6). The rows are the verdict's own: the mosaic's R is the verdict's «restano».
  const budgetsOn = useMemo(() => {
    if (period.kind !== 'month' || !budgetConfigRead) return false;
    const today = getItalyMonthYear(now);
    return period.year > today.year || (period.year === today.year && period.month >= today.month);
  }, [period, budgetConfigRead, now]);
  const budgetItems = useMemo(
    () => (budgetConfig && categories.length > 0 ? reconcileBudgetItems(categories, budgetConfig.items) : (budgetConfig?.items ?? [])),
    [budgetConfig, categories],
  );
  const mosaicSpending = useMemo(() => collectMosaicSpending(expenses, now), [expenses, now]);
  // The category entered; a level the period no longer has falls back to the root (derived).
  const [mosaicDrill, setMosaicDrill] = useState<string | null>(null);
  // Where an accantonamento kept a budget from being exceeded, or is what exceeds it (D-CF43): a grey line, never an alert.
  const provisionNotes = useMemo(
    () => (budgetsOn ? findAvoidedOverruns(expenses, budgetItems, budgetConfig?.overallMonthlyAmount).map(describeAvoidedOverrun) : []),
    [budgetsOn, expenses, budgetItems, budgetConfig],
  );
  const rootMosaic = useMemo(
    () => buildBudgetMosaic({ spending: mosaicSpending, items: budgetItems, ceiling: budgetConfig?.overallMonthlyAmount, budgetsOn }),
    [mosaicSpending, budgetItems, budgetConfig, budgetsOn],
  );
  // The category opened from the mosaic: its entries, or none once the period no longer holds it.
  const categoryEntries = useMemo(
    () => (mosaicDrill ? buildCategoryEntries(expenses, { categoryId: mosaicDrill, items: budgetItems, budgetsOn, now }) : null),
    [mosaicDrill, expenses, budgetItems, budgetsOn, now],
  );
  const budgetRows = useMemo(() => buildBudgetRows(rootMosaic), [rootMosaic]);
  // The year's budgets show while their year is open (D-CF40): a running or future month, or the running year's view.
  const annualYear = budgetsOn && period.kind === 'month' ? period.year : currentYear !== null && budgetConfigRead ? currentYear : null;
  const annualCells = useMemo(() => {
    if (annualYear === null) return null;
    const yearRows = windowExpenses.filter((row) => getItalyYear(getExpenseDate(row.date)) === annualYear);
    const cells = buildAnnualMosaic(collectMosaicSpending(yearRows, now), budgetItems);
    return cells.length ? cells : null;
  }, [annualYear, windowExpenses, now, budgetItems]);
  // CF6b (§ 5.5.1): the quota of the annual budgets, for a running or a future month (D-CF31) and, with no month lit,
  // for the running year's view (D-CF40): the pace runs to today's month.
  const annualQuota = useMemo(() => {
    if (annualYear === null) return null;
    const yearRows = windowExpenses.filter((row) => getItalyYear(getExpenseDate(row.date)) === annualYear);
    const lit = period.kind === 'month';
    const chosenMonth = lit ? period.month : getItalyMonthYear(now).month;
    return buildAnnualQuota(yearRows, budgetItems, annualYear, chosenMonth, now, { lit });
  }, [annualYear, period, windowExpenses, now, budgetItems]);
  const quotaChosenIsToday = currentYearView || (period.kind === 'month' && (() => {
    const today = getItalyMonthYear(now);
    return period.year === today.year && period.month === today.month;
  })());
  const nothingSet = budgetsOn && !(budgetConfig?.overallMonthlyAmount && budgetConfig.overallMonthlyAmount > 0) && !budgetItems.some((i) => i.kind === 'expense');
  const mosaicFilterCategory = selectedTypes.length === 0 && selectedCatIds.length === 1 ? selectedCatIds[0] : null;
  const mosaicFilterSub = mosaicFilterCategory && selectedSubCategoryId !== 'all' ? selectedSubCategoryId : null;
  const mosaicFilterLabel = mosaicFilterCategory
    ? (() => {
        const category = categories.find((c) => c.id === mosaicFilterCategory);
        const sub = mosaicFilterSub ? category?.subCategories.find((x) => x.id === mosaicFilterSub) : null;
        return sub ? `${category?.name} › ${sub.name}` : (category?.name ?? null);
      })()
    : null;
  // The categories MultiSelect keeps its own state from `defaultValue`: a filter set by the mosaic remounts it.
  const [filterEpoch, setFilterEpoch] = useState(0);
  const setCategoryFilter = (categoryId: string | null) => {
    forgetSavedRow();
    setMosaicDrill(null);
    setSelectedTypes([]);
    setSelectedCatIds(categoryId ? [categoryId] : []);
    setSelectedSubCategoryId('all');
    setFilterEpoch((n) => n + 1);
  };
  const openMosaicCategory = (categoryId: string) => {
    setCategoryFilter(categoryId);
    setMosaicDrill(categoryId);
  };
  const handleMosaicCell = (cell: MosaicCell) => openMosaicCategory(cell.categoryId);
  const clearMosaicFilter = () => setCategoryFilter(null);

  // «Tetto e budget» from the mosaic's pencil (D-CF11), the one place the budgets are edited, written on «Salva».
  const budgetWindowOpenerRef = useRef<HTMLButtonElement | null>(null);
  const savingsGoalOpenerRef = useRef<HTMLButtonElement | null>(null);
  /** Whether the window was opened from the savings goal: it lands on that field and gives the focus back there. */
  const [budgetWindowOnGoal, setBudgetWindowOnGoal] = useState(false);
  const openBudgetWindow = (onGoal: boolean) => {
    setBudgetWindowOnGoal(onGoal);
    setBudgetWindowOpen(true);
  };
  const saveBudgetWindow = async (values: BudgetWindowValues) => {
    if (!ownerId) return;
    // The config is rewritten whole, so the goals always travel; outside the try for the React Compiler.
    const nextGoals = withSavingsGoal(budgetConfig?.savingsGoals, values.savingsGoal, now);
    try {
      await saveBudgetConfig(ownerId, values.items, {
        overallMonthlyAmount: values.overallMonthlyAmount,
        alertsEnabled: values.alertsEnabled,
        alertThresholds: values.alertThresholds,
        savingsGoals: nextGoals,
      });
      await queryClient.invalidateQueries({ queryKey: ['budget-config', ownerId] });
    } catch {
      toast.error('Errore nel salvataggio del budget');
    }
  };

  // The verdict on the monthly ceiling (CF4, D-CF3, D-CF5): a running or future month under it says what
  // can still be spent; every other state keeps the generic verdict, closing with the ceiling's sentence.
  // Until the budget document is read the verdict stays generic — never a false «Imposta un tetto».
  const ceilingState = useMemo(
    () => resolveTrackingBudget({ period, rows: expenses, now, ceiling: budgetConfig?.overallMonthlyAmount, configKnown: budgetConfigRead }),
    [period, expenses, now, budgetConfig, budgetConfigRead],
  );
  const verdict = useMemo(() => {
    if (ceilingState.kind === 'budget' && period.kind === 'month') {
      // Its headline is a fact of its own («A dicembre puoi spendere ancora 600 €.»): it opens the sentence.
      const budget = buildTrackingBudgetVerdict(ceilingState.reading, period.month);
      return { ...budget, sentence: [{ text: `${budget.headline} ` }, ...budget.sentence] };
    }
    const generic = buildCashflowVerdict({ period, now, totals, delta, scheduled });
    const closing = describeCeilingClosing(ceilingState);
    return closing ? { ...generic, sentence: [...generic.sentence, ...closing] } : generic;
  }, [ceilingState, period, now, totals, delta, scheduled]);

  const expenseRanking = useMemo(() => rankCategories(expenses, 'expenses'), [expenses]);
  const incomeRanking = useMemo(
    () => rankCategories(expenses, 'income', 5, { now, withMonth: period.kind !== 'month' }),
    [expenses, now, period.kind],
  );
  // What the closed rows answer — in the landscape index and, since CF10, as the row's own aside on a phone
  // (§ 6.2: «restano 600 €», «risparmio ~1.800 €», «3.100 € in calendario»).
  const rowAnswers = useMemo(
    () => {
      const answers = describeTrackingClosedAnswers({ expenseRanking, incomeRanking, spendingTrend: trendReading, flows: { totals, scheduled } });
      // With the ceiling the mosaic's row answers what is left in it, «restano 600 €» (§ 6.2).
      return rootMosaic.frame?.kind === 'ceiling' ? { ...answers, [TRACKING_SECTION_IDS.spese]: describeMosaicAnswer(rootMosaic) } : answers;
    },
    [expenseRanking, incomeRanking, trendReading, rootMosaic, totals, scheduled],
  );
  const closedAside = (id: string, fallback: string): string => {
    const answer = rowAnswers[id];
    // The answers are short word-and-figure pairs whose segments carry no spaces of their own (the index
    // draws them with a gap), so the plain aside joins them with one.
    return answer ? answer.map((segment) => segment.text).join(' ') : fallback;
  };

  // The inventory describes what is LISTED: with a filter on, the reading counts the filtered
  // rows. `now` splits them into happened and scheduled — the clause the tiles above need.
  const movementsSummary = summarizeMovements(filteredExpenses, now);

  // ─── The phone composition (2026-10-12) ───────────────────────────────────────────
  // The head's three figures stand at every width (D-CF46); with the ceiling leading the sentence a phone adds the
  // budget's strip (Restano · Al giorno · In calendario).
  const strip = ceilingState.kind === 'budget' ? selectTrackingBudgetStrip(ceilingState.reading) : [];
  // The head prints the trio's figures, so on a phone THE tile keeps its deltas and hides them (The Lifted-Figure Rule).
  const liftedFigures = andamentoLeads ? [] : LIFTED_TRIO;
  // THE tile is no row: a strip cell that names it (Risparmio → Entrate, spese e risparmio
  // when no month leads) scrolls to it and lands on its first control, every other cell opens its row (CF10).
  const leadId = andamentoLeads ? TRACKING_SECTION_IDS.andamento : TRACKING_SECTION_IDS.periodo;
  const stripEyebrows = { ...sections.eyebrows, [leadId]: andamentoLeads ? 'Andamento del mese' : 'Entrate, spese e risparmio' };
  const handleStripOpen = (section: string) => {
    if (section !== leadId) {
      sections.reveal(section);
      return;
    }
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const lead = document.getElementById(leadId);
    lead?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    lead?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  };

  // A wait is a skeleton, a failed read a notice — and in both the pickers stay: the read that is
  // waited for, or that failed, is the read of ONE period, and the way out of it is another period.
  // The picker under the title is the verdict's `axis` slot in every state (`PageVerdict.pending`,
  // DESIGN.md → Page Verdict): the same element, so the one that asked for the new period keeps its focus.
  const surface = resolveSurfaceState({ loading: loading, failed: loadFailed });
  const pending: PendingVerdict | undefined =
    surface === 'failed'
      ? {
          kind: 'failed',
          notice: (
            <ErrorNotice
              notice={describeReadFailure({
                consequence: 'I movimenti non sono stati letti: il mese non è misurabile, e uno zero qui sarebbe falso.',
                untouched: 'I movimenti registrati non sono stati toccati.',
              })}
            />
          ),
        }
      : surface === 'loading'
        ? { kind: 'loading' }
        : undefined;

  // The axis below `desktop:`: the period (the page's axis) and the landscape add button (the
  // portrait FAB in the bottom nav is the only «add» there), 44px tall — the one add affordance of
  // a tablet in landscape, a touch target (2026-10-16).
  const axis = (
    <div className="flex flex-wrap items-center justify-center gap-2 tablet:justify-start">
      <PeriodPicker value={period} onChange={handlePeriodChange} bounds={bounds} className="shrink-0 max-w-[190px]" />
      <Button
        size="sm"
        onClick={handleAddExpense}
        disabled={isDemo}
        aria-label={isDemo ? 'Aggiungi — non disponibile in modalità demo' : 'Aggiungi voce'}
        title={isDemo ? 'Non disponibile in modalità demo' : undefined}
        className="max-desktop:portrait:hidden h-11 shrink-0"
      >
        <Plus className="mr-1.5 h-4 w-4" />
        Aggiungi
      </Button>
    </div>
  );

  // ── «Da controllare» (doc/promemoria-ricorrenze): the recurring debits to check and the series about to end.
  // Only while the period on screen contains today (D-PR12); a failed read gives no tile and one log. ──
  const remindersWanted = !!ownerId && periodContainsToday(period, now);
  const reminders = useRecurringReminders(ownerId ?? undefined, now, remindersWanted && surface === 'ready');
  const reminderCategoryIcons = useMemo(() => new Map(categories.map((c) => [c.id, c.icon])), [categories]);
  const visibleChecks = useMemo(() => (reminders?.checks ?? []).filter((row) => !answeredReminders.has(row.id)), [reminders, answeredReminders]);
  const visibleEnds = useMemo(() => (reminders?.ends ?? []).filter((end) => !answeredReminders.has(end.parentId)), [reminders, answeredReminders]);

  const hideReminders = (ids: string[]) => setAnsweredReminders((previous) => new Set([...previous, ...ids]));
  const showReminders = (ids: string[]) =>
    setAnsweredReminders((previous) => {
      const next = new Set(previous);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  const refreshExpenses = () => {
    if (ownerId) void queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all(ownerId) });
  };

  const answerArrived = async (rows: Expense[]) => {
    const ids = rows.map((row) => row.id);
    // Read before the try: the React Compiler refuses a logical expression inside a try/catch.
    const answerDay = reminders?.todayIso ?? '';
    hideReminders(ids);
    try {
      const { markDebitChecked, markDebitsChecked } = await loadReminderService();
      await writeArrivedAnswer(markDebitChecked, markDebitsChecked, ids, answerDay);
      refreshExpenses();
    } catch (error) {
      console.error('Error answering the reminder:', error);
      showReminders(ids);
      toast.error('Non sono riuscito a salvare la risposta');
    }
  };

  const answerMissing = async (expense: Expense) => {
    hideReminders([expense.id]);
    const invalidateAccounts = () => {
      if (!ownerId) return;
      void queryClient.invalidateQueries({ queryKey: queryKeys.assets.all(ownerId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.costCenters.all(ownerId) });
    };
    // Read before the try: the React Compiler refuses a conditional expression inside a try/catch.
    const today = getItalyMonthYear(now);
    const expenseMonth = getItalyMonthYear(expense.date);
    const freed = amountFreedInRunningMonth(ceilingState.kind === 'budget', expense, today, expenseMonth);
    try {
      const { removeMissingDebit, undoDebitRemoval } = await loadReminderService();
      const { rows } = await removeMissingDebit(expense);
      invalidateAccounts();
      refreshExpenses();
      toast.success(describeDebitRemoved(expense, now, freed), {
        duration: 8000,
        action: {
          label: 'Annulla',
          onClick: () => {
            void (async () => {
              try {
                await undoDebitRemoval(expense.userId, rows, new Date());
                showReminders([expense.id]);
                invalidateAccounts();
                refreshExpenses();
              } catch (error) {
                console.error('Error restoring the row:', error);
                toast.error('Non sono riuscito a rimettere la voce');
              }
            })();
          },
        },
      });
    } catch (error) {
      console.error('Error removing the missing debit:', error);
      showReminders([expense.id]);
      toast.error("Errore nell'eliminazione della voce");
    }
  };

  const answerRenew = async (end: SeriesEnd) => {
    if (end.term === null || !ownerId) return;
    hideReminders([end.parentId]);
    try {
      const { renewSeries } = await loadReminderService();
      const written = await renewSeries(ownerId, end.last, end.term, new Date());
      refreshExpenses();
      toastRenewed(reminderName(end.last), written);
    } catch (error) {
      console.error('Error renewing the series:', error);
      showReminders([end.parentId]);
      toast.error('Non sono riuscito a rinnovare la ricorrenza');
    }
  };

  const answerLetEnd = async (end: SeriesEnd) => {
    const answerDay = reminders?.todayIso ?? '';
    hideReminders([end.parentId]);
    try {
      const { confirmSeriesEnd } = await loadReminderService();
      await confirmSeriesEnd(end.last.id, answerDay);
      refreshExpenses();
    } catch (error) {
      console.error('Error confirming the end of the series:', error);
      showReminders([end.parentId]);
      toast.error('Non sono riuscito a salvare la risposta');
    }
  };

  const openRenewal = (end: SeriesEnd) => {
    if (end.term === null) return;
    const first = buildRenewal(end.last, end.term).rows[0];
    if (!first) return;
    setEditingExpense(null);
    setRenewal({ seriesId: end.parentId, template: end.last, term: end.term, startDate: first.date });
    setDialogOpen(true);
  };

  const reminderTile =
    surface === 'ready' && reminders && visibleChecks.length + visibleEnds.length > 0 ? (
      <DaControllareTile
        checks={visibleChecks}
        ends={visibleEnds}
        todayIso={reminders.todayIso}
        categoryIcons={reminderCategoryIcons}
        accountNames={accountNames}
        disabled={isDemo}
        onOpenExpense={handleEditExpense}
        onOpenRenewal={openRenewal}
        onArrived={(row) => void answerArrived([row])}
        onAllArrived={(rows) => void answerArrived(rows)}
        onMissing={(row) => void answerMissing(row)}
        onRenew={(end) => void answerRenew(end)}
        onLetEnd={(end) => void answerLetEnd(end)}
      />
    ) : null;

  // Two places, one on screen: under the period at the top right, under the figures on a phone.
  const voucherBadges = () =>
    voucherAccounts.map((account) => <MealVoucherBadge key={account.id} ownerId={ownerId ?? ''} account={account} named={voucherAccounts.length > 1} />);

  // «Quanto ho in più rispetto a quanto volevo risparmiare?» (D-CF54): the calendar of the month is in the net, as in the figure beside it.
  const savingsGoal = readSavingsGoal(budgetConfig?.savingsGoals, period, totals.net, now);

  const periodRows = (
    // ── Verdict, with the one period axis beside it on desktop (a second instance of the same
    // control, `hidden desktop:block`, DESIGN.md → Page Verdict) ─────────────────────────────────
    <div data-stage="verdict" className={VERDICT_CELL_CLASS}>
    <div className="flex items-start justify-between gap-6 pt-1">
      <div className="min-w-0 flex-1">
        <PageVerdict
          verdict={verdict}
          ariaLabel="Verdetto del periodo"
          axis={axis}
          pending={pending}
          hero={<PeriodFigures subject={describePeriodSubject(period, now).subject} totals={totals} scheduled={scheduled} goal={savingsGoal} onEditGoal={isDemo || !budgetConfigRead || period.kind !== 'month' ? undefined : () => openBudgetWindow(true)} goalRef={savingsGoalOpenerRef} />}
          strip={pending || strip.length === 0 ? undefined : <VerdictStrip figures={strip} onOpen={handleStripOpen} eyebrows={stripEyebrows} />}
          restCollapse={sections.collapse(TRACKING_REST_ID)}
        />
      </div>
      <div className="desktop:block hidden">
        <PeriodPicker value={period} onChange={handlePeriodChange} bounds={bounds} className="shrink-0" />
        <div className="mt-3 flex flex-col items-end gap-2">{voucherBadges()}</div>
      </div>
    </div>
    {voucherAccounts.length > 0 && <div className="mt-3 flex flex-wrap gap-2 desktop:hidden">{voucherBadges()}</div>}
    {/* «Da controllare»: under the verdict, before THE tile, only with something to answer (D-PR5). */}
    {reminderTile && <div className="mt-4">{reminderTile}</div>}
    </div>
  );

  // One key in both returns below, so an open dialog survives the end of the first read: by position alone it was
  // remounted there, and a form being typed went back to its first step (2026-12-28).
  const dialogs = (
    <Fragment key="dialogs">
      {/* Only over what was read: opened on an unread document, a save would drop its budgets and its goal. */}
      {budgetWindowOpen && budgetConfigRead && (
        <TettoEBudgetDialog
          open={budgetWindowOpen}
          onClose={() => setBudgetWindowOpen(false)}
          returnFocusTo={budgetWindowOnGoal ? savingsGoalOpenerRef : budgetWindowOpenerRef}
          intent={budgetWindowOnGoal ? SAVINGS_GOAL_INTENT : undefined}
          categories={categories}
          ownerId={ownerId ?? null}
          now={now}
          historyStartYear={historyStartYear}
          saved={{
            items: budgetItems,
            overallMonthlyAmount: budgetConfig?.overallMonthlyAmount,
            savingsGoal: savingsGoalAt(budgetConfig?.savingsGoals, monthKeyOf(now)) ?? undefined,
            alertsEnabled: budgetConfig?.alertsEnabled ?? true,
            alertThresholds: budgetConfig?.alertThresholds ?? DEFAULT_ALERT_THRESHOLDS,
          }}
          retired={budgetConfig?.retired}
          isDemo={isDemo}
          onSave={saveBudgetWindow}
        />
      )}
      {/* Expense Dialog: on a phone the focus goes back to the row it saved, not to the FAB. */}
      <ExpenseDialog
        open={dialogOpen}
        onClose={handleDialogClose}
        expense={editingExpense}
        renewalOf={renewal}
        onSuccess={handleSuccess}
        returnFocusTo={savedRowRef}
      />

      {ownerId && (
        <ProvisionDialog
          item={provisions.items.find((item) => item.row.id === provisionOpenId) ?? null}
          ownerId={ownerId}
          categories={categories}
          isDemo={isDemo}
          onClose={() => setProvisionOpenId(null)}
          onEdit={(row) => {
            setProvisionOpenId(null);
            handleEditExpense(row);
          }}
          onChanged={onRefresh}
        />
      )}

      {ownerId && <SavingsJarDialog target={jarTarget} ownerId={ownerId} isDemo={isDemo} onTarget={setJarTarget} />}

      {/* «Solo questa o tutte?» — for a row of an instalment plan or a recurring series deleted from the feed */}
      <SeriesDeleteDialog
        request={seriesRequest}
        onClose={() => setSeriesRequest(null)}
        onDeleteOne={(expense) => {
          setSeriesRequest(null);
          void deleteSingleExpense(expense);
        }}
        onDeleteAll={(expense) => {
          setSeriesRequest(null);
          if (expense.isInstallment && expense.installmentParentId) {
            void deleteAllInstallmentExpenses(expense.installmentParentId);
          } else if (expense.isRecurring && expense.recurringParentId) {
            void deleteAllRecurringExpenses(expense.recurringParentId);
          }
        }}
      />

      {/* «Collega la serie a un conto» — the occurrences still to come move the account on their date */}
      {ownerId && (
        <LinkSeriesDialog
          request={linkRequest}
          ownerId={ownerId}
          cashAccounts={cashAccounts}
          loans={repayableLoans}
          now={now}
          onClose={() => setLinkRequest(null)}
          onLinked={() => void onRefresh()}
        />
      )}
    </Fragment>
  );

  if (surface !== 'ready') {
    return (
      <div className="space-y-4">
        {periodRows}
        {surface === 'loading' && <TileGridSkeleton verdict={false} cells={hasTrend ? SKELETON_CELLS_WITH_TREND : SKELETON_CELLS} />}
        {dialogs}
      </div>
    );
  }

  const feed = (
    <TransactionFeed
      transactions={mobileSortedExpenses}
      now={now}
      totalCount={listedExpenses.length}
      showCount={mobileShowCount}
      onLoadMore={showMore}
      grouped={mobileSortKey === 'date-desc' || mobileSortKey === 'date-asc'}
      upcomingGroup={period.kind === 'month'}
      onEdit={handleEditExpense}
      onDelete={handleDeleteExpense}
      onOpenJar={(id) => setJarTarget({ kind: 'movement', id })}
      onLinkSeries={(expense, target) => {
        const mode = resolveSeriesDeleteMode(expense);
        if (mode) setLinkRequest({ expense, mode, target });
      }}
      accountNames={accountNames}
      propertyNames={repayableLoans.length > 0 ? propertyNames : undefined}
      isDemo={isDemo}
      hasActiveFilters={hasActiveFilters}
      categoryMetaMap={categoryMetaMap}
      memberNames={memberNames}
      emptyHint="Nessun movimento registrato nel periodo: aggiungi la prima voce per iniziare a tracciare."
      focusRowId={savedRowId}
      focusRowRef={savedRowRef}
      surface="flat"
    />
  );

  // The full breakdown lives on Analisi: the tiles carry the top five and the residual. The
  // words stay 11px, the target does not (`TILE_FOOTER_ACTION_CLASS`: 32px on a pointer, 44 on
  // touch — it measured 147×17 until 2026-09-14).
  const analisiLink = (
    <button type="button" onClick={onOpenAnalisi} className={cn(TILE_FOOTER_ACTION_CLASS, 'gap-1 text-muted-foreground hover:text-foreground')}>
      Tutte le categorie in Analisi
      <ArrowRight className="h-3 w-3" aria-hidden="true" />
    </button>
  );

  // The phone's filters sit INSIDE the tile they narrow, and so does a second handle on the
  // period: a search is read over a window ("quanto ho speso di caffè quest'anno?"), and with
  // the only picker four tiles up, changing the window meant scrolling away from the answer.
  // The two pickers drive the SAME `period` — one axis with two handles, never two axes.
  const mobileToolbar = (
    <MobileFiltersDrawer
      period={period}
      onPeriodChange={handlePeriodChange}
      bounds={bounds}
      searchQuery={searchQuery}
      onSearchChange={handleSearchChange}
      categoryMultiSelectOptions={categoryMultiSelectOptions}
      multiSelectValue={multiSelectValue}
      onCategoryChange={handleSelectCategories}
      soloSelectedCategory={soloSelectedCategory}
      subCategoryOptions={subCategoryOptions}
      selectedSubCategoryId={selectedSubCategoryId}
      onSubCategoryChange={handleSubCategoryChange}
      accountOptions={accountOptions}
      selectedAccountId={effectiveAccountId}
      onAccountChange={handleAccountChange}
      ownerOptions={ownerOptions}
      selectedOwnerId={effectiveOwnerId}
      onOwnerChange={handleOwnerChange}
      activeFilterCount={mobileActiveFilterCount}
      shownCount={listedExpenses.length}
      totalCount={listableCount}
      onReset={handleResetFilters}
      mobileSortKey={mobileSortKey}
      onSortChange={(v) => handleSortChange(v as typeof mobileSortKey)}
      sortOptions={[
        { value: 'date-desc', label: 'Più recente', shortLabel: 'Recente' },
        { value: 'date-asc', label: 'Meno recente', shortLabel: 'Meno rec.' },
        { value: 'amount-desc', label: 'Importo maggiore', shortLabel: '€ decr.' },
        { value: 'amount-asc', label: 'Importo minore', shortLabel: '€ cresc.' },
        { value: 'category-asc', label: 'Categoria A→Z', shortLabel: 'Cat. A→Z' },
      ]}
    />
  );

  // The desktop toolbar of the Movimenti tile: the filters that narrow the list, the view
  // switch and the export. Below `desktop:` the same filters live in MobileFiltersDrawer.
  const movimentiToolbar = (
    <div className="flex flex-wrap items-center gap-2">
      {/* Ricerca testo */}
      <div className="relative min-w-[160px] flex-1">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2" />
        <Input
          value={searchQuery}
          onChange={(e) => handleSearchChange(e.target.value)}
          placeholder="Cerca note, categorie, importo..."
          className="h-9 rounded-full pr-8 pl-8 text-sm"
          aria-label="Cerca nelle note, categoria, sottocategoria o importo"
        />
        {searchQuery && (
          <button
            onClick={() => handleSearchChange('')}
            className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2.5 -translate-y-1/2 transition-colors"
            aria-label="Cancella ricerca"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Categorie */}
      <div className="min-w-[180px] flex-1">
        <MultiSelect
          key={filterEpoch}
          options={categoryMultiSelectOptions}
          defaultValue={multiSelectValue}
          onValueChange={handleSelectCategories}
          placeholder="Tutte le categorie"
          searchable
          hideSelectAll
          singleLine
          maxCount={2}
          className="w-full rounded-full"
          popoverClassName="w-[280px] desktop:w-[320px]"
          resetOnDefaultValueChange={false}
        />
      </div>

      {/* Sottocategoria — only when a single category is selected */}
      {soloSelectedCategory && subCategoryOptions.length > 0 && (
        <div className="w-[160px] shrink-0">
          <Select value={selectedSubCategoryId} onValueChange={handleSubCategoryChange}>
            <SelectTrigger id="filter-subcategory" aria-label="Filtra per sottocategoria" className="w-full rounded-full">
              <SelectValue placeholder="Tutte" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tutte</SelectItem>
              {subCategoryOptions.map((sub) => (
                <SelectItem key={sub.id} value={sub.id}>
                  {sub.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Conto corrente — only shown when 2+ accounts appear in the period */}
      {accountOptions.length >= 2 && (
        <div className="w-[160px] shrink-0">
          <Select value={effectiveAccountId} onValueChange={handleAccountChange}>
            <SelectTrigger id="filter-account" aria-label="Filtra per conto corrente" className="w-full rounded-full">
              <SelectValue placeholder="Tutti i conti" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tutti i conti</SelectItem>
              {accountOptions.map((acc) => (
                <SelectItem key={acc.id} value={acc.id}>
                  {acc.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Intestatario — only with Divisione on (the options are empty otherwise) */}
      {ownerOptions.length > 0 && (
        <div className="w-[160px] shrink-0">
          <Select value={effectiveOwnerId} onValueChange={handleOwnerChange}>
            <SelectTrigger id="filter-owner" aria-label="Filtra per intestatario" className="w-full rounded-full">
              <SelectValue placeholder="Tutti" />
            </SelectTrigger>
            <SelectContent>
              {ownerOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Ordina — feed only; the table sorts via its own column headers. */}
      {desktopListView === 'feed' && (
        <div className="w-[150px] shrink-0">
          <Select value={mobileSortKey} onValueChange={(v) => handleSortChange(v as typeof mobileSortKey)}>
            <SelectTrigger aria-label="Ordina movimenti" className="w-full rounded-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="date-desc">Più recente</SelectItem>
              <SelectItem value="date-asc">Meno recente</SelectItem>
              <SelectItem value="amount-desc">Importo maggiore</SelectItem>
              <SelectItem value="amount-asc">Importo minore</SelectItem>
              <SelectItem value="category-asc">Categoria A→Z</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Ripristina — only when filters are active */}
      {hasActiveFilters && (
        <Button
          variant="ghost"
          size="sm"
          onClick={handleResetFilters}
          className="text-muted-foreground hover:text-foreground h-9 shrink-0 gap-1.5 px-2.5"
        >
          <X className="h-3.5 w-3.5" />
          Ripristina
        </Button>
      )}

      <div className="ml-auto flex shrink-0 items-center gap-2">
        {/* Feed (default, shared with mobile) vs the dense table for power users. */}
        <SegmentedPill
          size="sm"
          layoutId="movimenti-list-view"
          ariaLabel="Vista elenco movimenti"
          options={[
            { value: 'feed', label: 'Feed' },
            { value: 'table', label: 'Tabella' },
          ]}
          value={desktopListView}
          onChange={changeListView}
        />
        <Button
          variant="outline"
          size="icon"
          onClick={handleExportCSV}
          disabled={filteredExpenses.length === 0}
          aria-label="Esporta voci come CSV"
          title="Esporta CSV"
          className="text-muted-foreground hover:text-foreground h-8 w-8 rounded-full"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );

  return (
    // In portrait below 1440 the bottom nav's «+» floats above the pill (2026-10-23): `main` reserves
    // room for the pill alone, so the tab adds the «+»'s height and the end of the list clears it.
    <div className="space-y-4 max-desktop:portrait:pb-16">
      {/* The stage: the verdict over the grid; on a tablet in landscape the answer on the left
          (verdict and THE tile) and the index on the right (lib/utils/tabletComposition.ts). */}
      <div className={STAGE_WRAPPER_CLASS}>
      <div ref={stageRef} className={STAGE_CLASS}>
      {periodRows}

      {/* ── Tile grid: ONE sequence, the DOM order is the reading order at every width
          (The First-Screen Rule) — THE tile, «Il resto della pagina», then the rows (inside the index) ── */}
      <div className={COMPACT_GRID_WRAPPER_CLASS}>
      <div className={COMPACT_GRID_CLASS}>
        {/* THE tile (D-CF17): «Andamento del mese» with a month, «Entrate, spese e risparmio» otherwise. At 1440
            (D-CF16) row 1 is Andamento 6 + the mosaic 6, row 2 Entrate spese e risparmio 8 + Entrate per
            categoria 4, row 3 Movimenti 12; the DOM keeps the phone's order and the grid places each cell. */}
        {andamentoLeads && trend && trendReading ? (
          <div data-stage="lead" className={cn(TILE_CELL_CLASS, LEAD_CELL_CLASS, 'desktop:col-span-6 desktop:col-start-1 desktop:row-start-1')}>
            <AndamentoTile
              id={TRACKING_SECTION_IDS.andamento}
              trend={trend}
              chosen={trendChosen}
              onChoose={chooseTrend}
              reading={trendView === 'mesi' && monthsAtDay ? describeMonthsAtDay(monthsAtDay) : describeSpendingTrend(trendReading)}
              view={trendView}
              onViewChange={chooseTrendView}
              monthsAtDay={monthsAtDay}
              cap={trendReading.cap}
              onToggleMonth={toggleTrendMonth}
            />
          </div>
        ) : (
          <div data-stage="lead" className={cn(TILE_CELL_CLASS, LEAD_CELL_CLASS, LAYOUT.periodo)}>
          <EntrateSpeseRisparmioTile
            id={TRACKING_SECTION_IDS.periodo}
            eyebrow="Entrate, spese e risparmio"
            aside={
              calendar ? (
                <span className="font-mono tabular-nums">
                  giorno {calendar.dayOfMonth} di {calendar.daysInMonth}
                </span>
              ) : undefined
            }
            view={flowsView}
            onViewChange={chooseFlowsView}
            reading={flowsReading}
            totals={totals}
            delta={delta}
            previousLabel={previousLabel}
            flows={flows}
            highlightKey={highlightKey}
            windowLabel={describeFlowsWindow(flows, period.kind === 'month')}
            savingsCells={savingsCells}
            liftedFigures={liftedFigures}
            onSelectMonth={({ year, month }) => onPeriodChange({ kind: 'month', year, month })}
            collapse={andamentoLeads ? sections.collapse(TRACKING_SECTION_IDS.periodo) : undefined}
            asideWhenClosed={closedAside(TRACKING_SECTION_IDS.periodo, 'il periodo')}
          />
          </div>
        )}

        <RowAnswers value={rowAnswers}>
        <div className={INDEX_CLASS}>
        <PageRest key={active ? 'attiva' : 'inattiva'} sections={sections} className={REST_CELL_CLASS} />

        <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(TRACKING_SECTION_IDS.spese), LAYOUT.spese)}>
          <MosaicoTile
            id={TRACKING_SECTION_IDS.spese}
            root={rootMosaic}
            reading={categoryEntries ? describeCategoryEntries(categoryEntries, budgetsOn) : describeBudgetMosaic(rootMosaic)}
            aside={describeMosaicHead(rootMosaic)}
            rows={budgetRows}
            entries={categoryEntries}
            onOpenEntry={isDemo ? undefined : handleEditExpense}
            onCloseEntries={clearMosaicFilter}
            annual={annualCells}
            quota={annualQuota}
            quotaChosenIsToday={quotaChosenIsToday}
            annualLabel={annualYear !== null ? `${annualYear}, da gennaio` : ''}
            excludedLine={describeExcludedLine(mosaicSpending.excluded, rootMosaic.frame?.kind === 'ceiling')}
            provisionNotes={provisionNotes}
            invite={nothingSet ? 'Imposta un tetto per vedere quanto puoi ancora spendere.' : null}
            selectedKey={mosaicFilterCategory}
            selectedCategoryId={mosaicDrill}
            onSelectCell={handleMosaicCell}
            onSelectCategory={(id) => (mosaicDrill === id ? clearMosaicFilter() : openMosaicCategory(id))}
            onClearFilter={clearMosaicFilter}
            filterLabel={mosaicFilterLabel}
            onEdit={() => openBudgetWindow(false)}
            editRef={budgetWindowOpenerRef}
            editDisabledReason={isDemo ? 'Modifica — non disponibile in modalità demo' : null}
            collapse={sections.collapse(TRACKING_SECTION_IDS.spese)}
            asideWhenClosed={closedAside(TRACKING_SECTION_IDS.spese, TRACKING_CLOSED_ASIDES.spese)}
          />
        </div>

        {andamentoLeads && (
          <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(TRACKING_SECTION_IDS.periodo), LAYOUT.periodo)}>
          <EntrateSpeseRisparmioTile
            id={TRACKING_SECTION_IDS.periodo}
            eyebrow="Entrate, spese e risparmio"
            aside={
              calendar ? (
                <span className="font-mono tabular-nums">
                  giorno {calendar.dayOfMonth} di {calendar.daysInMonth}
                </span>
              ) : undefined
            }
            view={flowsView}
            onViewChange={chooseFlowsView}
            reading={flowsReading}
            totals={totals}
            delta={delta}
            previousLabel={previousLabel}
            flows={flows}
            highlightKey={highlightKey}
            windowLabel={describeFlowsWindow(flows, period.kind === 'month')}
            savingsCells={savingsCells}
            liftedFigures={liftedFigures}
            onSelectMonth={({ year, month }) => onPeriodChange({ kind: 'month', year, month })}
            collapse={andamentoLeads ? sections.collapse(TRACKING_SECTION_IDS.periodo) : undefined}
            asideWhenClosed={closedAside(TRACKING_SECTION_IDS.periodo, 'il periodo')}
          />
          </div>
        )}

        {hasProvisions && (
          <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(TRACKING_SECTION_IDS.accantonamenti), hasJars ? 'desktop:col-span-6' : 'desktop:col-span-12', 'desktop:col-start-1 desktop:row-start-3')}>
            <AccantonamentiTile
              items={openProvisions}
              onOpen={setProvisionOpenId}
              collapse={sections.collapse(TRACKING_SECTION_IDS.accantonamenti)}
            />
          </div>
        )}

        {hasJars && (
          <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(TRACKING_SECTION_IDS.salvadanai), hasProvisions ? 'desktop:col-span-6 desktop:col-start-7' : 'desktop:col-span-12 desktop:col-start-1', 'desktop:row-start-3')}>
            <SalvadanaiTile items={jars} onOpen={(id) => setJarTarget({ kind: 'jar', id })} collapse={sections.collapse(TRACKING_SECTION_IDS.salvadanai)} />
          </div>
        )}

        <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(TRACKING_SECTION_IDS.movimenti), LAYOUT.movimenti, (hasProvisions || hasJars) && 'desktop:row-start-4')}>
          <div className={cn(TILE_CELL_CLASS, 'flex-1')}>
          <MovimentiTile
            aside={describeMovementsCount(listedExpenses.length, listableCount)}
            reading={withJarRows((mosaicFilterLabel ? describeFilteredMovements(mosaicFilterLabel, filteredExpenses, period, now) : null) ?? describeMovements(movementsSummary), listedJarRows.length)}
            toolbar={movimentiToolbar}
            mobileToolbar={mobileToolbar}
            collapse={sections.collapse(TRACKING_SECTION_IDS.movimenti)}
            asideWhenClosed={narrativeToText(describeMovementsCount(listedExpenses.length, listableCount))}
          >
            {mosaicFilterLabel && (
              <div className="mb-2 flex desktop:hidden">
                <button
                  type="button"
                  onClick={clearMosaicFilter}
                  aria-label={`Togli il filtro ${mosaicFilterLabel}`}
                  className="inline-flex h-11 items-center gap-1.5 rounded-full border border-border bg-muted/60 px-3 text-xs font-medium text-foreground"
                >
                  {mosaicFilterLabel}
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
            {desktopListView === 'feed' ? (
              feed
            ) : (
              <>
                {/* The table is a desktop view: below `desktop:` the switch is not offered, so the feed renders. */}
                <div className="hidden desktop:block">
                  <ExpenseTable
                    expenses={listedExpenses}
                    now={now}
                    onEdit={(row) => (isJarRow(row) ? setJarTarget({ kind: 'movement', id: row.jarMovement.id }) : handleEditExpense(row))}
                    onRefresh={onRefresh}
                    isDemo={isDemo}
                    hasActiveFilters={hasActiveFilters}
                    categories={categories}
                    memberNames={memberNames}
                    accountNames={accountNames}
                    upcomingGroup={period.kind === 'month'}
                  />
                </div>
                <div className="desktop:hidden">{feed}</div>
              </>
            )}
          </MovimentiTile>
          </div>
        </div>

        <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(TRACKING_SECTION_IDS.entrate), LAYOUT.entrate)}>
          <CategoryTile
            eyebrow="Entrate per categoria"
            total={incomeRanking.total}
            categories={incomeRanking.rows}
            reading={describeCategoryShare(incomeRanking, 'income')}
            color="var(--flow-in)"
            emptyCopy="Nessuna entrata registrata nel periodo."
            labelClassName="min-w-[72px]"
            footer={analisiLink}
            iconOf={(key) => categoryMetaMap.get(key)?.icon}
            activeCategoryKey={mosaicFilterCategory}
            onSelectCategory={(row) => {
              const id = row.categoryKey;
              if (!id || !categories.some((c) => c.id === id)) return;
              setCategoryFilter(mosaicFilterCategory === id && !mosaicFilterSub ? null : id);
            }}
            collapse={sections.collapse(TRACKING_SECTION_IDS.entrate)}
            asideWhenClosed={closedAside(TRACKING_SECTION_IDS.entrate, TRACKING_CLOSED_ASIDES.entrate)}
          />
        </div>
        </div>
        </RowAnswers>
      </div>
      </div>
      </div>
      </div>

      {dialogs}
    </div>
  );
}
