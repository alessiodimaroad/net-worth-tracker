'use client';

/**
 * Cashflow › Centri di Costo: the LIST of the active centers, and nothing else (D-CF51, 2026-12-25).
 *
 * Each row says what the center cost and what it brought in since it exists — there is no period
 * axis: a center is lifetime — and opens its detail, where the verdict, the charts and the
 * movements are. No verdict, no total of all the centers and no «Dormienti» here (the owner's
 * call): the archived centers sit behind a disclosure under the list. The same list at every
 * width, open on a phone too, so nothing of the small-screen composition is needed.
 *
 * Every number is born in costCenterSummary.ts, every sentence in costCenterNarrative.ts.
 * Opening a center swaps the list for CostCenterDetail — and
 * it is a NAVIGATION (2026-09-18): the open center lives in the URL (`?tab=cost-centers&
 * center=<id>`, pushed), so a reload keeps it, the browser's Back returns to the list instead
 * of leaving Cashflow, and a co-owner can be sent the link. Until then it was a `useState`.
 *
 * WHY client-side aggregation: every center's rows are fetched once and every figure is
 * derived in memory; for 2-10 centers with a few hundred rows each this is cheap. The query
 * returns TWO numbers per center — its spending rows (the math) and how many rows are linked
 * at all, income included (what `deleteCostCenter` unlinks) — so the delete confirmation
 * counts what the mutation will actually touch.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useCostCenters } from '@/lib/hooks/useCostCenters';
import { useExpenses } from '@/lib/hooks/useExpenses';
import { useSavingsJars } from '@/lib/hooks/useSavingsJars';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { useChartColors } from '@/lib/hooks/useChartColors';
import { queryKeys } from '@/lib/query/queryKeys';
import type { CostCenter } from '@/types/costCenters';
import type { Expense } from '@/types/expenses';
import { deleteCostCenter, setCostCenterArchived } from '@/lib/services/costCenterService';
import { groupExpensesByCostCenter } from '@/lib/utils/costCenterUtils';
import { toCenterJarRows } from '@/lib/utils/savingsJars';
import { listCostCenters } from '@/lib/utils/costCenterSummary';
import { EMPTY_CENTRI } from '@/lib/utils/costCenterNarrative';
import { Button } from '@/components/ui/button';
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import { COST_CENTERS_SKELETON_CELLS, COST_CENTERS_SKELETON_CLASS } from '@/lib/constants/cashflowTabSkeletons';
import { CostCenterDialog } from './CostCenterDialog';
import { CostCenterDetail } from './CostCenterDetail';
import { ErrorNotice } from '@/components/ui/error-notice';
import { EmptyState } from '@/components/ui/empty-state';
import { Tile } from '@/components/ui/tile';
import { describeReadFailure } from '@/lib/utils/statesNarrative';
import { describeWriteError } from '@/lib/utils/dialogNarrative';
import { CentriTile } from './cost-centers/tiles/CentriTile';
import { ArchiviatiDisclosure } from './cost-centers/ArchiviatiDisclosure';

/** The URL parameter that holds the open center's id. */
const CENTER_PARAM = 'center';

const EMPTY_CENTERS: CostCenter[] = [];
const EMPTY_EXPENSES: Expense[] = [];

/** The list reads as a list: a 1920 row would put a name a metre from its figures. */
const LIST_WIDTH_CLASS = 'max-w-[920px]';

interface CostCentersTabProps {
  /** The tab is the one on screen: the detail's `PageRest` remounts on activation so its `role="alert"` speaks for it. */
  active: boolean;
}

