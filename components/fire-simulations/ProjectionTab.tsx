'use client';

/**
 * FIRE › PROIEZIONE — «quanto può valere il portafoglio tra N anni, e con che probabilità?»
 * (doc/montecarlo/README.md § 11, doc/guide/fire-proiezione.md). A rule-generated verdict over a
 * 12-column grid of tiles, on the same hypotheses as the rest of the page (`useFireAssumptions`):
 *
 *   Desktop (12 col): Tappe(12)
 *                     Ventaglio(8) | Scenari(4)
 *                     Parametri(12)
 *   Phone (1 col):    verdict (cut at the first sentence, strip: the median, the threshold's
 *                     probability) → Tappe open → «Il resto della pagina» → Ventaglio (its fan at
 *                     120px), Scenari, Parametri as closed rows (`useMobileSections` with
 *                     `tab: 'proiezione'`, The Closed-Row Rule; the DOM order, T6 § 13). Without a run
 *                     Parametri is the one tile. Nothing is added or reordered: a phone shows less,
 *                     never something else (doc/guide/fire-proiezione.md § Composizione mobile).
 *
 * ONE run = the three scenarios on the same seed (`runAccumulationSimulation` without paths, one
 * sorted snapshot per year). The run is automatic once the seeded plan is ready and explicit
 * afterwards (The Stale-Run Rule). The declared exception: the threshold and the horizon (within the
 * years the run kept) are READINGS of the same snapshots and update at once. The default threshold is
 * the Calcolatore's FIRE number year by year (T6, doc/montecarlo/README.md § 13): a series read from the
 * saved plan's Base walk (`useWhatIfBaseline`), not from the run.
 *
 * This file is the ORCHESTRATOR and computes nothing: the numbers come from
 * lib/utils/projectionSummary.ts, the words from lib/utils/projectionNarrative.ts. The form is
 * ephemeral local state (strings). The market assumptions are NOT edited here: they live in
 * Impostazioni › Avanzate and the Parametri tile declares them.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSimulationRun } from '@/lib/hooks/useSimulationRun';
import { useFireSettings } from '@/lib/hooks/useFirePlan';
import { useAssets } from '@/lib/hooks/useAssets';
import { useActiveAccount } from '@/contexts/ActiveAccountContext';
import { calculateAssetValue } from '@/lib/services/assetService';
import { useAnnualCashflow } from '@/lib/hooks/useAnnualCashflow';
import { portfolioCost } from '@/lib/utils/fireCosts';
import { resolveProjectionFireSeries } from '@/lib/services/whatIfService';
import { useWhatIfBaseline } from '@/lib/hooks/useWhatIfBaseline';
import { resolvePensionLockState } from '@/lib/utils/pensionUnlock';
import { DEFAULT_MONTE_CARLO_SIMULATIONS } from '@/lib/utils/monteCarloParams';
import { weightsLeverage } from '@/lib/utils/monteCarloDraw';
import { marketUncertainty, resolveMonteCarloMarketForPortfolio } from '@/lib/utils/monteCarloMarket';
import { MONTE_CARLO_CLASSES, MONTE_CARLO_CLASS_NOUNS, monteCarloClassRecord } from '@/lib/constants/monteCarloClasses';
import { getItalyYear } from '@/lib/utils/dateHelpers';
import { formatInputAmount, parseItalianNumber, SCENARIO_KEYS, type ScenarioKey } from '@/lib/utils/monteCarloSummary';
import {
  describeMarketDeclaration,
  resolveAllocationTotalState,
  type WeightsOrigin,
} from '@/lib/utils/monteCarloNarrative';
import {
  DEFAULT_PROJECTION_HORIZON,
  haveProjectionInputsChanged,
  PROJECTION_MAX_YEARS,
  PROJECTION_SECTION_IDS,
  resolveRunYears,
  selectProjectionStrip,
  summarizeProjection,
  type ProjectionRunInputs,
  type ProjectionThreshold,
} from '@/lib/utils/projectionSummary';
import {
  buildProjectionVerdict,
  describeFireThresholdPlaceholder,
  describeProjectionClosedAnswers,
  describeProjectionParametriClosedAside,
  describeTappeFooter,
  describeProjectionFooter,
  describeProjectionParametri,
  describeProjectionScenari,
  describeProjectionScenarioNote,
  describeSavingsSource,
  describeTappe,
  describeVentaglio,
  describeVentaglioFooter,
  PROJECTION_CLOSED_ASIDES,
  PROJECTION_PARAMETRI_ASIDE,
  PROJECTION_SCENARI_ASIDE,
  PROJECTION_THRESHOLD_HINT_EMPTY,
  PROJECTION_THRESHOLD_HINT_FIRE,
  PROJECTION_THRESHOLD_HINT_FIXED,
  projectionScenariFooter,
  projectionScenarioLabel,
  VENTAGLIO_ASIDE,
} from '@/lib/utils/projectionNarrative';
import type { MonteCarloCapitalInflow } from '@/types/assets';
import type { TileSkeletonCell } from '@/lib/utils/tileGridSkeleton';
import { cn } from '@/lib/utils';
import { PageVerdict } from '@/components/ui/page-verdict';
import { withFlowsDetail } from '@/lib/utils/fireAssumptionsNarrative';
import { FireVerdictScope } from '@/components/fire-simulations/FireAssumptionsRow';
import { useFireAssumptions } from '@/lib/hooks/useFireAssumptions';
import { useMarketAnchors } from '@/lib/hooks/useMarketAnchors';
import { useFireDatedFlows } from '@/lib/hooks/useFireDatedFlows';
import { type DatedFlowsInput } from '@/lib/utils/datedFlows';
import { describeSimulationFlowsRow } from '@/lib/utils/datedFlowsNarrative';
import { TILE_CELL_CLASS, TILE_ROW_CELL_CLASS } from '@/components/ui/tile';
import { useMobileSections, type SectionSpec } from '@/lib/hooks/useMobileSections';
import { useStaleOpenCollapse } from '@/lib/hooks/useStaleOpenCollapse';
import { useTabletComposition, useTabletStage } from '@/lib/hooks/useTabletComposition';
import {
  COMPACT_GRID_CLASS,
  COMPACT_GRID_WRAPPER_CLASS,
  INDEX_CLASS,
  PLAIN_GRID_CLASS,
  leadCellClass,
  REST_CELL_CLASS,
  STAGE_CLASS,
  STAGE_WRAPPER_CLASS,
  VERDICT_CELL_CLASS,
} from '@/lib/utils/tabletComposition';
import { VERDICT_REST_SECTION } from '@/lib/utils/mobileSections';
import { VerdictStrip } from '@/components/ui/verdict-strip';
import { PageRest } from '@/components/ui/page-rest';
import { RowAnswers } from '@/components/ui/row-answers';
import { TileGridSkeleton } from '@/components/ui/tile-grid-skeleton';
import { ErrorNotice } from '@/components/ui/error-notice';
import { describeReadFailure, resolveSurfaceState } from '@/lib/utils/statesNarrative';
import { MonteCarloFanChart } from '@/components/monte-carlo/MonteCarloFanChart';
import { VentaglioTile } from '@/components/projection/tiles/VentaglioTile';
import { ScenariTile } from '@/components/projection/tiles/ScenariTile';
import { TappeTile } from '@/components/projection/tiles/TappeTile';
import { ParametriTile, type ProjectionForm } from '@/components/projection/tiles/ParametriTile';
import { ProjectionDettaglio } from '@/components/projection/ProjectionDettaglio';

/** The grid's geometry, for the skeleton: the same spans as the tiles below. */
const SKELETON_CELLS: TileSkeletonCell[] = [
  { span: 12, lines: 8 },
  { span: 8, lines: 14 },
  { span: 4, lines: 9 },
  { span: 12, lines: 10 },
];

