/**
 * CASHFLOW PAGE
 *
 * Tab orchestration page for cashflow analysis with lazy loading.
 *
 * LAZY LOADING STRATEGY:
 * - Tabs mounted only when first activated (mountedTabs state tracking)
 * - Once mounted, tabs stay mounted (no unmounting on tab switch)
 * - Reduces initial page load time, improves perceived performance
 * - The CODE of every tab but Tracciamento is a chunk of its own too (`lazyComponent`, preloaded
 *   once the page's data is in): see the note above `getInitialTab`
 *
 * TAB STRUCTURE:
 * - Tracking: verdict + tile grid over the period's movements (ExpenseTrackingTab)
 * - Analisi spese: verdict + tile grid over a year, a month or the history (AnalisiTab); a page of its own until
 *   2026-12-25 (D-CF50), `/dashboard/analisi` redirects here with its query (next.config)
 * - Dividends: a page of its own in Investimenti since 2026-12-24; `?tab=dividends` redirects to it
 * - Budget: gone since CF10 (doc/cashflow-revisione/README.md, D-CF1): the ceiling and the budgets live in
 *   Tracciamento (verdict, Andamento, the mosaic); `?tab=budget` is an alias of Tracciamento
 * - Cost centers: optional tab (settings.costCentersEnabled) — the list of the centers, each opening its detail
 * - Divisione: optional tab (settings.expenseSplitEnabled) — verdict + tile grid over how a household splits its spending
 *
 * The root is the 1920px tile-page width (`PageContainer`): Tracciamento is a
 * 12-column bento, and a bento uses width.
 *
 * WHY LAZY LOADING:
 * Each tab makes separate API calls and renders heavy charts.
 * Loading all tabs at once would cause ~3x longer initial load time.
 */

'use client';

import { useState, useEffect, useEffectEvent, useMemo } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, BarChart3, Layers, Users, Plus, Search, Settings } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useDemoMode } from '@/lib/hooks/useDemoMode';
import { TabsContent } from '@/components/ui/tabs';
import { ExpenseTrackingTab } from '@/components/cashflow/ExpenseTrackingTab';
import { FigureMemory } from '@/components/ui/settled-figure';
import { lazyComponent, usePreloadWhenIdle } from '@/components/ui/lazy-component';
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import { ANALISI_SKELETON_CELLS, COST_CENTERS_SKELETON_CELLS, COST_CENTERS_SKELETON_CLASS } from '@/lib/constants/cashflowTabSkeletons';
import { ANALISI_SEARCH_EVENT } from '@/lib/constants/cashflowEvents';
import { SplitTabSkeleton } from '@/components/cashflow/CashflowTabSkeletons';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { FamilyMember } from '@/types/assets';
import type { Expense } from '@/types/expenses';
import { useExpensesInRange, useExpenseBounds, useExpenseCategories } from '@/lib/hooks/useExpenses';
import { useAssets } from '@/lib/hooks/useAssets';
import { useSettings } from '@/lib/hooks/useSettings';
import { useFreshness } from '@/lib/hooks/useFreshness';
import { queryKeys } from '@/lib/query/queryKeys';
import { dividendStatsQueryKey } from '@/lib/hooks/useDividendStats';
import { trackingWindow } from '@/lib/utils/expenseWindows';
import { type Period, currentMonthPeriod } from '@/lib/utils/period';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageTabs } from '@/components/layout/PageTabs';
import { pageTabPanelId } from '@/components/layout/PageTabBar';
import type { TabDef } from '@/components/layout/PageTabs';

// Module-level constant: stable reference for React Compiler
const CASHFLOW_TABS_BASE: TabDef[] = [
  { value: 'tracking',  label: 'Tracciamento', icon: ArrowRightLeft },
  { value: 'analisi', label: 'Analisi spese', icon: BarChart3 },
];
/** Where the old Dividendi tab went (2026-12-24): a bookmark or a link of before opens the page. */
const DIVIDENDS_PAGE_HREF = '/dashboard/dividends';

const VALID_CASHFLOW_TABS = ['tracking', 'analisi', 'cost-centers', 'split'] as const;
/**
 * Old ids that still open a tab (a bookmark, an email, a link of before): Budget became part of Tracciamento
 * with CF10 (D-CF1), so `?tab=budget` opens Tracciamento and the URL is rewritten to it.
 */