export function CostCentersTab({ active }: CostCentersTabProps) {
  const { user } = useAuth();
  const { ownerId } = useActiveAccount();
  const isDemo = useDemoMode();
  const queryClient = useQueryClient();
  const chartColors = useChartColors();

  // Reads the OWNER's data, not the viewer's: on a shared account they differ. Two keys
  // (2026-09-29): the centers, and the rows grouped in memory from the account's WHOLE expense
  // list — one query per center (N+1) until then. Whole by declared need: a center is lifetime (no
  // period axis), so unlike the other Cashflow tabs this one has no window to read
  // (lib/utils/expenseWindows.ts). The tab gates on both.
  const { data: centersData, isLoading: centersLoading, isError: centersError } = useCostCenters(ownerId);
  const { data: allExpenses, isLoading: expensesLoading, isError: expensesError } = useExpenses(ownerId);
  // The salvadanai's movements that name a center count here, and only here (doc/guide/salvadanai.md).
  const { data: jarsDocument, isLoading: jarsLoading, isError: jarsError } = useSavingsJars(ownerId);
  const loading = centersLoading || expensesLoading || jarsLoading;
  const isError = centersError || expensesError || jarsError;

  const centers = useMemo(() => centersData ?? EMPTY_CENTERS, [centersData]);
  const byCenter = useMemo(() => groupExpensesByCostCenter([...(allExpenses ?? EMPTY_EXPENSES), ...toCenterJarRows(jarsDocument, ownerId ?? '')], centers), [allExpenses, jarsDocument, ownerId, centers]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.costCenters.all(ownerId ?? '') });
  // A delete unlinks the centre's rows and a rename rewrites the name they carry (`costCenterName`
  // is denormalised on the row): both are writes of EXPENSES, so every reader of them rereads too —
  // the prefix reaches this tab's list and each window another page holds. Until 2026-09-30 only
  // the centres were invalidated, and Tracciamento kept the chip of a centre that was gone.
  const invalidateWithRows = () =>
    Promise.all([invalidate(), queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all(ownerId ?? '') })]);

  // --- The open center is the URL's, never local state (see the header) ---
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const selectedCenterId = searchParams.get(CENTER_PARAM);
  // An id the account does not hold (a stale link, a deleted center) falls back to the list.
  const selectedCenter = useMemo(() => centers.find((center) => center.id === selectedCenterId) ?? null, [centers, selectedCenterId]);

  const openCenter = useCallback(
    (center: CostCenter) => router.push(`${pathname}?tab=cost-centers&${CENTER_PARAM}=${encodeURIComponent(center.id)}`, { scroll: false }),
    [router, pathname],
  );
  const backToList = useCallback(() => router.push(`${pathname}?tab=cost-centers`, { scroll: false }), [router, pathname]);

  // Coming back, the focus returns to the row that opened the detail (it was dropped on
  // `body`, measured 2026-09-18). The row is found by id.
  const lastOpenedId = useRef<string | null>(null);
  useEffect(() => {
    if (selectedCenterId) {
      lastOpenedId.current = selectedCenterId;
      return;
    }
    const opener = lastOpenedId.current;
    lastOpenedId.current = null;
    if (opener) document.querySelector<HTMLElement>(`[data-center-row="${CSS.escape(opener)}"]`)?.focus();
  }, [selectedCenterId]);

  // --- UI state ---
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCenter, setEditingCenter] = useState<CostCenter | null>(null);

  // Evaluated once per mount — the figures read the day the tab was opened.
  const now = useMemo(() => new Date(), []);

  // --- Every number, from the pure layer ---
  const list = useMemo(
    () => listCostCenters(centers.map((center) => ({ center, expenses: byCenter[center.id]?.spending ?? EMPTY_EXPENSES, income: byCenter[center.id]?.income ?? EMPTY_EXPENSES })), now),
    [centers, byCenter, now],
  );

  // --- Handlers ---
  // Whatever had the focus when the dialog was asked for — the header's button (it reaches
  // this tab through a window event), the phone's bar, the detail's «Modifica» — gets it back
  // on close. Radix has no trigger to return to on a controlled dialog: it fell to `body`.
  const dialogOpenerRef = useRef<HTMLElement | null>(null);
  const rememberOpener = () => {
    dialogOpenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  };

  const openCreate = useCallback(() => {
    rememberOpener();
    setEditingCenter(null);
    setDialogOpen(true);
  }, []);

  const openEdit = (center: CostCenter) => {
    rememberOpener();
    setEditingCenter(center);
    setDialogOpen(true);
  };

  // The page header owns the desktop «Nuovo centro»; the tab owns the dialog, so the two
  // talk through a window event — the channel Tracciamento, Dividendi and Budget use.
  useEffect(() => {
    const onAdd = () => openCreate();
    window.addEventListener('cashflow:add-cost-center', onAdd);
    return () => window.removeEventListener('cashflow:add-cost-center', onAdd);
  }, [openCreate]);

  // The detail reads its center from `centers`, so a saved edit reaches it with the refetch.
  const handleDialogSuccess = () => {
    void invalidateWithRows();
  };

  const handleDelete = async (center: CostCenter) => {
    if (!user || !ownerId) return;
    const unlinkedCount = byCenter[center.id]?.linkedCount ?? 0;
    // The cascade is the part the user cannot see: name the outcome and the reassurance —
    // the expenses survive, they only lose the tag. Composed before the try: the React Compiler
    // refuses a conditional expression inside a try/catch.
    const deletedMessage =
      unlinkedCount > 0
        ? `"${center.name}" eliminato · ${unlinkedCount} ${unlinkedCount === 1 ? 'voce scollegata resta' : 'voci scollegate restano'} in Cashflow`
        : `"${center.name}" eliminato`;
    try {
      await deleteCostCenter(ownerId, center.id);
      toast.success(deletedMessage);
      // replace, not push: Back must not land on the detail of a center that no longer exists.
      router.replace(`${pathname}?tab=cost-centers`, { scroll: false });
      void invalidateWithRows();
    } catch (error) {
      console.error('Error deleting cost center:', error);
      // What did NOT happen first (the user's doubt after a failed delete), then the cause.
      toast.error(`"${center.name}" non è stato eliminato, e nessuna voce è stata scollegata. ${describeWriteError(error)}`);
    }
  };

  const handleArchiveToggle = async (center: CostCenter) => {
    const archiving = !center.archivedAt;
    const doneMessage = archiving ? `"${center.name}" archiviato` : `"${center.name}" ripristinato`;
    try {
      await setCostCenterArchived(center.id, archiving);
      toast.success(doneMessage);
      invalidate();
    } catch (error) {
      console.error('Error archiving cost center:', error);
      toast.error(`"${center.name}" non è stato ${archiving ? 'archiviato' : 'ripristinato'}. ${describeWriteError(error)}`);
    }
  };

  const addButtonLabel = isDemo ? 'Nuovo centro — non disponibile in modalità demo' : 'Nuovo centro';

  // --- Detail view ---
  if (selectedCenter) {
    return (
      <>
        <CostCenterDetail
          costCenter={selectedCenter}
          linkedExpenseCount={byCenter[selectedCenter.id]?.linkedCount ?? 0}
          expenses={byCenter[selectedCenter.id]?.spending ?? EMPTY_EXPENSES}
          income={byCenter[selectedCenter.id]?.income ?? EMPTY_EXPENSES}
          onBack={backToList}
          onEdit={openEdit}
          onDelete={handleDelete}
          onArchiveToggle={handleArchiveToggle}
          isDemo={isDemo}
          active={active}
        />
        <CostCenterDialog open={dialogOpen} onClose={() => setDialogOpen(false)} costCenter={editingCenter} centers={centers} returnFocusTo={dialogOpenerRef} onSuccess={handleDialogSuccess} />
      </>
    );
  }

  if (loading) {
    return <TileGridSkeleton cells={COST_CENTERS_SKELETON_CELLS} className={COST_CENTERS_SKELETON_CLASS} />;
  }

  // --- List view ---
  return (
    <div className={`${LIST_WIDTH_CLASS} space-y-4 pt-1 max-desktop:portrait:pb-20`}>
      {/* Below desktop the only add affordance there is (the bottom-nav FAB belongs to Tracciamento);
          at 1440 the page header has it. */}
      <Button variant="outline" className="h-11 w-full desktop:hidden" onClick={openCreate} disabled={isDemo} aria-label={addButtonLabel}>
        <Plus className="h-4 w-4" />
        Nuovo centro
      </Button>

      {isError ? (
        /* before the empty check, never after: `centers` defaults to [] on failure too */
        <ErrorNotice
          notice={describeReadFailure({
            consequence: 'I centri di costo non sono stati letti: senza di essi la pagina direbbe che non ne hai nessuno.',
            untouched: 'I centri e le spese registrate non sono stati toccati.',
          })}
        />
      ) : centers.length === 0 ? (
        /* «Nothing recorded» keeps the tile and its eyebrow (The Absence-Has-Three-Names Rule),
           and says the ONE thing a first visit cannot guess: a center fills from the expense
           form, not from here. No second button — the header (desktop) and the bar above
           (phone) already create one, and a page does not ask twice for one thing. */
        <Tile eyebrow="Centri">
          <EmptyState message={EMPTY_CENTRI} />
        </Tile>
      ) : (
        <>
          <CentriTile list={list} palette={chartColors} now={now} onOpen={openCenter} />
          <ArchiviatiDisclosure rows={list.archived} palette={chartColors} onOpen={openCenter} />
        </>
      )}

      <CostCenterDialog open={dialogOpen} onClose={() => setDialogOpen(false)} costCenter={editingCenter} centers={centers} returnFocusTo={dialogOpenerRef} onSuccess={handleDialogSuccess} />
    </div>
  );
}