/** The rows below `desktop:`, in the DOM's order: every tile but Tappe, THE tile (D-CU12), which never closes. No row carries `failed`. */
const PROJECTION_SECTIONS: readonly SectionSpec[] = [
  { id: PROJECTION_SECTION_IDS.ventaglio, eyebrow: 'Ventaglio' },
  { id: PROJECTION_SECTION_IDS.scenari, eyebrow: 'Scenari a confronto' },
  { id: PROJECTION_SECTION_IDS.parametri, eyebrow: 'Parametri' },
];
/** RU10: Parametri is a row at 1440 too. */
const PARAMETRI_AT_DESKTOP = [PROJECTION_SECTION_IDS.parametri] as const;

/** Without a run Parametri is the one tile and not a row: the controller sees no row at all. */
const NO_SECTIONS: readonly SectionSpec[] = [];
const PROJECTION_ORDER = PROJECTION_SECTIONS.map((section) => section.id);

function parseIntField(value: string, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseFloatField(value: string): number {
  const parsed = Number.parseFloat(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function ProjectionTab() {
  const { ownerId } = useActiveAccount();

  // ─── Queries (shared keys with the other FIRE tabs) ──────────────────────────
  const { data: assets, isLoading: isLoadingAssets, isError: assetsError } = useAssets(ownerId);
  // The saved settings with the plan's draft over them (RP3): «Il mio piano» is previewed here.
  const { data: settings, isLoading: isLoadingSettings, isError: settingsError } = useFireSettings();
  // The Cashflow, for the yearly saving (the Calcolatore's `annualSavings`): the SAME key `useFireAssumptions` reads.
  const { data: cashflowData, isLoading: isLoadingCashflow } = useAnnualCashflow(ownerId);

  // ─── The pension lock (governs the whole FIRE page) ──────────────────────────
  // With the lock on, the locked funds leave the starting capital and re-enter as capital inflows at
  // their unlock year, at TODAY's value (doc/guide/fire.md § FIRE, What If and Goals).
  const respectPensionLockIn = settings?.respectPensionLockInFire ?? false;
  const pensionLockState = useMemo(() => {
    if (!respectPensionLockIn || !assets) return null;
    return resolvePensionLockState(
      assets,
      {
        userAge: settings?.userAge,
        pensionInpsRetirementAge: settings?.pensionInpsRetirementAge,
        pensionRitaLongUnemployment: settings?.pensionRitaLongUnemployment,
      },
      new Date(),
      calculateAssetValue,
    );
  }, [respectPensionLockIn, assets, settings?.userAge, settings?.pensionInpsRetirementAge, settings?.pensionRitaLongUnemployment]);
  const pensionInflows = useMemo<MonteCarloCapitalInflow[]>(
    () => (pensionLockState?.inflows ?? []).map((inflow) => ({ year: inflow.yearsFromNow, amount: inflow.amount })),
    [pensionLockState],
  );

  // The market assumptions, saved in Impostazioni › Avanzate (the legacy field migrated, else the defaults).
  const anchors = useMarketAnchors();
  const market = useMemo(() => resolveMonteCarloMarketForPortfolio(settings, assets, anchors), [settings, assets, anchors]);
  const scenarios = market.scenarios;

  const lockedAssetIds = useMemo(() => new Set((pensionLockState?.funds ?? []).filter((info) => info.isLocked).map((info) => info.fund.id)), [pensionLockState]);
  // The page's hypotheses: weights, capital `K` and the plan's expenses from the SAME reading as the other tabs.
  const { assumptions, isLoading: isLoadingAssumptions, isError: assumptionsError } = useFireAssumptions(lockedAssetIds, { withCashflow: true });
  // K1 (RK7): the capital and the two seeds of the weights are the page's own reading — this tab never recomputes them.
  const capital = assumptions?.capital ?? null;
  // § 12 (RF10): the saved dated flows. The Proiezione has no FIRE: a flow anchored to it does not exist here, the recurring ones
  // change the saving while it is paid, the lumps land every year.
  const { resolved: resolvedFlows, excluded: excludedFlows, isLoading: isLoadingFlows } = useFireDatedFlows({ lockedAssetIds: lockedAssetIds });
  const planExpensesFromCashflow = (assumptions?.expenses?.origin ?? 'cashflow') === 'cashflow';
  const datedFlows = useMemo<DatedFlowsInput | undefined>(
    () => (resolvedFlows.length > 0 ? { resolved: resolvedFlows, planExpensesFromCashflow } : undefined),
    [resolvedFlows, planExpensesFromCashflow],
  );
  const assumptionsWithFlows = useMemo(() => (assumptions ? withFlowsDetail(assumptions, resolvedFlows, excludedFlows) : null), [assumptions, resolvedFlows, excludedFlows]);
  const targetSeed = assumptions?.weightSeeds?.targets ?? null;
  const holdingsSeed = assumptions?.weightSeeds?.holdings ?? null;
  const totalNetWorth = Math.max(0, capital?.total ?? 0);
  const liquidNetWorth = Math.max(0, capital?.liquid ?? 0);

  const currentYear = getItalyYear();
  const currentAge = settings?.userAge ?? null;
  const ctx = useMemo(() => ({ startCalendarYear: currentYear, currentAge }), [currentYear, currentAge]);

  // T6 (RN1–RN2, RN6): the Calcolatore's FIRE number year by year in today's euros, read from the saved plan's Base walk
  // (the same `WhatIfBaseline` as the What If and «Dopo il FIRE»; shared query keys, no extra read). Always walked to the
  // longest horizon: the series is a reading of the plan, so it does not change with the horizon typed here (RN5).
  const { baseline, isLoadingSettings: baselineSettingsLoading, isLoadingAssets: baselineAssetsLoading, isLoadingCashflow: baselineCashflowLoading, isLoadingFlows: baselineFlowsLoading } = useWhatIfBaseline();
  const baselineLoading = baselineSettingsLoading || baselineAssetsLoading || baselineCashflowLoading || baselineFlowsLoading;
  const fireSeries = useMemo(() => (baselineLoading ? null : resolveProjectionFireSeries(baseline, PROJECTION_MAX_YEARS)), [baselineLoading, baseline]);
  // The threshold is the FIRE number until a figure is typed (RN4); without a plan that runs there is no FIRE number.
  const [thresholdMode, setThresholdMode] = useState<'fire' | 'fixed'>('fire');

  // ─── The form (ephemeral) ────────────────────────────────────────────────────
  const [form, setForm] = useState<ProjectionForm | null>(null);
  const [weightsOrigin, setWeightsOrigin] = useState<WeightsOrigin>('targets');
  const onFormChange = useCallback((patch: Partial<ProjectionForm>) => {
    if (patch.weights) setWeightsOrigin('edited');
    // Typing in the threshold field makes it a figure of the user's; the «Numero FIRE» seed takes it back.
    if (patch.threshold !== undefined) setThresholdMode('fixed');
    setForm((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);
  const applySeed = useCallback((seed: typeof targetSeed, origin: WeightsOrigin) => {
    if (!seed) return;
    setWeightsOrigin(origin);
    setForm((prev) => (prev ? { ...prev, weights: monteCarloClassRecord((cls) => String(seed.weights[cls])) } : prev));
  }, []);

  // Seed the form ONCE, after the data has loaded: the capital K and the Cashflow's saving (the threshold is the FIRE number: no text to seed).
  // Deferred so the effect body itself sets no state (react-hooks/set-state-in-effect).
  const didSeedRef = useRef(false);
  useEffect(() => {
    if (didSeedRef.current || isLoadingAssets || isLoadingSettings || isLoadingCashflow || !assets || !assumptions) return;
    const timer = setTimeout(() => {
      didSeedRef.current = true;
      setWeightsOrigin(assumptions.weightsOrigin === 'targets' ? 'targets' : 'holdings');
      setForm({
        initialPortfolio: formatInputAmount(totalNetWorth),
        annualSavings: String(Math.round(cashflowData?.annualSavings ?? 0)),
        savingsYears: String(DEFAULT_PROJECTION_HORIZON),
        horizon: String(DEFAULT_PROJECTION_HORIZON),
        threshold: '',
        numberOfSimulations: String(DEFAULT_MONTE_CARLO_SIMULATIONS),
        weights: monteCarloClassRecord((cls) => String(assumptions.weights[cls])),
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [isLoadingAssets, isLoadingSettings, isLoadingCashflow, assets, assumptions, totalNetWorth, cashflowData]);

  // ─── What the run reads (numbers from the strings) ───────────────────────────
  const typed = useMemo(() => {
    if (!form) return null;
    const horizon = Math.min(PROJECTION_MAX_YEARS, Math.max(1, parseIntField(form.horizon, DEFAULT_PROJECTION_HORIZON)));
    return {
      initialPortfolio: Math.round(parseItalianNumber(form.initialPortfolio) ?? 0),
      annualSavings: Math.max(0, Math.round(parseFloatField(form.annualSavings))),
      savingsYears: Math.min(PROJECTION_MAX_YEARS, Math.max(0, parseIntField(form.savingsYears, 0))),
      horizon,
      simulations: Math.min(50000, Math.max(1000, parseIntField(form.numberOfSimulations, DEFAULT_MONTE_CARLO_SIMULATIONS))),
      weights: monteCarloClassRecord((cls) => parseFloatField(form.weights[cls])),
      threshold: parseItalianNumber(form.threshold),
    };
  }, [form]);

  const allocationSum = typed ? MONTE_CARLO_CLASSES.reduce((sum, cls) => sum + typed.weights[cls], 0) : 0;
  const totalState = resolveAllocationTotalState(allocationSum);
  const leverage = weightsLeverage(MONTE_CARLO_CLASSES.map((cls) => (typed ? typed.weights[cls] : 0)));
  const canRun = !!typed && typed.initialPortfolio > 0 && (totalState === 'plain' || totalState === 'leveraged');

  const currentInputs = useMemo<ProjectionRunInputs | null>(
    () =>
      typed
        ? {
            initialPortfolio: typed.initialPortfolio,
            annualSavings: typed.annualSavings,
            savingsYears: typed.savingsYears,
            simulations: typed.simulations,
            horizon: typed.horizon,
            years: resolveRunYears(typed.horizon),
            weights: typed.weights,
            scenarios,
            correlations: market.correlations,
            leverageSpread: market.leverageSpread,
            // RC3/RC4: the costs of the weights of THIS run, on the page's per-class costs.
            costRate: portfolioCost(typed.weights, assumptions?.costs).total,
            inflows: pensionInflows,
            datedFlows,
            // RQ6 (Q2): the Base draws each path's means from it; Bear and Bull are the RQ5 stress.
            uncertainty: marketUncertainty(market),
          }
        : null,
    [typed, scenarios, market, assumptions?.costs, pensionInflows, datedFlows],
  );

  // ─── The run: the three scenarios in one go ──────────────────────────────────
  // F12 (doc/simulazioni-worker/README.md): the run goes to the worker, and a run with the same inputs is read back
  // from the store — reopening the tab no longer blocks the page.
  const { lastRun, isRunning, run: runProjection } = useSimulationRun('projection', ownerId ?? null);
  const [tappeScenario, setTappeScenario] = useState<ScenarioKey>('base');

  // Auto-run once, when the seeded plan can run — the page opens answered.
  const didAutoRunRef = useRef(false);
  useEffect(() => {
    // The flows are part of the plan: the first run waits for the mortgage linked in Patrimonio to be read.
    if (didAutoRunRef.current || !currentInputs || !canRun || isLoadingFlows) return;
    didAutoRunRef.current = true;
    const timer = setTimeout(() => runProjection(currentInputs), 0);
    return () => clearTimeout(timer);
  }, [currentInputs, canRun, runProjection, isLoadingFlows]);

  const handleRun = useCallback(() => {
    if (currentInputs && canRun) runProjection(currentInputs);
  }, [currentInputs, canRun, runProjection]);

  // ─── The numbers (pure layer over the snapshots) ─────────────────────────────
  // Threshold and horizon are READINGS of the run (§ 11.6): they follow the typed values at once,
  // the horizon capped at the years the run kept.
  const typedThreshold = typed?.threshold && typed.threshold > 0 ? typed.threshold : null;
  const thresholdIsFireNumber = thresholdMode === 'fire' && fireSeries !== null;
  const threshold = useMemo<ProjectionThreshold>(
    () => (thresholdIsFireNumber && fireSeries ? { kind: 'fire', series: fireSeries } : typedThreshold !== null ? { kind: 'fixed', value: typedThreshold } : null),
    [thresholdIsFireNumber, fireSeries, typedThreshold],
  );
  const summary = useMemo(
    () => (lastRun && typed ? summarizeProjection(lastRun.data, { horizon: typed.horizon, threshold, startingCapital: lastRun.inputs.initialPortfolio, ctx }) : null),
    [lastRun, typed, threshold, ctx],
  );
  const useFireThreshold = useCallback(() => {
    setThresholdMode('fire');
    setForm((prev) => (prev ? { ...prev, threshold: '' } : prev));
  }, []);
  const stale = !!lastRun && !!currentInputs && haveProjectionInputsChanged(lastRun.inputs, currentInputs);
  const runLeverage = lastRun ? weightsLeverage(MONTE_CARLO_CLASSES.map((cls) => lastRun.inputs.weights[cls])) : 1;

  // ─── The words (pure layer) ───────────────────────────────────────────────────
  const runnable = !!typed && typed.initialPortfolio > 0;
  const verdict = useMemo(() => buildProjectionVerdict({ runnable, summary, thresholdIsFireNumber, leverage: runLeverage }), [runnable, summary, thresholdIsFireNumber, runLeverage]);

  const typedPlan = useMemo(
    () =>
      typed
        ? {
            initialPortfolio: typed.initialPortfolio,
            annualSavings: typed.annualSavings,
            savingsYears: typed.savingsYears,
            horizon: typed.horizon,
            simulations: typed.simulations,
            allocation: MONTE_CARLO_CLASSES.map((key) => ({ key, label: MONTE_CARLO_CLASS_NOUNS[key], pct: typed.weights[key] })).filter((entry) => entry.pct > 0),
          }
        : null,
    [typed],
  );

  // ─── The phone composition (2026-10-18) ──────────────────────────────────────
  // The rows exist only with a run shown (Parametri alone is open); the strip is the SHOWN run's
  // until «Prova» (The Stale-Run Rule: a stale form moves the Parametri aside, not the cells). The
  // median opens the Ventaglio that draws it, the probability Scenari, which carries it per scenario.
  const run = summary !== null && lastRun !== null;
  const sections = useMobileSections({ route: 'fire-simulations', tab: 'proiezione', sections: run ? PROJECTION_SECTIONS : NO_SECTIONS, rowsAtDesktop: PARAMETRI_AT_DESKTOP });
  // RU10 (D-RU28): a closed row under the verdict at every width, open by itself while the form is not the run's.
  const parametriCollapse = useStaleOpenCollapse(run ? sections.collapse(PROJECTION_SECTION_IDS.parametri) : undefined, stale);
  // At 768 the rows pair up (Ventaglio beside Scenari, Parametri on the whole row), in landscape the
  // index sits beside the verdict and Tappe (lib/utils/tabletComposition.ts). Without a run no stage.
  const stageRef = useTabletStage();
  const tablet = useTabletComposition({ sections, order: run ? PROJECTION_ORDER : [] });
  const { reveal: handleStripOpen } = sections;
  const strip = summary ? selectProjectionStrip(summary) : [];
  const rowAnswers = describeProjectionClosedAnswers({ summary, startValue: lastRun?.data.startValue ?? null });

  // ─── Loading: until the seeded plan has run once ─────────────────────────────
  const awaitingFirstRun = runnable && canRun && !lastRun;
  // A failed read comes BEFORE the wait: a plan built on a base that was never read is a number with nothing behind it.
  if (resolveSurfaceState({ loading: isLoadingAssets || isLoadingSettings || isLoadingAssumptions, failed: assetsError || settingsError || assumptionsError }) === 'failed') {
    return (
      <ErrorNotice
        className="max-w-[920px]"
        notice={describeReadFailure({
          consequence: 'Patrimonio e ipotesi non sono stati letti: la proiezione girerebbe su una base che non esiste.',
          untouched: 'Le ipotesi salvate non sono state toccate.',
        })}
      />
    );
  }

  if (isLoadingAssets || isLoadingSettings || isLoadingAssumptions || isLoadingCashflow || isLoadingFlows || !form || !typed || !typedPlan || awaitingFirstRun) {
    return <TileGridSkeleton cells={SKELETON_CELLS} />;
  }

  const base = summary?.scenarios.base;
  const savingsSource = cashflowData ? { year: cashflowData.referenceYear, annualized: cashflowData.isAnnualized } : null;
  const baseInflation = lastRun?.data.inflation.base ?? scenarios.base.inflationRate;
  // RN1/RN4: the FIRE number is a dashed SERIES that follows the plan, a typed figure a straight line.
  const thresholdKind = threshold === null ? 'none' : threshold.kind;
  const plotSeries = threshold?.kind === 'fire' ? { values: threshold.series, label: 'numero FIRE' } : undefined;
  const plotLine = threshold?.kind === 'fixed' ? { value: threshold.value, label: 'soglia' } : undefined;

  // ─── Render ──────────────────────────────────────────────────────────────────
  const parametri = (
    <ParametriTile
      collapse={parametriCollapse}
      asideWhenClosed={describeProjectionParametriClosedAside(stale)}
      reading={describeProjectionParametri(typedPlan)}
      aside={PROJECTION_PARAMETRI_ASIDE}
      form={form}
      onFormChange={onFormChange}
      allocationSum={allocationSum}
      weightsOrigin={weightsOrigin}
      leverage={leverage}
      hasTargets={targetSeed !== null}
      fromPortfolios={!!assumptions?.portfolioParts}
      onUseTargets={targetSeed ? () => applySeed(targetSeed, 'targets') : undefined}
      onImportHoldings={holdingsSeed ? () => applySeed(holdingsSeed, 'holdings') : undefined}
      totalNetWorth={totalNetWorth}
      liquidNetWorth={liquidNetWorth}
      savingsHint={describeSavingsSource(savingsSource)}
      thresholdHint={thresholdIsFireNumber ? PROJECTION_THRESHOLD_HINT_FIRE : typedThreshold !== null ? PROJECTION_THRESHOLD_HINT_FIXED : PROJECTION_THRESHOLD_HINT_EMPTY}
      thresholdIsFire={thresholdIsFireNumber}
      fireThresholdPlaceholder={fireSeries ? describeFireThresholdPlaceholder(fireSeries[0]) : null}
      onUseFireThreshold={useFireThreshold}
      marketDeclaration={describeMarketDeclaration(market, leverage)}
      capital={capital}
      flowsNote={describeSimulationFlowsRow({ count: resolvedFlows.length, excluded: excludedFlows, fireAnchored: resolvedFlows.filter((flow) => flow.anchor === 'fire').length, view: 'projection' })}
      onRun={handleRun}
      canRun={canRun}
      isRunning={isRunning}
      footer={
        lastRun
          ? describeProjectionFooter({ stale, simulations: lastRun.inputs.simulations })
          : [{ text: canRun ? 'Premi Prova per lanciare i tre scenari.' : 'Completa il piano: capitale maggiore di zero e allocazione tra 100% e 300%.' }]
      }
      stale={stale}
    />
  );

  // Without a run Parametri is the one tile: the grid of before, no stage, no rows.
  if (!run || !summary || !base || !lastRun) {
    return (
      <div className="space-y-4">
        <div className="pt-1 desktop:pt-4">
          <PageVerdict verdict={verdict} ariaLabel="Verdetto sulla proiezione" scope={<FireVerdictScope lockText={null} assumptions={assumptionsWithFlows} />} />
        </div>
        <div className={PLAIN_GRID_CLASS}>
          <div className={cn(TILE_CELL_CLASS, 'tablet:col-span-2 desktop:col-span-12')}>{parametri}</div>
        </div>
        <ProjectionDettaglio />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* The stage: the verdict over the grid; on a tablet in landscape the answer on the left
          (verdict and Tappe) and the index on the right (lib/utils/tabletComposition.ts). */}
      <div className={STAGE_WRAPPER_CLASS}>
      <div ref={stageRef} className={STAGE_CLASS}>
        <div data-stage="verdict" className={cn('pt-1 desktop:pt-4', VERDICT_CELL_CLASS)}>
          <PageVerdict
            verdict={verdict}
            ariaLabel="Verdetto sulla proiezione"
            strip={<VerdictStrip figures={strip} onOpen={handleStripOpen} eyebrows={sections.eyebrows} />}
            scope={<FireVerdictScope lockText={null} assumptions={assumptionsWithFlows} />}
            restCollapse={sections.collapse(VERDICT_REST_SECTION)}
          />
        </div>

        {/* ONE sequence, no `order-*` (The First-Screen Rule). Tablet: Tappe on two columns, the closed
            rows two by two at 768 (an open row on the whole grid row); in landscape the rows in the
            index beside the verdict and Tappe. */}
        <div className={COMPACT_GRID_WRAPPER_CLASS}>
        <div className={COMPACT_GRID_CLASS}>
          <div id={PROJECTION_SECTION_IDS.tappe} data-stage="lead" className={cn('scroll-mt-24', TILE_CELL_CLASS, leadCellClass(true), 'desktop:col-span-12')}>
            <TappeTile
              reading={describeTappe(summary.scenarios[tappeScenario].milestones)}
              rows={summary.scenarios[tappeScenario].milestones}
              scenario={tappeScenario}
              onScenarioChange={setTappeScenario}
              horizon={summary.horizon}
              hasThreshold={summary.threshold !== null}
              showRowThreshold={thresholdKind === 'fire'}
              footer={describeTappeFooter(thresholdKind, threshold?.kind === 'fixed' ? threshold.value : null)}
            />
          </div>

          <RowAnswers value={rowAnswers}>
          <div className={INDEX_CLASS}>
            <PageRest sections={sections} className={REST_CELL_CLASS} />

            <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(PROJECTION_SECTION_IDS.ventaglio), 'desktop:col-span-8')}>
              <VentaglioTile
                collapse={sections.collapse(PROJECTION_SECTION_IDS.ventaglio)}
                asideWhenClosed={PROJECTION_CLOSED_ASIDES[PROJECTION_SECTION_IDS.ventaglio]}
                reading={describeVentaglio(summary, lastRun.data.startValue)}
                aside={VENTAGLIO_ASIDE}
                p10={base.atHorizon.p10}
                p50={base.atHorizon.p50}
                p90={base.atHorizon.p90}
                horizonLabel={`${summary.horizon} ${summary.horizon === 1 ? 'anno' : 'anni'}`}
                chart={
                  <MonteCarloFanChart
                    floorAtZero
                    percentiles={base.series}
                    startCalendarYear={ctx.startCalendarYear}
                    unlockCalendarYear={null}
                    zeroLine={false}
                    referenceLine={plotLine}
                    referenceSeries={plotSeries}
                    markedCalendarYear={summary.endCalendarYear}
                    height="100%"
                    ariaLabel={`Ventaglio del portafoglio, scenario base, in euro di oggi: bande dei percentili 10–90 e 25–75 e mediana delle ${summary.simulations.toLocaleString('it-IT', { useGrouping: 'always' })} simulazioni fino al ${ctx.startCalendarYear + lastRun.data.years}.`}
                  />
                }
                footer={describeVentaglioFooter(baseInflation, thresholdKind, lastRun?.inputs.costRate ?? 0)}
              />
            </div>

            <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(PROJECTION_SECTION_IDS.scenari), 'desktop:col-span-4')}>
              <ScenariTile
                collapse={sections.collapse(PROJECTION_SECTION_IDS.scenari)}
                asideWhenClosed={PROJECTION_CLOSED_ASIDES[PROJECTION_SECTION_IDS.scenari]}
                reading={describeProjectionScenari(summary)}
                aside={PROJECTION_SCENARI_ASIDE}
                rows={SCENARIO_KEYS.map((key) => {
                  const figures = summary.scenarios[key].atHorizon;
                  return { key, label: projectionScenarioLabel(key), median: figures.p50, note: describeProjectionScenarioNote(figures, summary.threshold !== null), fillPct: figures.probabilityAtLeast };
                })}
                footer={projectionScenariFooter(thresholdKind)}
              />
            </div>

            <div className={cn(TILE_ROW_CELL_CLASS, tablet.cellClass(PROJECTION_SECTION_IDS.parametri), 'desktop:col-span-12 desktop:row-start-1')}>{parametri}</div>
          </div>
          </RowAnswers>
        </div>
        </div>
      </div>
      </div>

      <ProjectionDettaglio />
    </div>
  );
}