const CASHFLOW_TAB_ALIASES: Readonly<Record<string, CashflowTabId>> = { budget: 'tracking' };
/** The cashflow floor when the settings carry none: last year (the same default Analisi uses). */
const DEFAULT_HISTORY_START_YEAR = new Date().getFullYear() - 1;
const EMPTY_FAMILY_MEMBERS: FamilyMember[] = [];
const EMPTY_EXPENSES: Expense[] = [];
type CashflowTabId = (typeof VALID_CASHFLOW_TABS)[number];

// The tabs that are not the default load their code on demand (2026-10-05): with the
// React Compiler on, all the tabs as static imports cost Cashflow +96 KB gz of initial JavaScript
// and its first figure +114 ms cold, measured on the mirror. Each one draws its own skeleton until
// its chunk arrives (`lazyComponent`, no Suspense), and they are preloaded once the page's data is
// in, so a click usually finds the chunk in memory. Never import a VALUE from these modules here:
// it would put them back in the page's initial graph (types only).
const AnalisiTab = lazyComponent(() => import('@/components/cashflow/AnalisiTab').then((m) => m.AnalisiTab));
const ExpenseSplitTab = lazyComponent(() => import('@/components/cashflow/ExpenseSplitTab').then((m) => m.ExpenseSplitTab));
const CostCentersTab = lazyComponent(() => import('@/components/cashflow/CostCentersTab').then((m) => m.CostCentersTab));
// Module-level arrays (usePreloadWhenIdle runs its effect on the array's identity); the optional
// tabs are preloaded only for an account that has them on.
const ANALISI_LAZY_TAB = [AnalisiTab];
const SPLIT_LAZY_TAB = [ExpenseSplitTab];
const COST_CENTERS_LAZY_TAB = [CostCentersTab];

function getInitialTab(param: string | null): CashflowTabId {
  if (param && param in CASHFLOW_TAB_ALIASES) return CASHFLOW_TAB_ALIASES[param];
  return (VALID_CASHFLOW_TABS as readonly string[]).includes(param ?? '') ? (param as CashflowTabId) : 'tracking';
}

