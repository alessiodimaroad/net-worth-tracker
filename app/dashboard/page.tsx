'use client';

import { type MouseEvent, useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useViewArea } from '@/contexts/ViewAreasContext';
import { useRouter } from 'next/navigation';
import { useReducedMotion } from 'framer-motion';
import { useAuth } from '@/contexts/AuthContext';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { updateHallOfFame } from '@/lib/services/hallOfFameService';
import { Button } from '@/components/ui/button';
import { ResponsiveModal } from '@/components/ui/responsive-modal';
import { Camera } from 'lucide-react';
import { toast } from 'sonner';
import { useCreateSnapshot, type CreateSnapshotResponse } from '@/lib/hooks/useSnapshots';
import { describeSnapshotPrices } from '@/lib/utils/snapshotDocument';
import { DASHBOARD_OVERVIEW_STALE_TIME_MS, useDashboardOverview } from '@/lib/hooks/useDashboardOverview';
import { useFreshness } from '@/lib/hooks/useFreshness';
import { SavingsRateBadge } from '@/components/ui/SavingsRateBadge';
import { getItalyDate, getItalyMonthYear } from '@/lib/utils/dateHelpers';
import { SparklinePeriod } from '@/components/dashboard/PeriodSelector';
import { useChartColors } from '@/lib/hooks/useChartColors';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { ASSET_CLASS_CHART_INDEX } from '@/lib/utils/allocationUtils';
import { filterSparklineByPeriod } from '@/lib/utils/sparklinePeriod';
import {
  buildOverviewVerdict,
  describeScheduledCaption,
  rankingFromOverview,
  resolveLivedCashflow,
  type OverviewVerdictInput,
} from '@/lib/utils/overviewNarrative';
import {
  describeOverviewAsides,
  describeOverviewClosedAnswers,
  monthCoverageRatio,
  monthSavingsRate,
  OVERVIEW_PATRIMONIO_ID,
  OVERVIEW_SECTION_IDS,
  selectOverviewStrip,
  verdictNamesMarket,
} from '@/lib/utils/overviewSummary';
import { useMobileSections, type SectionSpec } from '@/lib/hooks/useMobileSections';
import { VERDICT_REST_SECTION } from '@/lib/utils/mobileSections';
import { splitVerdict } from '@/lib/utils/narrative';
import { liftedBlocks } from '@/lib/utils/verdictStrip';
import { describeCategoryShare } from '@/lib/utils/cashflowNarrative';
import { describeSnapshotOverwrite } from '@/lib/utils/dialogNarrative';
import { resolveCenteredModalOrigin } from '@/lib/utils/modalOrigin';
import type { DashboardOverviewCategoryAmount } from '@/types/dashboardOverview';
import { cn } from '@/lib/utils';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { OVERVIEW_VERDICT_ID, OverviewVerdict } from '@/components/dashboard/overview/OverviewVerdict';
import {
  isPatrimonioLiftedBlock,
  PATRIMONIO_CURVE_ID_SUFFIX,
  PatrimonioTile,
  resolveHeroValueClass,
  type PatrimonioLiftedBlock,
} from '@/components/dashboard/overview/PatrimonioTile';
import { SintesiTile } from '@/components/dashboard/overview/SintesiTile';
import { CashflowTile } from '@/components/dashboard/overview/CashflowTile';
import { ComposizioneTile } from '@/components/dashboard/overview/ComposizioneTile';
import { ContiTile } from '@/components/dashboard/overview/ContiTile';
import { ObiettivoTile } from '@/components/dashboard/overview/ObiettivoTile';
import { VersoIlFireTileSkeleton } from '@/components/dashboard/overview/VersoIlFireTileSkeleton';
import { lazyComponent } from '@/components/ui/lazy-component';
import { useSettings } from '@/lib/hooks/useSettings';
import { isFirePlanFilled } from '@/lib/utils/fireProgress';
import { CategoryTile } from '@/components/dashboard/overview/CategoryTile';
import { AssetPrincipaliTile } from '@/components/dashboard/overview/AssetPrincipaliTile';
import { IntestatariTile } from '@/components/dashboard/overview/IntestatariTile';
import { PortafogliOggiTile } from '@/components/dashboard/overview/PortafogliOggiTile';
import { InvestitoTile } from '@/components/dashboard/overview/InvestitoTile';
import { OverviewTile, TILE_CELL_CLASS } from '@/components/dashboard/overview/OverviewTile';
import { TILE_EYEBROW_CLASS, TILE_ROW_CELL_CLASS, type TileCollapse } from '@/components/ui/tile';
import { VerdictStrip } from '@/components/ui/verdict-strip';
import { PageRest } from '@/components/ui/page-rest';
import { RowAnswers } from '@/components/ui/row-answers';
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
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import { ErrorNotice } from '@/components/ui/error-notice';
import { describeReadFailure, resolveSurfaceState } from '@/lib/utils/statesNarrative';