export default function CashflowPage() {
  const { ownerId } = useActiveAccount();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const initialTab = getInitialTab(searchParams.get('tab'));
  // «Attribuisci spese» on the Divisione tab lands here: the row filter Tracciamento would
  // otherwise have to be found by hand. Null when absent, which is every other entry.
  const ownerParam = searchParams.get('owner');
  // Tracciamento's panel is rendered unconditionally, so it is mounted whatever the URL said:
  // leaving it out would deny its tab the `aria-controls` its panel can honour.
  const [mountedTabs, setMountedTabs] = useState<Set<string>>(new Set([initialTab, 'tracking']));
  const [activeTab, setActiveTab] = useState<string>(initialTab);
  // Tracciamento's axis lives here, beside the read that follows it: the tab is handed the rows of
  // ITS WINDOW — the period and the twelve months behind it (lib/utils/expenseWindows.ts) — not the
  // account's history, so a new period is a new key, and a period already visited opens from the
  // cache. Divisione mounts later and reads its own window when it does; Centri di
  // Costo reads the whole collection, a centre being lifetime.
  const [trackingPeriod, setTrackingPeriod] = useState<Period>(() => currentMonthPeriod());
  const trackingExpensesWindow = useMemo(() => trackingWindow(trackingPeriod), [trackingPeriod]);
  const expensesQuery = useExpensesInRange(ownerId, trackingExpensesWindow);
  // What a window cannot say about the rest of the collection: the years the pickers offer.
  const { data: expenseBounds } = useExpenseBounds(ownerId);
  const categoriesQuery = useExpenseCategories(ownerId);
  const assetsQuery = useAssets(ownerId);
  const settingsQuery = useSettings(ownerId);
  const { data: trackingExpenses = EMPTY_EXPENSES, isLoading: expensesLoading, isError: expensesError } = expensesQuery;
  const { data: categories = [], isLoading: categoriesLoading, isError: categoriesError } = categoriesQuery;
  const { data: allAssets = [] } = assetsQuery;
  const { data: settings, isLoading: settingsLoading, isError: settingsError } = settingsQuery;
  // The header's «Aggiornato alle…» while figures restored from the persisted cache are being
  // reread: Tracciamento's window and the three keys every tab paints from.
  const [analisiFreshness, setAnalisiFreshness] = useState<string | null>(null);
  const freshness = useFreshness([expensesQuery, categoriesQuery, assetsQuery, settingsQuery]);

  // The optional tabs are null UNTIL the settings have answered (a tab appearing late, after an
  // async flip from false, moves the tab bar under the reader's cursor) — and settled on a failed
  // read too, with the safe defaults: the settings are non-fatal for the page.
  const settingsSettled = !settingsLoading && (settings !== undefined || settingsError);
  const costCentersEnabled: boolean | null = settingsSettled ? (settings?.costCentersEnabled ?? false) : null;
  const expenseSplitEnabled: boolean | null = settingsSettled ? (settings?.expenseSplitEnabled ?? false) : null;
  const familyMembers = useMemo(() => settings?.familyMembers ?? EMPTY_FAMILY_MEMBERS, [settings]);
  const cashflowHistoryStartYear = settings?.cashflowHistoryStartYear ?? DEFAULT_HISTORY_START_YEAR;

  useEffect(() => {
    if (!settingsError) return;
    // Logged, not shown: the page keeps its defaults (the floor year, no optional tab).
    console.error('Failed to load cashflow settings, using fallback defaults', {
      userId: ownerId,
      operation: 'loadCashflowSettings',
      fallbackHistoryStartYear: DEFAULT_HISTORY_START_YEAR,
      fallbackCostCentersEnabled: false,
      fallbackExpenseSplitEnabled: false,
    });
  }, [settingsError, ownerId]);

  const assetNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of allAssets) map.set(a.id, a.name);
    return map;
  }, [allAssets]);
  const loading = expensesLoading || categoriesLoading;
  // Every tab defaults its data to `[]`, so without this a dropped connection reads as an
  // empty ledger — the one thing a tracker must never say (lib/utils/statesNarrative.ts).
  const loadFailed = expensesError || categoriesError;
  const isDemo = useDemoMode();
  // After Tracciamento's figures, never during them: a preload is a download competing with the
  // first read (the «idle» browser waiting on Firestore — AGENTS.md § Dynamic Imports).
  const tabsPreloadReady = !loading && !loadFailed;
  usePreloadWhenIdle(ANALISI_LAZY_TAB, tabsPreloadReady);
  usePreloadWhenIdle(SPLIT_LAZY_TAB, tabsPreloadReady && expenseSplitEnabled === true);
  usePreloadWhenIdle(COST_CENTERS_LAZY_TAB, tabsPreloadReady && costCentersEnabled === true);

  const handleRefresh = async () => {
    // Invalidate React Query caches for expenses, categories and assets. `expenses.all` is the
    // PREFIX of every window and of the bounds, so this one call rereads Tracciamento's period,
    // Divisione's period where they are mounted, and marks every other window
    // in the cache (another period, FIRE's, the whole list of Storico, Analisi and Centri) to be
    // reread when it is next opened.
    await queryClient.invalidateQueries({
      queryKey: queryKeys.expenses.all(ownerId || ''),
    });
    await queryClient.invalidateQueries({
      queryKey: queryKeys.expenses.categories(ownerId || ''),
    });
    await queryClient.invalidateQueries({
      queryKey: queryKeys.assets.all(ownerId || ''),
    });

    // Nothing here draws the dividends: the key is only marked stale for their page.
    await queryClient.invalidateQueries({
      queryKey: dividendStatsQueryKey(ownerId),
    });
  };

  /**
   * @param extraSearch Additional query the destination tab reads, already `&`-prefixed. A plain
   *   `<Link>` cannot do this job: the route does not change, so Next does not remount the page
   *   and `activeTab` — seeded from the URL at mount — would stay where it was while the address
   *   bar said otherwise (caught by `e2e/cashflow.split.spec.ts`).
   */
  const handleTabChange = (value: string, extraSearch = '') => {
    setActiveTab(value);
    setMountedTabs(prev => new Set(prev).add(value));
    router.replace(`${pathname}?tab=${value}${extraSearch}`, { scroll: false });
  };

  // Canonicalize the URL on mount only when the tab param is absent or invalid. An Effect Event:
  // the URL and the router are read, never triggers — it runs once, at mount.
  // The old Dividendi tab is a page of its own: `replace` keeps Back on the page the reader came from.
  const goesToDividends = searchParams.get('tab') === 'dividends';
  useEffect(() => {
    if (goesToDividends) router.replace(DIVIDENDS_PAGE_HREF);
  }, [goesToDividends, router]);

  const canonicalizeTabParam = useEffectEvent(() => {
    const currentTab = searchParams.get('tab');
    if (goesToDividends) return;
    if (currentTab !== initialTab) {
      router.replace(`${pathname}?tab=${initialTab}`, { scroll: false });
    }
  });
  useEffect(() => {
    canonicalizeTabParam();
  }, []);

  const allTabs: TabDef[] = [
    ...CASHFLOW_TABS_BASE,
    ...(costCentersEnabled ? [{ value: 'cost-centers', label: 'Centri di Costo', icon: Layers }] : []),
    ...(expenseSplitEnabled ? [{ value: 'split', label: 'Divisione', icon: Users }] : []),
  ];

  // A URL naming an OPTIONAL tab whose feature is off used to leave the page blank — no tab bar
  // and no panel, because `getInitialTab` accepts the id while the panel is gated on the
  // setting. It is reachable from a bookmark, from a shared link, or simply by turning the
  // feature off with the tab open. The tab is DERIVED rather than corrected in an effect, so
  // there is no render where the page is briefly empty. Settled only once the settings have
  // loaded: before that every optional tab is legitimately unknown, not absent.
  const settingsLoaded = costCentersEnabled !== null && expenseSplitEnabled !== null;
  const effectiveTab =
    settingsLoaded && !allTabs.some((tab) => tab.value === activeTab) ? 'tracking' : activeTab;
  if (goesToDividends) return null;

  return (
    <PageContainer>
      <PageHeader
        title="Cashflow"
        freshness={effectiveTab === 'analisi' ? { sentence: analisiFreshness } : freshness}
        actions={
          <div className="flex items-center gap-2">
            {effectiveTab === 'tracking' && (
              <Button
                size="sm"
                disabled={isDemo}
                aria-label={isDemo ? 'Nuova Spesa — non disponibile in modalità demo' : 'Nuova Spesa'}
                title={isDemo ? 'Non disponibile in modalità demo' : undefined}
                onClick={() => window.dispatchEvent(new CustomEvent('cashflow:add-expense'))}
                className="hidden desktop:flex"
              >
                <Plus className="h-4 w-4" />
                Nuova Spesa
              </Button>
            )}
            {/* Analisi's search over every category: same channel, on the phone too (it is a page's only way in). */}
            {effectiveTab === 'analisi' && (
              <Button
                variant="outline"
                // 44px on touch (below `desktop:` the header is thumbed), the 36px control at 1440.
                className="h-11 min-w-11 text-muted-foreground desktop:h-9 desktop:min-w-0"
                onClick={() => window.dispatchEvent(new CustomEvent(ANALISI_SEARCH_EVENT))}
                aria-label="Vai a categoria"
              >
                <Search />
                <span className="hidden desktop:inline tablet-landscape:inline">Vai a categoria…</span>
              </Button>
            )}
            {/* Centri di Costo's page-level action: same channel, same desktop-only rule. */}
            {effectiveTab === 'cost-centers' && (
              <Button
                size="sm"
                disabled={isDemo}
                aria-label={isDemo ? 'Nuovo centro — non disponibile in modalità demo' : 'Nuovo centro'}
                title={isDemo ? 'Non disponibile in modalità demo' : undefined}
                onClick={() => window.dispatchEvent(new CustomEvent('cashflow:add-cost-center'))}
                className="hidden desktop:flex"
              >
                <Plus className="h-4 w-4" />
                Nuovo centro
              </Button>
            )}
            {/* Divisione's page-level action. It is the ONE verb the tab had none of: every
                figure on it was inert, and the route that changes who a row belongs to lives one
                tab away, in Tracciamento's «Intestatario» filter. A link, not a dispatch, because
                the work happens on another tab and not in a dialog of this one. */}
            {effectiveTab === 'split' && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => handleTabChange('tracking', '&owner=common')}
                className="hidden desktop:flex"
              >
                <Users className="h-4 w-4" />
                Attribuisci spese
              </Button>
            )}
            {/* One gear per page, and it opens THIS page's settings (P2): the categories on Tracciamento; the ceiling and
                the budgets have the mosaic's pencil there, Divisione and Centri only the switch in Impostazioni ›
                Funzioni (R6, D-RU7). */}
            {effectiveTab === 'tracking' && (
              <Button size="icon" variant="ghost" asChild aria-label="Categorie" title="Categorie" className="size-11 desktop:size-9">
                <Link href="/dashboard/settings?tab=cashflow">
                  <Settings className="h-4 w-4" />
                </Link>
              </Button>
            )}
          </div>
        }
      />

      <PageTabs
        tabs={allTabs}
        value={effectiveTab}
        onValueChange={handleTabChange}
        layoutId="cashflow-tab"
        ariaLabel="Sezioni di Cashflow"
        renderedPanels={mountedTabs}
        loading={costCentersEnabled === null || expenseSplitEnabled === null}
      >

        <TabsContent
            value="tracking"
            forceMount
            id={pageTabPanelId('cashflow-tab', 'tracking')}
            aria-label="Tracciamento"
            // Radix names a Content after ITS trigger; these triggers are plain buttons, so the
            // generated reference points at nothing. The name is the label above.
            aria-labelledby={undefined}
          >
          {/* The tiles wait as a skeleton while a new period is read; the memory lets their figures
              glide from the previous period's when they come back (components/ui/settled-figure.tsx). */}
          <FigureMemory>
          <ExpenseTrackingTab
            windowExpenses={trackingExpenses}
            period={trackingPeriod}
            onPeriodChange={setTrackingPeriod}
            bounds={expenseBounds}
            categories={categories}
            historyStartYear={cashflowHistoryStartYear}
            initialOwnerId={ownerParam}
            loading={loading}
              loadFailed={loadFailed}
            onRefresh={handleRefresh}
            assetNameMap={assetNameMap}
            splitEnabled={expenseSplitEnabled === true}
            familyMembers={familyMembers}
            active={effectiveTab === 'tracking'}
            onOpenAnalisi={() => handleTabChange('analisi')}
          />
          </FigureMemory>
        </TabsContent>

        {mountedTabs.has('analisi') && (
          <TabsContent
            value="analisi"
            forceMount
            id={pageTabPanelId('cashflow-tab', 'analisi')}
            aria-label="Analisi spese"
            // Radix names a Content after ITS trigger; these triggers are plain buttons, so the
            // generated reference points at nothing. The name is the label above.
            aria-labelledby={undefined}
          >
            <AnalisiTab
              fallback={<TileGridSkeleton cells={ANALISI_SKELETON_CELLS} className="pt-1" />}
              ownerId={ownerId}
              categories={categories}
              // The URL's focus is restored ONCE, against the floored history: the tab waits for the
              // DEFINITIVE floor and 50/30/20 flag, never a provisional one (a failed read settles on the defaults).
              loading={categoriesLoading || !settingsSettled}
              loadFailed={categoriesError}
              historyStartYear={cashflowHistoryStartYear}
              spendingRolesEnabled={settings?.spendingRolesEnabled ?? false}
              freshnessQueries={[categoriesQuery, settingsQuery]}
              onFreshnessChange={setAnalisiFreshness}
              active={effectiveTab === 'analisi'}
            />
          </TabsContent>
        )}
        {expenseSplitEnabled && mountedTabs.has('split') && (
          <TabsContent
            value="split"
            forceMount
            id={pageTabPanelId('cashflow-tab', 'split')}
            aria-label="Divisione"
            // Radix names a Content after ITS trigger; these triggers are plain buttons, so the
            // generated reference points at nothing. The name is the label above.
            aria-labelledby={undefined}
          >
            <ExpenseSplitTab
              fallback={<SplitTabSkeleton />}
              familyMembers={familyMembers}
              bounds={expenseBounds}
              active={effectiveTab === 'split'}
            />
          </TabsContent>
        )}
        {costCentersEnabled && mountedTabs.has('cost-centers') && (
          <TabsContent
            value="cost-centers"
            forceMount
            id={pageTabPanelId('cashflow-tab', 'cost-centers')}
            aria-label="Centri di Costo"
            // Radix names a Content after ITS trigger; these triggers are plain buttons, so the
            // generated reference points at nothing. The name is the label above.
            aria-labelledby={undefined}
          >
            <CostCentersTab fallback={<TileGridSkeleton cells={COST_CENTERS_SKELETON_CELLS} className={COST_CENTERS_SKELETON_CLASS} />} active={effectiveTab === 'cost-centers'} />
          </TabsContent>
        )}
      </PageTabs>
    </PageContainer>
  );
}