/**
 * PANORAMICA — verdict + tile grid (v3, 2026-08-22)
 *
 * The page answers "come va?" before it shows a number: a rule-generated verdict sentence
 * (lib/utils/overviewNarrative.ts) sits at the top, and under it a 12-column bento of tiles,
 * each answering ONE question with a one-line reading above its figures. Dense, but it scrolls:
 * the third row (categories, top assets) sits below the fold at 1440×900 by design.
 *
 *   Desktop (12 col, R3 2026-11-21): «Quanto ho» (7) | «Come va il mese» (5), each with its label
 *                     Patrimonio(7, 2 rows)              | Cashflow(5)
 *                                                        | Entrate(5)
 *                     Portafogli(7, only with some)      | Spese(5, 2 rows)
 *                     Investito nel {anno}(7)            |
 *                     Composizione(4) | Asset principali(4)      | Conti(4, 2 rows)
 *                     Sintesi(8)                                 |
 *                     (neither Portafogli nor Investito: Composizione stands beside Spese)
 *                     Obiettivo · Verso il FIRE (12, or 6 and 6)
 *                     Intestatari(12, a closed row)
 *                     Placed with `col-start`/`row-start`, never `order-*`: the DOM is unchanged.
 *   Below desktop:    ONE sequence, the DOM above (DESIGN.md → The First-Screen Rule;
 *                     since 2026-10-11): title → the strip of three figures → «Il perché» →
 *                     Patrimonio, open, its chips lifted and its curve at 120px → «Il resto della
 *                     pagina» → Cashflow, Entrate, Portafogli, Investito, Spese, Composizione,
 *                     Asset principali, Conti, Sintesi, Obiettivo as closed rows (`useMobileSections`; doc/guide/panoramica.md
 *                     § Composizione mobile). No `order-*`. The order is the owner's (2026-12-24);
 *                     Costi lives in Patrimonio.
 *
 * Data still flows through the single overview payload (`useDashboardOverview`); the verdict
 * and every reading are derived from it, nothing is fetched separately.
 */

const ITALIAN_LONG_DATE = new Intl.DateTimeFormat('it-IT', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

/** Grid cell wrapper: the tile stretches to the row height so `mt-auto` footers align. */
const CELL_CLASS = TILE_CELL_CLASS;

/**
 * «Verso il FIRE» (doc/essenziale/README.md § 5.7): a chunk of its own, loaded only when the page mounts it — a viewer with
 * FIRE on, or with no plan written, never downloads it nor reads what it reads. Module level, as `lazyComponent` asks.
 */
const VersoIlFireTile = lazyComponent<{ collapse?: TileCollapse; asideWhenClosed?: string }>(() =>
  import('@/components/dashboard/overview/VersoIlFireTile').then((module) => module.VersoIlFireTile),
);

/**
 * Every row of the phone composition, in the DOM's order (The Closed-Row Rule): every tile but
 * Patrimonio, which is THE tile and never closes (The First-Screen Rule). Module-level, as the controller
 * asks; the page hands it the rows PRESENT (`resolveOverviewSections`), because Costi, Obiettivo
 * and the two category tiles come and go with the payload. The page has one payload, so no row
 * ever carries `failed`.
 */
const OVERVIEW_SECTIONS: readonly SectionSpec[] = [
  { id: OVERVIEW_SECTION_IDS.cashflow, eyebrow: 'Cashflow' },
  { id: OVERVIEW_SECTION_IDS.entrate, eyebrow: 'Entrate per categoria' },
  { id: OVERVIEW_SECTION_IDS.portafogli, eyebrow: 'Portafogli' },
  { id: OVERVIEW_SECTION_IDS.investito, eyebrow: "Investito nell'anno" },
  { id: OVERVIEW_SECTION_IDS.spese, eyebrow: 'Spese per categoria' },
  { id: OVERVIEW_SECTION_IDS.composizione, eyebrow: 'Composizione' },
  { id: OVERVIEW_SECTION_IDS.asset, eyebrow: 'Asset principali' },
  { id: OVERVIEW_SECTION_IDS.conti, eyebrow: 'Conti' },
  { id: OVERVIEW_SECTION_IDS.sintesi, eyebrow: 'Sintesi patrimoniale' },
  { id: OVERVIEW_SECTION_IDS.obiettivo, eyebrow: 'Obiettivi' },
  { id: OVERVIEW_SECTION_IDS.fire, eyebrow: 'Verso il FIRE' },
  { id: OVERVIEW_SECTION_IDS.intestatari, eyebrow: 'Intestatari' },
];

/** The rows the payload renders — one `SectionSpec` per tile present, the DOM's order kept. */
function resolveOverviewSections(present: { accounts: boolean; goals: boolean; fire: boolean; expenseStats: boolean; ownership: boolean; portfolios: boolean; investments: boolean }): readonly SectionSpec[] {
  return OVERVIEW_SECTIONS.filter((section) => {
    if (section.id === OVERVIEW_SECTION_IDS.conti) return present.accounts;
    if (section.id === OVERVIEW_SECTION_IDS.obiettivo) return present.goals;
    if (section.id === OVERVIEW_SECTION_IDS.fire) return present.fire;
    if (section.id === OVERVIEW_SECTION_IDS.spese || section.id === OVERVIEW_SECTION_IDS.entrate) return present.expenseStats;
    if (section.id === OVERVIEW_SECTION_IDS.intestatari) return present.ownership;
    if (section.id === OVERVIEW_SECTION_IDS.portafogli) return present.portfolios;
    if (section.id === OVERVIEW_SECTION_IDS.investito) return present.investments;
    return true;
  });
}

/** What the «Da inizio anno» cell announces it opens: THE tile is no row, so the controller has no eyebrow for it. */
const PATRIMONIO_CELL_EYEBROW = "l'andamento da inizio anno";

/** The checked option of the curve's period picker — where the «Da inizio anno» cell lands the focus. */
const CHECKED_PERIOD_SELECTOR = '[role="radiogroup"][aria-label="Periodo del grafico"] [role="radio"][aria-checked="true"]';

// Module-level so the page's try block holds no conditional: keeps it compilable by the React Compiler.
/**
 * The toast after «Crea snapshot» (doc/snapshot-integri/README.md § 5.8, D-SN7): as before when
 * the prices refreshed, a warning that names the failed or jumped prices otherwise. Module-level so
 * the handler's try holds no conditional (React Compiler).
 */
function showSnapshotResultToast(result: CreateSnapshotResponse): void {
  const head = result.message.startsWith('Snapshot creato') ? 'Snapshot creato' : 'Snapshot aggiornato';
  const prices = describeSnapshotPrices(result.data?.prices, new Date(), head);
  if (prices.toast) toast.warning(prices.toast, { duration: 10000 });
  else toast.success(result.message);
}

function resolveSnapshotDialogOrigin(reducedMotion: boolean | null, trigger: HTMLElement): string | undefined {
  return reducedMotion ? undefined : resolveCenteredModalOrigin(trigger.getBoundingClientRect());
}

export default function DashboardPage() {
  // The viewer's view: a door to an area that is off goes with its sentence (DESIGN.md → The Door-Not-Room Rule).
  const showAllocazione = useViewArea('allocazione');
  const showFireArea = useViewArea('fire');
  const { user } = useAuth();
  const { ownerId } = useActiveAccount();
  const isDemo = useDemoMode();
  const prefersReducedMotion = useReducedMotion();
  const router = useRouter();

  // A category row opens its Scheda on Analisi — the same three flat params the Scheda writes
  // to the URL itself (doc/guide/cashflow-analisi.md). A payload from before source version 17
  // carries no type: the row stays a row, never a link to nowhere.
  const openCategoryInAnalisi = useCallback(
    (category: DashboardOverviewCategoryAmount) => {
      if (!category.categoryKey || !category.expenseType) return;
      const params = new URLSearchParams({ tab: 'analisi', focusType: category.expenseType, focusCat: category.categoryKey });
      router.push(`/dashboard/cashflow?${params.toString()}`);
    },
    [router],
  );

  // ─── Header: the page's name + today's date, in Italian wall-clock time ─────────
  const header = useMemo(() => ({ title: 'Panoramica', date: ITALIAN_LONG_DATE.format(getItalyDate(new Date())) }), []);

  const overviewQuery = useDashboardOverview(ownerId);
  const { data: overview, isLoading: loadingOverview, isError: overviewError, refetch: refetchOverview } = overviewQuery;
  // The header's «Aggiornato alle…» while a payload restored from the persisted cache is being
  // reread: on the overview's own one-minute threshold, and dated by the payload's
  // `freshness.updatedAt` when the materialised summary is older than the read that fetched it.
  const freshness = useFreshness([
    {
      query: overviewQuery,
      staleAfterMs: DASHBOARD_OVERVIEW_STALE_TIME_MS,
      contentUpdatedAt: overview ? Date.parse(overview.freshness.updatedAt) : null,
    },
  ]);
  const createSnapshotMutation = useCreateSnapshot(ownerId || '');

  // ─── UI State ─────────────────────────────────────────────────────────────────
  const [creatingSnapshot, setCreatingSnapshot] = useState(false);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  // Where the confirm grows from, resolved at the click (lib/utils/modalOrigin.ts) and kept
  // through the close, so the panel also leaves toward the button.
  const [snapshotOrigin, setSnapshotOrigin] = useState<string | undefined>(undefined);
  // The button that was PRESSED: the header mounts its actions twice (the desktop row and the
  // phone navbar), so a ref on the element itself would be whichever copy mounted last.
  const snapshotOpenerRef = useRef<HTMLButtonElement | null>(null);

  const chartColors = useChartColors();
  const [sparklinePeriod, setSparklinePeriod] = useState<SparklinePeriod>('1A');
  // Decided once per mount: a later opening in the session finds the cascade already played.
  // «Di chi è?» is a closed row at desktop too (R3, D-RU5): a rare reading. Below `desktop:` the
  // page's own controller owns the row; this state answers only where that returns `undefined`.
  const [intestatariOpen, setIntestatariOpen] = useState(false);
  const [intestatariMounted, setIntestatariMounted] = useState(false);
  const desktopIntestatari: TileCollapse = {
    id: OVERVIEW_SECTION_IDS.intestatari,
    open: intestatariOpen,
    mounted: intestatariMounted,
    failed: false,
    onOpenChange: (open) => {
      setIntestatariOpen(open);
      if (open) setIntestatariMounted(true);
    },
  };

  // ─── Derived metrics ──────────────────────────────────────────────────────────
  const totalValue = overview?.metrics.totalValue ?? 0;
  const today = useMemo(() => {
    const { month, year } = getItalyMonthYear();
    return {
      month,
      year,
      dayOfMonth: getItalyDate(new Date()).getDate(),
      daysInMonth: new Date(year, month, 0).getDate(),
    };
  }, []);

  // The Cashflow tile's two ratios, on the WHOLE month (lib/utils/overviewSummary.ts); the
  // verdict and the strip judge the days lived instead (`resolveLivedCashflow`).
  const savingsRate = monthSavingsRate(overview?.expenseStats);
  const coverageRatio = monthCoverageRatio(overview?.expenseStats);

  // The rows of the phone composition (The Closed-Row Rule, since 2026-10-11): one per tile present, in the
  // DOM's order; at 1440 every `collapse()` is `undefined` and the page is the page of every width.
  const hasAccounts = Boolean(overview?.cashAccounts);
  const goals = useMemo(
    () => overview?.goalProgressList ?? (overview?.goalProgress ? [overview.goalProgress] : []),
    [overview],
  );
  const hasExpenseStats = Boolean(overview?.expenseStats);
  const hasGoals = goals.length > 0;
  // «Verso il FIRE»: FIRE off AND a plan written (§ 5.7). The settings are read only for a viewer with FIRE off — with it on,
  // Panoramica reads what it always did.
  const { data: planSettings } = useSettings(ownerId, { enabled: !showFireArea });
  const hasVersoIlFire = !showFireArea && isFirePlanFilled(planSettings);
  // At 1440 Portafogli and Investito stand beside «Spese per categoria», or take the row without it.
  const besideSpese = hasExpenseStats ? 'desktop:col-span-7' : 'desktop:col-span-12';
  // The Intestatari tile exists only when a held asset names a person (2026-10-17).
  const hasOwnership = Boolean(overview?.ownership);
  const hasPortfolios = Boolean(overview?.portfolioPulse);
  const hasInvestments = Boolean(overview?.yearInvestments);
  // With neither Portafogli nor Investito, Composizione takes their place beside «Spese per categoria»: no hole there.
  const composizioneBesideSpese = hasExpenseStats && !hasPortfolios && !hasInvestments;
  // Sintesi under Composizione and Asset principali while Conti runs beside them; in their row otherwise.
  const sintesiCell = overview?.cashAccounts
    ? composizioneBesideSpese
      ? 'desktop:col-span-4 desktop:col-start-9 desktop:row-start-6'
      : 'desktop:col-span-8 desktop:col-start-1 desktop:row-start-7'
    : composizioneBesideSpese
      ? 'desktop:col-span-8 desktop:col-start-5 desktop:row-start-6'
      : 'desktop:col-span-4 desktop:col-start-9 desktop:row-start-6';
  const overviewSections = useMemo(
    () => resolveOverviewSections({ accounts: hasAccounts, goals: hasGoals, fire: hasVersoIlFire, expenseStats: hasExpenseStats, ownership: hasOwnership, portfolios: hasPortfolios, investments: hasInvestments }),
    [hasAccounts, hasGoals, hasVersoIlFire, hasExpenseStats, hasOwnership, hasPortfolios, hasInvestments],
  );
  const sections = useMobileSections({ route: 'panoramica', sections: overviewSections });
  // At 768 the same rows on two columns, in landscape in the index (since 2026-10-16): the rows present ARE the order.
  const stageRef = useTabletStage();
  const tablet = useTabletComposition({ sections, order: overviewSections.map((section) => section.id) });

  const sparklineDisplay = useMemo(() => {
    if (!overview?.sparklineData) return [];
    return filterSparklineByPeriod(overview.sparklineData, sparklinePeriod);
  }, [overview, sparklinePeriod]);

  // Overflow guard for the hero number: a 7-8 figure total at 40px would wrap in the tile.
  const heroValueClass = useMemo(() => resolveHeroValueClass(totalValue), [totalValue]);

  // Composition remapped by ASSET_CLASS_CHART_INDEX so a class is the same hue as on
  // Allocazione/Storico — a positional remap drifts with object key order.
  const assetClassData = useMemo(
    () =>
      (overview?.charts.assetClassData ?? []).map((d) => ({
        ...d,
        color: chartColors[ASSET_CLASS_CHART_INDEX[d.assetClass ?? ''] ?? 0] ?? d.color,
      })),
    [overview, chartColors],
  );

  // The hero's "Mercato:" digest on this page is per CLASS; Patrimonio passes instruments
  // instead, which is why the mapping lives at the call site and not inside the tile.
  const classMovers = useMemo(
    () => (overview?.topMovers ?? []).map((m) => ({ key: m.assetClass, label: m.label, delta: m.delta })),
    [overview],
  );

  const verdictInput = useMemo<OverviewVerdictInput | null>(() => {
    if (!overview) return null;
    // The verdict judges the cashflow already happened; the Cashflow tile keeps the whole month.
    const cashflow = resolveLivedCashflow(overview.expenseStats);
    return {
      month: today.month,
      totalValue,
      monthlyVariation: overview.variations.monthly,
      yearlyVariation: overview.variations.yearly,
      isNewATH: overview.ath?.isNewATH ?? false,
      savingsRate: cashflow ? cashflow.savingsRate : savingsRate,
      cashflow,
      marketEffect: overview.marketEffect ?? null,
      monthFlows: overview.monthFlows ?? null,
      topMover: overview.topMovers?.[0] ?? null,
      sales: overview.monthSales ?? null,
    };
  }, [overview, today.month, totalValue, savingsRate]);
  const verdict = useMemo(() => (verdictInput ? buildOverviewVerdict(verdictInput) : null), [verdictInput]);

  // ─── Snapshot handlers ────────────────────────────────────────────────────────
  const snapshotOverwrite = useMemo(
    () => describeSnapshotOverwrite({ month: today.month, year: today.year }),
    [today.month, today.year],
  );

  const closeSnapshotConfirm = () => setShowConfirmDialog(false);

  const handleCreateSnapshot = async (event: MouseEvent<HTMLButtonElement>) => {
    if (!user || !ownerId) return;
    // Read before the try, which may hold no optional chain under the React Compiler.
    const snapshotExists = overview?.flags.currentMonthSnapshotExists;
    try {
      if (snapshotExists) {
        snapshotOpenerRef.current = event.currentTarget;
        setSnapshotOrigin(resolveSnapshotDialogOrigin(prefersReducedMotion, event.currentTarget));
        setShowConfirmDialog(true);
      } else {
        await createSnapshot();
      }
    } catch (error) {
      console.error('Error checking existing snapshots:', error);
      toast.error('Errore nel controllo degli snapshot esistenti');
    }
  };

  const createSnapshot = async () => {
    if (!user || !ownerId) return;
    try {
      setCreatingSnapshot(true);
      setShowConfirmDialog(false);
      toast.loading('Aggiornamento prezzi e creazione snapshot...', { id: 'snapshot-creation' });
      const result = await createSnapshotMutation.mutateAsync({});
      toast.dismiss('snapshot-creation');
      showSnapshotResultToast(result);
      try {
        await updateHallOfFame(ownerId);
      } catch {
        /* non-critical */
      }
    } catch (error) {
      console.error('Error creating snapshot:', error);
      toast.dismiss('snapshot-creation');
      toast.error('Errore nella creazione dello snapshot');
    }
    // After the try/catch rather than in a `finally`: keeps the page compilable by the React Compiler.
    setCreatingSnapshot(false);
  };

  // A plain button: it used to sit in a `motion.div` with the app's ONLY `whileTap` (scale 0.97)
  // on `springLayoutTransition`, the soft spring for whole regions (gone with the page wrapper on
  // 2026-10-08) — ~300 ms to shrink and ~500 ms to come back, so a normal click was still
  // «breathing» while the confirm opened over it.
  const snapshotAction = (
    <Button
      onClick={handleCreateSnapshot}
      disabled={isDemo || creatingSnapshot || (overview?.flags.assetCount ?? 0) === 0}
      title={isDemo ? 'Non disponibile in modalità demo' : undefined}
      variant="outline"
      // 44px to the thumb below `desktop:`, the 36px of the header row from it (AGENTS.md § Accessibility);
      // header actions sit on the ground, not in a tile: they take the ground's own colour.
      className="h-11 desktop:h-9 bg-background"
      aria-label={creatingSnapshot ? 'Creazione snapshot in corso' : 'Crea snapshot'}
    >
      <Camera className="h-4 w-4" aria-hidden="true" />
      <span className="hidden desktop:inline tablet-landscape:inline">{creatingSnapshot ? 'Creazione...' : 'Crea snapshot'}</span>
    </Button>
  );

  // ─── Loading, then failure — never the two collapsed into one ─────────────────
  // `loadingOverview || !overview` used to be ONE branch, so a failed read pulsed forever: the
  // skeleton is a WAIT, and a wait that cannot end is a lie (lib/utils/statesNarrative.ts).
  const overviewState = resolveSurfaceState({
    loading: loadingOverview,
    failed: overviewError || !overview || !verdict,
  });

  const pageChrome = (
    <PageHeader title={header.title} description={header.date} freshness={freshness} />
  );

  if (overviewState === 'loading') {
    return (
      <PageContainer>
        {pageChrome}
        <TileGridSkeleton reveal={false} />
      </PageContainer>
    );
  }

  // The `!overview || !verdict` repeat is what narrows the types below; `overviewState` is what
  // says WHY the page is here.
  if (overviewState === 'failed' || !overview || !verdict || !verdictInput) {
    return (
      <PageContainer>
        {pageChrome}
        {/* The whole page reads ONE payload, so no tile is left that could answer: the grid is
            absent rather than filled with six cells repeating the same failure. */}
        <ErrorNotice
          className="max-w-[920px]"
          onRetry={() => void refetchOverview()}
          notice={describeReadFailure({
            consequence:
              'La Panoramica legge un riepilogo solo, e non è stato letto: non c’è nessuna tessera che possa rispondere senza di esso.',
            canRetry: true,
          })}
        />
      </PageContainer>
    );
  }

  const expenseStats = overview.expenseStats;
  // The two category tiles read the concentration the way Tracciamento does («Il 29% va in
  // Mutuo; le prime tre fanno il 68%»), and each closes on the page that owns the depth.
  const expenseReading = expenseStats
    ? describeCategoryShare(rankingFromOverview(expenseStats.topExpenseCategories, expenseStats.currentMonth.expenses), 'expenses')
    : null;
  const incomeReading = expenseStats
    ? describeCategoryShare(rankingFromOverview(expenseStats.topIncomeCategories, expenseStats.currentMonth.income), 'income')
    : null;
  // The two totals hold the rows still in the calendar: declared under the readings
  // (The Scheduled-Is-Not-Spent Rule, at every width — DESIGN.md → The Binding-Clause Rule).
  const expensesScheduledCaption = expenseStats ? describeScheduledCaption(expenseStats.currentMonth.expensesScheduled ?? 0, today.daysInMonth) : null;
  const incomeScheduledCaption = expenseStats ? describeScheduledCaption(expenseStats.currentMonth.incomeScheduled ?? 0, today.daysInMonth) : null;

  // ─── The phone composition (2026-10-11) ───────────────────────────────────────────
  const strip = selectOverviewStrip(overview);
  const asides = describeOverviewAsides(overview);
  // What each closed row answers in the landscape index (2026-10-16): figures the strip and THE tile do not print.
  const rowAnswers = describeOverviewClosedAnswers(overview);
  const restCollapse = sections.collapse(VERDICT_REST_SECTION);
  // No «Il perché» when a binding clause (the tax on a sale) cancels the cut: the paragraph is whole.
  const hasRest = splitVerdict(verdict).rest.length > 0;
  // THE tile hides what the strip prints (The Lifted-Figure Rule): the two chips, the curve's
  // last label (the hero in compact form) and, only when the sentence names the market in words,
  // the «Mercato:» digest.
  const liftedFigures: PatrimonioLiftedBlock[] = [
    ...liftedBlocks(strip, OVERVIEW_PATRIMONIO_ID).filter(isPatrimonioLiftedBlock),
    'curve-end',
    ...(verdictNamesMarket(verdictInput) ? (['movers'] as const) : []),
  ];
  // The controller names the rows; the two cells that open no row get their words here.
  const stripEyebrows = { ...sections.eyebrows, [OVERVIEW_PATRIMONIO_ID]: PATRIMONIO_CELL_EYEBROW, [VERDICT_REST_SECTION]: 'il perché' };

  /**
   * What a strip cell opens: «Questo mese» the verdict's rest (or, with the paragraph already
   * whole, the focus on it); «Da inizio anno» THE tile on its YTD curve — the tile never closes,
   * so the cell changes the window, scrolls to the «Andamento» row after the commit and lands the
   * focus on the checked period; «Messo da parte finora» the Cashflow row through the controller.
   */
  const handleStripOpen = (section: string) => {
    if (section === VERDICT_REST_SECTION) {
      if (restCollapse && hasRest) restCollapse.onOpenChange(true);
      else document.getElementById(OVERVIEW_VERDICT_ID)?.focus({ preventScroll: true });
      return;
    }
    if (section === OVERVIEW_PATRIMONIO_ID) {
      setSparklinePeriod('YTD');
      requestAnimationFrame(() => {
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        // Without a curve (fewer than two points) the row does not exist: the tile itself, then.
        const target = document.getElementById(`${OVERVIEW_PATRIMONIO_ID}${PATRIMONIO_CURVE_ID_SUFFIX}`) ?? document.getElementById(OVERVIEW_PATRIMONIO_ID);
        target?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
        document.querySelector<HTMLElement>(CHECKED_PERIOD_SELECTOR)?.focus({ preventScroll: true });
      });
      return;
    }
    sections.reveal(section);
  };
  const analisiFooter = (
    <>
      Tutte le categorie in{' '}
      <Link href="/dashboard/cashflow?tab=analisi" className="text-foreground underline-offset-2 hover:underline">
        Analisi
      </Link>
      .
    </>
  );
  // Door P1 (doc/essenziale/README.md § 5.5): the sentence with its link goes whole when Allocazione is off.
  const allocazioneFooter = showAllocazione ? (
    <>
      Il piano in{' '}
      <Link href="/dashboard/allocation" className="text-foreground underline-offset-2 hover:underline">
        Allocazione
      </Link>
      .
    </>
  ) : undefined;
  // ─── Render ───────────────────────────────────────────────────────────────────
  return (
    <PageContainer>
      <div className="space-y-4">
        <PageHeader
          title={header.title}
          description={header.date}
          actions={snapshotAction}
          freshness={freshness}
        />

        {/* The stage: the verdict over the grid; on a tablet in landscape the answer on the left
            (verdict and THE tile) and the index on the right (lib/utils/tabletComposition.ts). */}
        <RowAnswers value={rowAnswers}>
        <div className={STAGE_WRAPPER_CLASS}>
        <div ref={stageRef} className={STAGE_CLASS}>
        <div data-stage="verdict" className={cn('pt-1', VERDICT_CELL_CLASS)}>
          <OverviewVerdict
            verdict={verdict}
            strip={<VerdictStrip figures={strip} onOpen={handleStripOpen} eyebrows={stripEyebrows} />}
            restCollapse={restCollapse}
          />
        </div>

        {/* ONE sequence: the DOM order is the reading order at every width, no `order-*`
            (The First-Screen Rule); a new tile takes its place in the JSX — inside the index if it is a row. */}
        <div className={COMPACT_GRID_WRAPPER_CLASS}>
        <div
          className={COMPACT_GRID_CLASS}
        >
          {/* The two columns' labels (R3, D-RU5): desktop only, `h3` like every eyebrow, row 1 of the grid. */}
          <h3 className={cn(TILE_EYEBROW_CLASS, 'hidden desktop:block desktop:col-span-7 desktop:col-start-1 desktop:row-start-1')}>Quanto ho</h3>
          <h3 className={cn(TILE_EYEBROW_CLASS, 'hidden desktop:block desktop:col-span-5 desktop:col-start-8 desktop:row-start-1')}>Come va il mese</h3>

          <div
            data-stage="lead"
            className={cn(CELL_CLASS, LEAD_CELL_CLASS, 'desktop:col-span-7 desktop:col-start-1 desktop:row-start-2 desktop:row-span-2')}
          >
            <PatrimonioTile
              id={OVERVIEW_PATRIMONIO_ID}
              className="scroll-mt-24"
              totalValue={totalValue}
              heroValueClass={heroValueClass}
              variations={overview.variations}
              isNewATH={overview.ath?.isNewATH ?? false}
              sparklinePeriod={sparklinePeriod}
              onSparklinePeriodChange={setSparklinePeriod}
              sparklineDisplay={sparklineDisplay}
              movers={classMovers}
              assetCount={overview.flags.assetCount}
              hasCurrentMonthSnapshot={overview.flags.currentMonthSnapshotExists}
              liftedFigures={liftedFigures}
            />
          </div>

          <div className={INDEX_CLASS}>
          <PageRest sections={sections} className={REST_CELL_CLASS} />

          <div
            className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(OVERVIEW_SECTION_IDS.cashflow), 'desktop:col-span-5 desktop:col-start-8 desktop:row-start-2', !expenseStats && 'desktop:row-span-2')}
          >
            {expenseStats ? (
              <CashflowTile
                expenseStats={expenseStats}
                month={today.month}
                dayOfMonth={today.dayOfMonth}
                daysInMonth={today.daysInMonth}
                savingsRate={savingsRate}
                coverageRatio={coverageRatio}
                collapse={sections.collapse(OVERVIEW_SECTION_IDS.cashflow)}
                asideWhenClosed={asides[OVERVIEW_SECTION_IDS.cashflow]}
              />
            ) : (
              // `expenseStats: null` is a month with no rows OR a failed read of the expenses: the
              // payload cannot tell them apart (doc/guide/panoramica.md § Per-page blind spots).
              <OverviewTile
                eyebrow="Cashflow"
                collapse={sections.collapse(OVERVIEW_SECTION_IDS.cashflow)}
                asideWhenClosed={asides[OVERVIEW_SECTION_IDS.cashflow]}
              >
                <p className="mt-3 text-[13px] text-muted-foreground">Nessun dato questo mese.</p>
              </OverviewTile>
            )}
          </div>

          {expenseStats && (
            <div
              className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(OVERVIEW_SECTION_IDS.entrate), 'desktop:col-span-5 desktop:col-start-8 desktop:row-start-3')}
            >
              <CategoryTile
                eyebrow="Entrate per categoria"
                total={expenseStats.currentMonth.income}
                categories={expenseStats.topIncomeCategories}
                reading={incomeReading}
                scheduledCaption={incomeScheduledCaption}
                color="var(--flow-in)"
                emptyCopy="Nessuna entrata registrata questo mese."
                onSelectCategory={openCategoryInAnalisi}
                footer={analisiFooter}
                collapse={sections.collapse(OVERVIEW_SECTION_IDS.entrate)}
                asideWhenClosed={asides[OVERVIEW_SECTION_IDS.entrate]}
              />
            </div>
          )}

          {/* «Quanto sta guadagnando ogni portafoglio?» (owner, 2026-12-23): absent without separate portfolios. */}
          {overview.portfolioPulse && (
            <div
              className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(OVERVIEW_SECTION_IDS.portafogli), 'desktop:col-start-1 desktop:row-start-4', !overview.yearInvestments && 'desktop:row-span-2', besideSpese)}
            >
              <PortafogliOggiTile pulse={overview.portfolioPulse} linked={showAllocazione} collapse={sections.collapse(OVERVIEW_SECTION_IDS.portafogli)} />
            </div>
          )}

          {/* «Quanto ho messo nei titoli quest'anno?» (owner, 2026-12-23): a low band; absent without a trade in the ledger. */}
          {overview.yearInvestments && (
            <div
              className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(OVERVIEW_SECTION_IDS.investito), 'desktop:col-start-1', overview.portfolioPulse ? 'desktop:row-start-5' : 'desktop:row-start-4 desktop:row-span-2', besideSpese)}
            >
              <InvestitoTile summary={overview.yearInvestments} wide collapse={sections.collapse(OVERVIEW_SECTION_IDS.investito)} />
            </div>
          )}

          {expenseStats && (
            <div
              className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(OVERVIEW_SECTION_IDS.spese), 'desktop:col-span-5 desktop:col-start-8 desktop:row-start-4 desktop:row-span-2')}
            >
              <CategoryTile
                eyebrow="Spese per categoria"
                total={expenseStats.currentMonth.expenses}
                categories={expenseStats.topExpenseCategories}
                reading={expenseReading}
                scheduledCaption={expensesScheduledCaption}
                color="var(--flow-out)"
                emptyCopy="Nessuna spesa registrata questo mese."
                onSelectCategory={openCategoryInAnalisi}
                footer={analisiFooter}
                collapse={sections.collapse(OVERVIEW_SECTION_IDS.spese)}
                asideWhenClosed={asides[OVERVIEW_SECTION_IDS.spese]}
              />
            </div>
          )}

          <div
            className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(OVERVIEW_SECTION_IDS.composizione), 'desktop:col-start-1', composizioneBesideSpese ? 'desktop:col-span-7 desktop:row-start-4 desktop:row-span-2' : 'desktop:col-span-4 desktop:row-start-6')}
          >
            <ComposizioneTile
              data={assetClassData}
              footer={allocazioneFooter}
              collapse={sections.collapse(OVERVIEW_SECTION_IDS.composizione)}
              asideWhenClosed={asides[OVERVIEW_SECTION_IDS.composizione]}
            />
          </div>

          <div
            className={cn(
              TILE_ROW_CELL_CLASS,
              tablet.cellClass(OVERVIEW_SECTION_IDS.asset),
              // Never under 4 columns (R3, D-RU5): at 3 the names shrink to one letter.
              'desktop:col-span-4 desktop:row-start-6',
              composizioneBesideSpese ? 'desktop:col-start-1' : 'desktop:col-start-5',
            )}
          >
            <AssetPrincipaliTile
              topAssets={overview.topAssets ?? []}
              assetCount={overview.flags.assetCount}
              collapse={sections.collapse(OVERVIEW_SECTION_IDS.asset)}
              asideWhenClosed={asides[OVERVIEW_SECTION_IDS.asset]}
            />
          </div>

          {/* «Quanto ho su ogni conto?» (owner, 2026-12-24): every account and its balance, no scroll. */}
          {overview.cashAccounts && (
            <div
              className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(OVERVIEW_SECTION_IDS.conti), 'desktop:col-span-4 desktop:row-start-6', composizioneBesideSpese ? 'desktop:col-start-5' : 'desktop:col-start-9 desktop:row-span-2')}
            >
              <ContiTile
                summary={overview.cashAccounts}
                collapse={sections.collapse(OVERVIEW_SECTION_IDS.conti)}
                asideWhenClosed={asides[OVERVIEW_SECTION_IDS.conti]}
              />
            </div>
          )}

          <div
            className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(OVERVIEW_SECTION_IDS.sintesi), sintesiCell)}
          >
            <SintesiTile
              metrics={overview.metrics}
              hasCostBasisTracking={overview.flags.hasCostBasisTracking}
              collapse={sections.collapse(OVERVIEW_SECTION_IDS.sintesi)}
              asideWhenClosed={asides[OVERVIEW_SECTION_IDS.sintesi]}
            />
          </div>

          {hasGoals && (
            <div
              className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(OVERVIEW_SECTION_IDS.obiettivo), 'desktop:col-start-1 desktop:row-start-8', hasVersoIlFire ? 'desktop:col-span-6' : 'desktop:col-span-12')}
            >
              <ObiettivoTile
                goals={goals}
                collapse={sections.collapse(OVERVIEW_SECTION_IDS.obiettivo)}
                asideWhenClosed={asides[OVERVIEW_SECTION_IDS.obiettivo]}
              />
            </div>
          )}

          {hasVersoIlFire && (
            <div
              className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(OVERVIEW_SECTION_IDS.fire), 'desktop:row-start-8', hasGoals ? 'desktop:col-span-6 desktop:col-start-7' : 'desktop:col-span-12 desktop:col-start-1')}
            >
              <VersoIlFireTile
                collapse={sections.collapse(OVERVIEW_SECTION_IDS.fire)}
                asideWhenClosed={asides[OVERVIEW_SECTION_IDS.fire]}
                fallback={<VersoIlFireTileSkeleton collapse={sections.collapse(OVERVIEW_SECTION_IDS.fire)} asideWhenClosed={asides[OVERVIEW_SECTION_IDS.fire]} />}
              />
            </div>
          )}

          {/* «Di chi è?» — the net worth by Intestatario, a full row in the tail (owner, 2026-10-17);
              absent when no held asset names a person. */}
          {overview.ownership && (
            <div
              className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(OVERVIEW_SECTION_IDS.intestatari), 'desktop:col-span-12 desktop:col-start-1 desktop:row-start-9')}
            >
              <IntestatariTile
                summary={overview.ownership}
                collapse={sections.collapse(OVERVIEW_SECTION_IDS.intestatari) ?? desktopIntestatari}
                asideWhenClosed={asides[OVERVIEW_SECTION_IDS.intestatari]}
              />
            </div>
          )}
          </div>
        </div>
        </div>
        </div>
        </div>
        </RowAnswers>

        {/* ── SNAPSHOT OVERWRITE CONFIRM ──
            `sm`: one question. The primary is NOT armed — the daily cron rewrites the running
            month's snapshot every night, so nothing here is lost that tonight would have kept. */}
        <ResponsiveModal
          open={showConfirmDialog}
          onClose={closeSnapshotConfirm}
          width="sm"
          eyebrow="Snapshot mensile"
          title={snapshotOverwrite.title}
          reading={{ narrative: snapshotOverwrite.reading, tone: 'neutral' }}
          triggerOrigin={snapshotOrigin}
          returnFocusTo={snapshotOpenerRef}
          footer={
            <>
              <Button type="button" variant="outline" onClick={closeSnapshotConfirm} disabled={creatingSnapshot}>
                Annulla
              </Button>
              <Button type="button" onClick={createSnapshot} disabled={creatingSnapshot}>
                Sovrascrivi
              </Button>
            </>
          }
        >
          <p className="text-[13px] leading-[1.45] text-muted-foreground">
            Prima aggiorno i prezzi, poi riscrivo il mese: può richiedere qualche secondo.
          </p>
        </ResponsiveModal>

        {/* Savings rate celebration badge */}
        {expenseStats && ownerId && (
          <SavingsRateBadge
            ownerId={ownerId}
            previousMonthIncome={expenseStats.previousMonth.income}
            previousMonthExpenses={expenseStats.previousMonth.expenses}
          />
        )}
      </div>
    </PageContainer>
  );
}
