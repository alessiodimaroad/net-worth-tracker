# Fork UI choices: the owner's calls vs upstream, and the Lime Frost theme

The single record of every UI decision the fork's owner made where the fork **diverges from upstream**
(GiuseppeDM98/net-worth-tracker) or where the **Lime Frost** colour theme sets its own rule. Read it before a merge
from upstream (to know which side to keep) and before touching a colour (to know whether the rule is fork-wide or
Lime Frost only). Token mechanics live in [temi.md](temi.md); the theme's charter with swatches and the page audit is
the artifact «Carta del tema Lime Frost». Dates are 2026.

Branch: `feat/ui-lime-frost-agentation` (theme + 50/30/20 + third upstream merge `79816d1` + the 2026-09-15 passes),
merged into `main` with PR #3; fourth upstream merge (#364–#378) on `merge/upstream-2026-09-21` (PR #9); fifth
(#379–#389) on `merge/upstream-2026-09-24`, over `origin/main`; sixth (#392–#393, transfer fee and mortgage principal —
no fork-side conflict in code) on `merge/upstream-2026-09-25`; seventh (#394–#395, the «Mutuo» tile on Patrimonio —
no fork-side conflict in code) on `merge/upstream-2026-09-25b`; eighth (#391, #398 perf dossier, #399 v10.0.0) on
`merge/upstream-2026-09-26`; ninth (#404 mobile dossier, #405/#406 — upstream's integration of the fork's #400, #401,
#403 with changes, PERF-00 from #402, Divisione's common income) on `merge/upstream-2026-09-27`; tenth, stage T1 (#407–#408, PERF-00, to `0c96b3bd`) on `claude/impl-t1-upstream-esposizione-5qu0x8`; stage T2 (#409–#422, PERF-01…06, to `a19a9fca`) on `claude/impl-t2-upstream-cache-j3ahvz`; stage T3 (#423–#443, PERF-07…14, to `22020f2b`) on `claude/impl-t3-upstream-compiler-boumzw`; stage T5 (#447–#470, MOB-01…09, to `a66f822f`) on `merge/upstream-2026-10-17-t5`; eleventh, R11-T1 (#471–#476, to `9a5b318e`) on `merge/upstream-r11-nfwhke`.

---

## 1. Where the fork keeps its own side against upstream

Keep these on every merge; each one conflicted, or will conflict, with an upstream commit.

| Area | Upstream | Fork (owner's call) | Files |
|---|---|---|---|
| **Goal quotas in quote and the debts (R11-T1, 2026-10-18)** | A goal's quota is a percent OR units (`assignmentFraction`); in Allocazione a loan follows what it finances (`resolveAllocationRoleWithin`), every class net of its debts | Taken whole, with the fork's readers on the fraction: `resolveGoalFlows` reads `context.assetFraction` (built with `assignmentFractionOf`, never clamped), the user's words say «traguardo/traguardi» (D-AL5); the optimizer, the model portfolio, FIRE, Monte Carlo and Esposizione keep the loans OUT (`resolveAllocationRole` → `excluded`, T4), and the model tile says it (`describeModelDebtNote`); `lib/utils/exposureRequests.ts` stays deleted (D-UP1) | `lib/utils/{datedFlows,goalMath,weightOptimizerNarrative}.ts`, `components/goals/AssetAssignmentDialog.tsx`, `components/allocation/tiles/PortafoglioModelloTile.tsx` |
| **Intestatari with one household member (2026-10-20)** | The tile (Panoramica, Patrimonio), the form's «Intestatari» block, the Strumenti filter and the «di Marco» sub-line appear as soon as a held asset names a member — the Previdenza fund's member included | Only with **two or more** members in Impostazioni › Famiglia (`isOwnershipEnabled`): one member splits nothing («il 91% è di Giorgio, il resto in comune» on a household of one). The stored quotas stay and come back with a second member; overview source version 24 → 25 | `lib/utils/assetOwnership.ts`, `components/assets/{AssetDialog,StrumentiTile}.tsx`, `lib/services/dashboardOverviewConstants.ts` |
| **Mobile and tablet composition (T5, 2026-10-17)** | Every page below `desktop:` is verdict · axis · strip · THE tile · closed rows, with the icon rail on a tablet in landscape | Taken whole on the shared pages. The fork's own surfaces stay as plain grids (D-UP4; Accumulo has been composed since 2026-10-18, doc/guide/accumulo.md § Composizione mobile): Proiezione, «Il mio piano», Simulazioni, and in the FIRE tabs Età obiettivo, Sensibilità and Spesa sostenibile as plain tiles after the stage; the Monte Carlo «Mediana» cell scrolls to THE tile (no Distribuzione row). The Evoluzione chip keeps the fork's `w-fit` + `w-0 min-w-full` caption (owner, 2026-09-15; `evoluzioneTileChips.test.ts` is adapted). On a merge keep the fork's tab bodies and take upstream's primitives | `lib/hooks/{useMobileSections,useTabletComposition,useTabletStage}.ts`, `lib/utils/{mobileSections,tabletComposition,verdictStrip}.ts`, `components/ui/{row-answers,verdict-strip,page-rest}.tsx`, `components/fire-simulations/*Tab.tsx`, doc/allineamento-upstream/README.md § 10 |
| **Storico scrub** | Retired 09-13 (`5e6e3c6`): a hover reads only the chart it is on | **Restored 09-15**: the month under the pointer drives Evoluzione's head, Composizione, Valore per strumento and the Driver slot. The milestone confetti stays retired | `lib/utils/storicoScrub.ts`, `components/history/tiles/{Evoluzione,Composizione,Driver}Tile.tsx`, `app/dashboard/history/page.tsx`, `lib/utils/historyComposition.ts`. 09-21: re-applied over upstream's two-column grid and its ledger Driver (three bars: savings, market, tax) |
| **Default colour theme and Graphite (2026-11-02)** | A reader who never chose a theme gets `:root` (zinc) | The fork's default is **Lime Frost** (`DEFAULT_COLOR_THEME`; `:root` stays upstream's, `BASE_COLOR_THEME`), plus the owner's own zinc clone **Graphite** (§ 2b). Never upstream | `lib/constants/colorTheme.ts`, `contexts/ColorThemeContext.tsx`, `lib/utils/themeColor.ts`, `app/globals.css`, `components/settings/tabs/AspettoTab.tsx` |
| **Current month in monthly bar charts** | A 1px foreground outline around the month's bars | A faint column behind the slot + the month name in a pill (`CurrentSlotBand`, `CURRENT_SLOT_LABEL_CLASS`), in every monthly bar chart: Tracciamento, Budget, Analisi, Risparmio nel tempo, Dividendi, Storico Driver, Hall of Fame | `components/ui/chart-hover.tsx` + the seven charts |
| **FIRE hypotheses** | Calcolatore, Coast and What If run on three hand-typed rates per scenario (`fireProjectionScenarios`, Parametri › Scenari), the real return is a subtraction | The scenarios are the target portfolio's compound return on Impostazioni › Simulazioni (`resolveFireAssumptions`), real return by Fisher, the «Ipotesi usate» line in four tabs; Parametri › Scenari only declares them (2026-10-03, L1). **L2**: ONE capital `K` (crypto and real estate declared out; **K1, 2026-10-04: the capital is the PORTFOLIO — `tradable`/`frozen` instruments, Liquidità up to its target — plus the cash outside it beyond the emergency fund `fireEmergencyFund` (EF1, 2026-10-05; the share `fireCashToInvestPct` survives only as the RE5 conversion), `lib/utils/fireCapital.ts`, `weightsForFireCapital`; Monte Carlo and Proiezione read it from the page; to merge upstream's `monteCarloWeights.ts` keep the new function beside `seedWeightsFromTargets`**), ONE expense (`plannedAnnualExpenses` typed in Parametri, else the Cashflow), the saving indexed to inflation; Coast's «spese personalizzate» and the residence switch of the Calcolatore are gone (L3 follows) | `lib/utils/{fireAssumptions,fireAssumptionsNarrative,realReturn}.ts`, `lib/hooks/useFireAssumptions.ts`, `components/fire-simulations/{FireAssumptionsRow,FireParametri,FireCalculatorTab,CoastFireTab,WhatIfAnalysisTab,MonteCarloTab}.tsx`, `lib/services/{fireService,whatIfService,monteCarloService}.ts` |
| **FIRE › Proiezione** | Five FIRE tabs; the Ventaglio of the Calcolatore says WHEN FIRE is reached, nothing says what the portfolio may be worth at 20, 30 or 50 years | A sixth tab: percentiles and probabilities of the capital at N years in today's euros, three scenarios, threshold = FIRE number, leverage (2026-10-04, T4; `doc/montecarlo/README.md` § 11) | `components/fire-simulations/ProjectionTab.tsx`, `components/projection/*`, `components/monte-carlo/WeightsFields.tsx`, `lib/utils/{projectionSummary,projectionNarrative,valueHistogram}.ts`, `lib/services/monteCarloService.ts`, `app/dashboard/fire-simulations/page.tsx` |
| **FIRE recurring costs** | Every FIRE rate is gross of TER and stamp duty (the app knows both, only Panoramica › Costi reads them) | Net, one reading: `lib/utils/fireCosts.ts` (RC1–RC5), the cost taken off after the return in `portfolioReturn` / `portfolioCompoundReturn` (optional parameter, absent = gross), the «Ipotesi usate» line says it; Proiezione V8 changed | doc/fire-ipotesi/README.md § 9, `lib/utils/{fireCosts,fireAssumptions,monteCarloDraw}.ts`, `lib/services/monteCarloService.ts` |
| **FIRE › Dopo il FIRE** | The Monte Carlo tab simulates «I stop today» in nominal euros, beside a Calcolatore that says «FIRE in 2031», with the Distribuzione tile before the answer | Renamed «Dopo il FIRE» (the method keeps its name); starts at the Calcolatore's FIRE year on the saved plan with the Base capital of that year in today's euros (`startYear`, `lib/utils/fireStart.ts`, `runBaselineProjection`), selector «Al FIRE · Oggi» in Parametri; every figure in today's euros; Distribuzione gone; grid Spesa sostenibile · Probabilità + Scenari · Parametri (T5, 2026-10-05). On a merge keep the fork's `MonteCarloTab.tsx`, `monteCarloSummary.ts`, `monteCarloNarrative.ts` and `ledgerSchedule` | `lib/services/{monteCarloService,whatIfService,fireService}.ts`, `lib/utils/{fireStart,monteCarloSummary,monteCarloNarrative}.ts`, `components/fire-simulations/MonteCarloTab.tsx`, `components/monte-carlo/*`, doc/montecarlo/README.md § 12 |
| **FIRE › Spesa sostenibile** | The Monte Carlo says «with this withdrawal, N in 100 hold» and nothing inverts it | A sixth tile (80 / 90 / 95% × Bear, Base, Bull) and a verdict sentence: the withdrawal that keeps the plan at 90%, replayed on the run's own factors (`keepFactors`, `countSuccesses`, `lib/utils/sustainableWithdrawal.ts`); the engine split `drawPathFactors` / `runWithdrawalLedger` is the merge-conflict surface in `monteCarloService.ts` | `lib/services/monteCarloService.ts`, `lib/utils/{sustainableWithdrawal,monteCarloNarrative}.ts`, `components/monte-carlo/tiles/SpesaSostenibileTile.tsx`, `components/fire-simulations/MonteCarloTab.tsx` |
| **FIRE › Flussi nel tempo** | Time is flat: constant spending forever, savings indexed, no event after year 0, no income after FIRE except the state pensions | ONE model of dated flows (`fireDatedFlows`): recurring expense/income and lumps, anchored to a year, an age or the FIRE year, the mortgage LINKED to Patrimonio; the requirement is the base figure plus the flows' present value (never an extended backward walk), the walk, Coast and the Base di calcolo row read them (F1), the Ventaglio, Monte Carlo (with Spesa sostenibile) and Proiezione too (F2), and the What If takes a «Quando» year for its event (F3: a later event is dated flows on the «dopo» side) | `lib/utils/{datedFlows,datedFlowValidation,datedFlowsNarrative,mortgageSummary}.ts`, `lib/hooks/useFireDatedFlows.ts`, `components/fire-simulations/{FireDatedFlowsSection,DatedFlowDialog}.tsx`, `lib/services/{fireService,monteCarloService,whatIfService}.ts` |
| **FIRE › Obiettivi nel FIRE** | An Obiettivo and the FIRE plan live apart: «comprare casa nel 2029» never moves the FIRE year | The switch «Alla scadenza lo spendo» (`countsInFire`) makes the goal a fixed lump out of the dated flows, net of what already sits outside the capital (O1: RO1); the Traiettoria says «Con questa spesa il FIRE è nel 2035 invece che nel 2034» for every dated goal (RO2) | `lib/utils/{goalFire,datedFlows,goalDate}.ts`, `lib/hooks/{useWhatIfBaseline,useFireDatedFlows}.ts`, `components/goals/tiles/TraiettoriaTile.tsx` |
| **FIRE › Obiettivi con incertezza** | The Traiettoria of a goal is one curve without risk: «in rotta» or «in ritardo», never «con che probabilità» | A monthly lognormal simulation of the goal's portfolio on the Base scenario: the probability of arriving, the 10°–90° band, the contribution for 9 cases in 10, the arrival months without a deadline; the verdict stays deterministic (O2: RO3–RO7); the projections compound at the equivalent monthly rate | `lib/utils/{goalUncertainty,goalTrajectory}.ts`, `components/goals/{GoalProjectionChart,tiles/TraiettoriaTile,tiles/ObiettiviTile}.tsx` |
| **FIRE › Età obiettivo** | The Calcolatore says WHEN FIRE arrives, never what it takes to stop at a chosen age; the SWR is the conventional 4% | A third-row tile (saving the Base needs, saving for 9 paths in 10, plan expenses today's saving allows) on the Calcolatore's own walk, the target age shared with Coast (`coastFireRetirementAge`, also typed in Parametri), and a «SWR personale» line with «Usa» (pure plan, Base, 90%): proposed, never imposed | `lib/utils/{fireTargetAge,sustainableWithdrawal}.ts`, `components/fire-simulations/tiles/EtaObiettivoTile.tsx`, `FireCalculatorTab.tsx`, `FireParametri.tsx` |
| **Truncated labels** | `truncate` on ranked rows, feed titles, Strumenti names, Piano rows (09-24: Hall of Fame's record rows and Note periods stopped cutting too — `min-w-`, `whitespace-nowrap`) | **Never cut**: two-line clamp (`line-clamp-2 break-words`); on a phone a ranked row's caption drops under the name. Hall of Fame: upstream's own fix taken on 09-24 (the fork's `w-[108px]` retired); the Note tile's ranking names wrap instead of upstream's `truncate` | `components/ui/{ranked-rows,composition-list}.tsx`, `components/hall-of-fame/tiles/NoteTile.tsx`, `components/cashflow/CompactExpenseRow.tsx`, `components/assets/AssetRow.tsx`, `components/allocation/{PlanRow,InstrumentTradeList,tiles/PianoTile}.tsx` |
| **Analisi Flusso** | Since 09-27 (#405, the fork's #400/#401 reviewed): «Per ruolo» / «Per tipo» on a `SegmentedPill size="sm"` (AR3), the CLASSIC Sankey from 640px, a share bar + rows below it; role categories in derived shades, sources and Budget in the type view's colours | Upstream's pure layer, words, `AsideToggle` and phone views TAKEN (09-27, ninth merge). Kept: the **thin** Sankey in every compact desktop view (the five-column subcategory layer stays classic); the **«Altre» grouping** (`DESKTOP_GROUPING`, 3 sources / 4 categories a branch, after upstream's `trimToTotal`); a role's categories **flat** in its colour; sources and Budget on `--role-income`/`--role-budget`; the type view on `--type-flow-*` when the theme names them (desktop and the phone bar). Owner, 09-27: «noi la versione snella, upstream quella più grossa originale». The owner's tour on the mirror (09-27): thin chart, «Altre», flat role colours OK; the `AsideToggle` accepted (it looks like the old twin toggles; one Tab stop, arrows). Details: doc/guide/cashflow-analisi.md, the «Fork» item | `components/cashflow/{CashflowSankeyChart,analisi/tiles/FlussoTile,analisi/SpendingTypesMobileFlow}.tsx`, `lib/utils/cashflowSankey.ts` |
| **Category badge colours in Impostazioni** | Since 09-27: the role's colour with the roles on, income `--positive`, a transfer its saved hue | Upstream's `categoryRoleColor` (in `spendingRoles.ts` since the ninth merge; the fork's copy in `categoryIconStyle.ts` retired), income on **`--flow-in`** (a type marker, as the type map) | `lib/utils/spendingRoles.ts` (`categoryRoleColor`), `app/dashboard/settings/page.tsx` |
| **Deletes** | Upstream's armed delete, `outline` + red text | Upstream's armed flow kept, on the fork's `outlineDestructive` variant; Previdenza's bins appear on row hover on desktop | `components/assets/{AssetRow,CashAccountDialog}.tsx`, `components/pension/tiles/VersamentiTile.tsx`, `components/ui/button.tsx` |
| **Monte Carlo engine** | Four classes (Azioni, Obbligazioni, Immobili, Materie prime), a normal draw on an arithmetic mean, scenarios edited inside the Monte Carlo tab (`monteCarloScenarios`), cash and crypto outside | Since 2026-10-03 (epic `epic-montecarlo`, T1): seven classes (Azioni, Obbligazioni, Oro, Materie prime, Liquidità, Trend, Carry), a lognormal draw on CAGR + volatility, assumptions saved in Impostazioni › Simulazioni (`monteCarloMarket`) and DECLARED in the Parametri tile; crypto and real estate outside the capital. T2 (2026-10-03) adds one correlation matrix of 21 pairs (`monteCarloMarket.correlations`, tile «Correlazioni», corrected on Save), T3 (2026-10-03) adds leverage: weights above 100% (seeded from the Allocazione targets or the notional held) financed at the drawn Liquidità return plus `leverageSpread`, a seeded tab, ruin by leverage counted apart and the Base run again without leverage. On a merge keep the fork's `monteCarloService.ts` draw, `MonteCarloTab.tsx` and `ParametriTile.tsx`; upstream's `monteCarloScenarios` stays in the type and is only read to migrate | `lib/utils/{monteCarloDraw,monteCarloMarket,monteCarloMarketValidation,monteCarloParams,monteCarloWeights,correlationMatrix}.ts`, `lib/constants/{monteCarloClasses,monteCarloMarketDefaults}.ts`, `components/settings/{MonteCarloMarketTile,MonteCarloCorrelationsTile}.tsx`, doc/montecarlo/README.md |
| **Obiettivi → Traguardi / Criteri del modello** (AL19, 10-16) | «Obiettivi» in FIRE (scheda, tile, verdetti, modali, interruttore in Impostazioni «FIRE e traguardi», Panoramica) and in Allocazione › Accumulo (the optimizer's objectives) | FIRE's goals are **«Traguardi»**, the optimizer's objectives **«Criteri del modello»**; the Allocazione header says «target dai traguardi». Identifiers, saved fields and `?obiettivi=1` unchanged. A surface rename of upstream's words: on a merge keep the fork's strings | `lib/utils/{goalsNarrative,weightOptimizerNarrative,settingsNarrative,allocazioneNarrative,datedFlowsNarrative,fireAssumptionsNarrative,firePlan,overviewNarrative}.ts`, `components/goals/*`, `components/fire-simulations/GoalBasedInvestingTab.tsx`, `app/dashboard/{settings,fire-simulations}/page.tsx` |
| **Coperto dal cambio in EUR** (AL20, 10-16) | AssetDialog (ETF), `Asset.currencyHedge`, Esposizione › Valute, Impostazioni › Simulazioni › Copertura del cambio | A per-instrument flag the owner ticks: Valute reads the instrument as 100% EUR (it beats the curated row) and Simulazioni proposes the class's hedge switch when most of it is held hedged. Upstream has neither the field nor the proposal: on a merge keep the field in the form, the service's `deleteField` and the resolver's `withCurrencyHedge` | `types/assets.ts`, `components/assets/AssetDialog.tsx`, `lib/services/assetService.ts`, `lib/server/exposure/profileResolver.ts`, `lib/server/portfolioExposureService.ts`, `lib/utils/monteCarloHedgeShare.ts`, `components/settings/MonteCarloMarketTile.tsx` |
| **Piano with an active PAC** (AL17, 10-16) | The Piano (Ribilancia · Versa · Preleva) never knows the accumulation plan | A line above the moves says what the PAC buys this month and that the Piano ignores it (and which group member the plan buys instead); the three engines are untouched | `components/allocation/tiles/PianoTile.tsx` (`pacNote`), `app/dashboard/allocation/page.tsx`, `lib/utils/allocazione{Summary,Narrative}.ts` |
| **Allocazione tabs** | Allocazione is one page of tiles | 10-07 (A1): **two tabs** — «Bilanciamento» (upstream's page without the fork's two tiles) and «Accumulo» (`?tab=accumulo`: verdict, Questo mese, Classi del piano, Portafoglio modello (A2, ex Composizione ideale), Obiettivi); the objectives moved from Impostazioni to the Accumulo tab (Impostazioni keeps a read-only summary). One more seam per merge, on purpose | `app/dashboard/allocation/page.tsx`, `components/allocation/AccumuloTab.tsx` |
| **Allocazione grid** | 09-21: two columns at natural height (Bilanciamento + Per classe \| Piano), then Esposizione and Previdenza as full-width rows | 09-25: **two independent stacks, no full-width row** — Bilanciamento, Per classe, Accumulo \| Piano, Composizione ideale, Esposizione, Previdenza. The Piano's height swings with the mode and the instruments (381–1159px on the owner's account), and a full-width row under two columns left a 250–580px hole; in stacks only the page's bottom edge moves. Accumulo's and Previdenza's inner columns are container queries | `app/dashboard/allocation/page.tsx`, `components/allocation/tiles/{QuestoMeseTile,ClassiDelPianoTile,PrevidenzaTile}.tsx`, `e2e/allocation.spec.ts` |
| **Liquidità (Patrimonio)** | «Mostra tutti» expanding the tile | Fixed-height list (5.5 rows as the scroll cue), flat divided rows | `components/assets/tiles/LiquiditaTile.tsx` |
| **Type colour map** | One map, income dot/badge `bg-positive`, series on `--chart-2`/`--chart-1`; 09-27 adds `EXPENSE_TYPE_COLOR_VAR` (income `--positive`) | Same single map, reading the role tokens `--flow-in`/`--flow-out` (defaults = upstream's slots), income dot/badge AND `EXPENSE_TYPE_COLOR_VAR.income` on `--flow-in` (a type marker, not a verdict) | `lib/constants/expenseTypeColors.ts` |
| **FIRE scenario colours** | Slots `--chart-5/1/2` per scenario; 09-24: the three histograms (`HistogramBars`) on `--chart-1`, Coast/FIRE target lines neutral | The same slots through `SCENARIO_COLOR` (`--scenario-bear/base/bull`, `:root` defaults = upstream's slots); `HistogramBars` on `--scenario-base`; the Dettaglio's income/spending lines on `--flow-in`/`--flow-out` | `lib/constants/scenarioColors.ts`, `components/fire-simulations/*`, `components/ui/histogram-bars.tsx` |
| **Storico and Rendimenti series** | 09-20: one word, one colour per page on the chart slots — market/portfolio `--chart-1`, savings `--chart-2`, invested base the neutral ink | The same pairing on the **role tokens**: market/portfolio `--hero-series`, savings `--flow-in`, a losing market `--sign-chart-loss`, capital `--capital-networth`/`--capital-invested` (09-21: their `:root` defaults moved to upstream's new pair, `--chart-1` / `--muted-foreground`), heatmap on `--sign-chart-gain/loss`, Sharpe `--sharpe-series` | `components/history/{tiles/DriverTile,StoricoDettaglio}.tsx`, `components/dashboard/LaborMetricsChart.tsx`, `components/performance/*` |
| **COMPRA / VENDI / OK** | 09-21: the clamp finally runs (`lib/utils/actionColor.ts`, AA-tested on the chart slots) | Upstream's clamp, reading the role tokens `--trade-buy/sell/ok` and also parsing `#hex` (served form of an in-gamut colour). The contrast test does not read `--trade-*` | `lib/hooks/useActionColors.ts`, `lib/utils/actionColor.ts` |
| **Esposizione reading** | 09-21: the clause of the open view first (three views) | Same rule on the fork's five views: Valuta opens on the currency contrast, Geografia keeps holding-first | `lib/utils/allocazioneNarrative.ts` (`describeExposure`) |
| **Esposizione engine (coming)** | 09-27: `doc/perf/PERF-00` — upstream will write the new Esposizione itself from #402 (three views, Yahoo only, ONE shared cache per ticker holding only Yahoo's answers, euros weighed in the browser at each opening, `exposure-cache/{userId}` retired, bonds named in the coverage line, owner-scoped route) | **The fork keeps its FIVE views** (Titoli · Settori · Geografia · Valuta · Emittenti), the curated tables (`instrumentProfiles.ts`, `geoAreas.ts`), `exposure:refresh`/`exposure:report` and what the optimizer's geography reads. When PERF-00 lands, the realignment takes its mechanism only where it does not lose a view or a curated profile — expect `portfolioExposureService.ts`, `types/exposure.ts`, `exposureEngine.ts` and the tile to conflict. **10-17 (D-UP1, `doc/allineamento-upstream/README.md`)**: PERF-00 landed upstream; at the tenth realignment the fork keeps its engine, route and service WHOLE and takes only what lies outside the pipeline. **T1 done (10-17)**: kept the fork's `exposureEngine`, `yahooSource`, `instrument-profiles` route (with `assetIds`), `/api/portfolio/exposure`, `portfolioExposureService`, `types/exposure`, tile, hook, summary/narrative, `exposure-cache` rule, README/SETUP/AGENTS paragraphs on the exposure; dropped upstream's `instrumentProfileService`, `exposureRequests`, their tests/fixtures/seed and `exposureSectors.ts` (nothing in the fork reads it); taken `RankedRows`' `remainders` prop (the tile passes `[remainder]`) and the other tiles' use of it | `lib/server/portfolioExposureService.ts`, `lib/server/exposure/*`, `lib/utils/exposureEngine.ts`, `types/exposure.ts` |
| **Cache key** | `v8` | `v8-fork` — always `v{n}-fork` | `lib/services/performanceService.ts` |
| **Money-in / money-out colours in the lazy cashflow charts** | `AndamentoStoricoCharts`, `ConfrontoAnnualeCharts`, `SavingsRateLineChart` colour bars and lines from `useChartColors()` slots | The same three files take `--flow-in` / `--flow-out` (and the neutral baseline year): the PERF-04 split moved the chart bodies out of the sections, so the fork's tokens live in the new files and the sections pass no `colors` for them | `components/cashflow/{AndamentoStoricoCharts,ConfrontoAnnualeCharts,SavingsRateLineChart}.tsx` |
| **Shared hooks and keys for the fork's FIRE and Accumulo readers** | Pages read through `useAssets` / `useSettings` / `useGoalData` and the expenses by window | Every fork hook sits on the same keys (`useFireSettings`, `useFirePlanDraft`, `useFireAssumptions`, `useFireDatedFlows`, `useWhatIfBaseline`, the FIRE tabs, `ObiettiviDialog`); the Cashflow's yearly figures are `useAnnualCashflow` (the recent expenses window, in memory); `accumulationPlans` and `modelPortfolio` keep their own keys and are NOT persisted. `lime-frost` is in `COLOR_THEMES` | `lib/hooks/useAnnualCashflow.ts`, `lib/constants/colorTheme.ts`, `lib/query/queryKeys.ts` |
| **Solo-fork features** (older) | absent | Esposizione a cinque viste, leveraged ETF + Trend/Carry, CSV import, ticker alias, first-trade guard | see CLAUDE.md |
| **Impostazioni › Simulazioni** | Six controlled views over one reducer draft (`settingsDraft`); no market assumptions, no IRPEF brackets | A SEVENTH view with its own slice (market draft, brackets, R5 corrections); a clean «Salva» CARRIES `monteCarloMarket`, `fireDatedFlows`, `fireEmergencyFund`, `idealAllocation` through from the document read just before, and never writes `userAge` | `lib/utils/settingsDraft.ts`, `components/settings/tabs/SimulazioniTab.tsx`, `__tests__/{settingsDraft,settingsRoundTrip}.test.ts` |

Accepted from upstream as is: the light chart palette re-pitch, `RankedRows` 42% label column and share column that
yields under 250px, `SegmentedPill` 70% inactive label and scroll, Budget's booked-vs-scheduled split, the Sankey's
neutral labels and aria name, cost figures neutral **by default**.

## 2. Lime Frost light — the owner's rules

The theme is scoped: every choice below is a token whose `:root` default keeps the other themes as they were
(R10), and Lime Frost dark resets it. **Only Lime Frost light carries these rules today.**

**Ground and interaction.** Flat green ground (L 0.955, hue 133); white tiles; slate text. Lime is the fill of the
page's main action with a slate label; a pressed toggle is light green, a chosen option white; ghost icons hover in
ice — **except a bin, which hovers red** (`--ghost-destructive-hover`).

**Data vocabulary (cold).** Net worth ice 228 (`--hero-series`) everywhere a series is the portfolio or a part of it;
income green 138 (`--flow-in`), spending ice 232 (`--flow-out`) in every bar, column and line; frost lavender 295 for
secondary series, VENDI and the bear scenario; capital, benchmarks and 60/40 neutral. Chart slots (`--chart-N`)
mean **asset classes only**; Liquidità's slot is a neutral ice grey, **L 0.55** since 09-25 (at 0.64 it sat ΔE00
11.7–13.4 from Trend Following, Azioni and Immobili; now 17.3 from the nearest slot, 4.8:1 on white). The light block
is held to `chartPaletteDistinctness.test.ts` (`LIGHT_ONLY_THEMES`); `--chart-9` (hue 40) reviewed there, 19.1 from
Criptovalute.

**Sign = judgement only.** Green/red for deltas, deficits, overruns, gains and losses — never for a type. Income and
spending **figures** are ink with a series dot; only the savings (and its rate) take the sign. Owner, 09-15: **keep
this in Lime Frost only for now** (it was briefly decided for all themes, then scoped back). **Confirmed 09-25**
(roadmap step 4): the sign rule and the amber below stay Lime Frost only — the other twelve blocks keep upstream's
defaults, so a realignment never conflicts on them. **Feed exception (11-02)**: on a movement row (feed, table, Analisi's Focus) an incoming amount
wears the green «+» (`--feed-income-figure: var(--positive)`), an outgoing one stays ink — never red. A reached goal
was already green in every theme (`--positive`).

**Amber = costs and estimates.** The annual cost (Panoramica), the estimated tax (Sintesi) and the estimated IRPEF
saving (Previdenza) are amber (`--cost-figure`, `--estimate-figure`); amber otherwise stays for warnings and
thresholds. (This reverses the slate of 09-14.)

**Bars and tracks.** No near-black bar anywhere: progress tracks in mid slate (`--progress-fill`); a doubling's
track **warms toward the finish**, pale ice → net-worth ice (`--milestone-far/near`). Allocazione's Per classe rows
wear **their class colour**; Esposizione's look-through rows are neutral ice. Sign charts (savings per month, the
returns heatmap, the Driver's losing market) keep the sign but **lighter** (`--sign-chart-gain/loss`).

**Categories.** Icons in the feed and the table are neutral (no saved hues). The 50/30/20 triad: Necessità ice 232,
Desideri lavender 295, Risparmi green-teal 175, Da classificare Liquidità's grey, deficit the sign red. The Sankey's
«Per tipo» view uses the same register (`--type-flow-*`): income green, spending ice (one type since D-CF42), debt muted
amber, categories flat in their type colour.

**Measured floors (R9).** Text ≥ 4.5:1 on tile and ground; series ≥ 3:1 on white; tile vs ground ≥ 1.1:1
(`limeFrostTheme.test.ts`).

## 2b. Graphite — the owner's own zinc (2026-11-02)

Lime Frost's rules on zinc's palette, never Lime Frost's hues: greys and ink for structure and the action; ONE blue
(255) for net worth, income, progress, COMPRA and the three scenarios; ONE green (155–158, also the gain sign) for what
is kept or grows (Risparmi, gain bars, Switch on, a reached goal, the feed's «+»); red only for a negative judgement;
no amber (the owner dislikes it here) and no «stima» label — costs ink, estimates muted grey; radius 1rem and the quiet
scrollbar. Token detail in [temi.md](temi.md) § Graphite; floors in `__tests__/graphiteTheme.test.ts`.

## 3. Open — TODO

**Roadmap** (agreed with the owner on 2026-09-22, reviewed on 2026-09-24 after the fifth upstream merge #379–#389).
One session per step; each step's detailed items are in the list below.

*The branch rule (non-negotiable)*: every PR to upstream is a branch cut from `upstream/main` carrying ONLY its topic
(cherry-pick or rewrite), never from the fork's main, which holds Lime Frost, the scrub and the fork's UI choices.
Lime Frost never reaches an upstream PR; at most its logic (role tokens with neutral `:root` defaults) goes to an
issue. Fork PRs merge with a merge commit, never squash (it keeps upstream's history).

1. **Upstream PR A — the Piano on a leveraged portfolio** — **CLOSED 2026-09-26**: upstream merged #391 on 09-26
   (`b0ff856e`, released in v10.0.0 by #399); the fork took it in the eighth realignment
   (`merge/upstream-2026-09-26`) with no conflict, the commit being the same. The history: (the item «Piano on a
   leveraged portfolio» below). First
   because it fills a gap upstream has too; still untouched upstream on 09-24. **09-24 night: opened as upstream
   draft #391** (branch `fix/leveraged-plan`, one commit on `upstream/develop`). The owner's calls: a composite order
   split by composition across its classes, a same-class swap as two moves, the first-trade guard NOT bundled (its own
   PR), and the fork WAITS for upstream's merge — at that realignment `InstrumentTradeList.tsx` conflicts (deleted
   upstream, modified here): take the deletion, and bring «Mostra tutte» to the tree only if the Piano grows too tall.
   **09-25: the owner pulled it into the fork before upstream's merge** — merged (not cherry-picked) into
   `feat/allocazione-pac-composizione-ui`, so upstream's own merge will find the same commit `9486aa7f`. The deletion
   taken; «Mostra tutte» NOT restored (owner: full height — in two stacks a tall Piano leaves no hole); the fork's
   `line-clamp-2` kept on `MoveRow`. The Ribilancia is 1159px on the owner's account.
2. **Fork UI** (fork branch → fork main) — **DONE 2026-09-25**, every item closed or archived. **09-25**: the owner chose to open it with Allocazione's Accumulo and
   Composizione ideale (done 09-25), the other items in later sessions: staggered tiles (**closed 09-25**, owner: it
   meant Allocazione only, solved by the two stacks); Accumulo and Composizione ideale; ~~Esposizione pie/donut~~
   (**archived 09-25**, owner: in the two stacks Esposizione no longer has a full row, so there is no room for it);
   Flusso «Per tipo» on a phone, designed upstream-neutral (PR B needs it) — **done 09-25** (branch
   `feat/flusso-per-tipo-mobile`). **Added 09-24**: the FIRE page in Lime Frost — the Distribuzione histograms
   (`HistogramBars` on `--scenario-base`), the Coast pace line, the scenario colours on the new tiles — **done 09-25**
   (owner: the page already reads coherent in Lime Frost; the § 1 row «FIRE scenario colours» is the state, no change).
3. **Upstream PR B — 50/30/20 roles** (issue first): `spendingRoles.ts`, the category field + dialog + settings
   (the five write places), Flusso «Per ruolo» and its phone bar, the phone «Per tipo» from step 2. Role tokens only
   as `:root` aliases. **09-24**: built on upstream's rewritten Impostazioni (`CategoryRow` carries the role colour,
   per-tab dirty state, failed-read states — the roles clause says «non letti» when the categories failed).
   **09-25: opened as upstream issue #397** (owner approved the draft as is; no code yet). What the issue fixes for
   the PR, against the fork's code: the Switch goes in Impostazioni › **Spese** (upstream has no «Preferenze» tab);
   the five `:root` aliases point at upstream's slots (`--chart-1/4/2`, `--muted-foreground`, `--destructive`), not
   at the fork's `--flow-in`/`--flow-out`; «Per ruolo» on desktop is upstream's classic Sankey (the thin one is a
   fork choice, § 1); the phone «Per tipo» bar only on the type map's slots, no `--type-flow-*`. Three questions to
   the maintainer (opt-in default off; the phone «Per tipo» bar, which changes every user's phone Flusso, in this PR
   or a separate one first; the Italian labels). **The code waits for the answers.** Branch `feat/spending-roles`,
   cut from `upstream/main` (`3c6073eb`); the settings page, `CategoryRow` and the category dialog are rewritten on
   upstream's versions, not cherry-picked.
   **09-26: WAITING FOR THE MAINTAINER.** The maintainer answered #397 on 09-26: opt-in, default off; the phone
   «Per tipo» bar as a SEPARATE PR with its own spec; the labels as proposed; the Flusso opens on «Per ruolo» with
   the switch on; base the PRs on `develop`. So: **PR B = upstream draft #400** (`feat/spending-roles` → `develop`)
   and **the phone «Per tipo» bar = upstream draft #401** (`feat/phone-type-flow` → `develop`, stacked on #400). In
   the fork the roles switch sits in Impostazioni › **Spese**, as in #400 (fork PR #20, merged). As of 09-26 evening
   no maintainer comment or review on #400/#401 — only Vercel's preview, waiting for his authorization.
   **CLOSED 2026-09-27**: the maintainer integrated #400 and #401 WITH CHANGES in `17b92183` (#405 → `develop`, #406 →
   `main`, the owner as co-author), closed both drafts and #397. The fork took it in the ninth realignment
   (`merge/upstream-2026-09-27`): upstream's reviewed pure layer, words and phone views, the fork's thin Sankey and
   colours kept on top (§ 1, «Analisi Flusso»).
4. **Lime Frost** (fork only) — **DONE 2026-09-26**, light and dark (owner). The three light points (Lime-only rules fork-wide or not; class palette ΔE and
   `--chart-9`; ~25 tokens into four families), then the Carta's five dark decisions and the dark audit.
   **09-25 — the three light points closed** (branch `feat/lime-frost-step4`; step 3 waits for upstream #397):
   the sign rule and the amber stay Lime-only (§ 2); Liquidità's slot to L 0.55 and Lime Frost light in the
   distinctness test, `--chart-9` passes (§ 2); the role-token index in `:root` completed — every one of the 44
   role tokens the light block names sits in one of the four families, the figures in Flows, no colour changed.
   **09-25 (later) — the dark half built, WAITING FOR THE OWNER'S TOUR** (branch `feat/lime-frost-dark`, not yet a
   PR). The owner's calls on the Carta's five: ground stays night blue; a hover presses toward MORE contrast (in
   the dark it lightens); the lime is `--primary` too (13.4:1 on the tile); «Elimina» on a RED VEIL (not the
   light's near-neutral grey); role series = the light ones +0.10 in L. Also: the class slots take the light
   hues (+0.10, chroma cut at the sRGB edge, Carry to 345°), and all four data rules cross over (role colours,
   sign only for judgements, amber costs, neutral category icons). Found and fixed: the dark block never took
   back `--outline-surface` / `--destructive-surface(-hover)` / `--destructive-outline`, so the light's near-white
   surfaces leaked into dark (R10) — now a test; light `--type-flow-debt` 0.68 → 0.66 (2.92:1 < 3 on white).
   Lime Frost is in `chartPaletteDistinctness` in both modes; `limeFrostTheme.test.ts` also measures the role
   series and text on its surface. **Resume with the owner's feedback on the tour** (mirror account, Lime Frost
   dark, 1440): (1) hover lightens on outline / ghost / lime; (2) «Elimina» red veil in a Liquidità account's
   dialog; (3) the OFF switch track barely off the tile (`--input` 0.2795 on the card, ~1.2:1, inherited from the
   source theme — lightening it moves the field borders too); (4) Liquidità's grey area in Storico ›
   Composizione and the brightness of the +0.10 series (Cashflow bars); (5) chosen options (green veil toggles,
   slate pills). Then the phone pass (390) and the pages not shot (Analisi, Dividendi, Budget, Previdenza,
   dialogs).
   **09-26 — the owner's tour: the five points hold, six notes applied** (Agentation, mirror account): menu and
   dialog rows hover on the SIDEBAR's slate, not a green veil (dark `--accent` = `--sidebar-accent`); the ghost
   icons hover ice, a bin red; «Elimina» (`outlineDestructive`) hovers red — both were hidden by `dark:` classes on
   the variants in `button.tsx`, which beat every theme's tokens: moved into the default `.dark` block with the same
   washes (other themes unchanged, measured), a test keeps them out; the Liquidità tile's scroll box shows no
   scrollbar in Lime Frost (`.lime-quiet-scroll`, light and dark). The Sankey in the dark: nivo MULTIPLIES ribbons
   into the ground by default (`linkBlendMode`), which on navy sank every hue to near-black — the dark now blends
   `normal` (every theme; light keeps multiply), the thin ribbons at 0.5 (hover 0.72, was 0.4/0.6); and the owner
   asked the Sankey family lighter, same hues: in Lime Frost dark `--role-*` / `--type-flow-*` are their own values
   at L 0.83 (+0.085 over the bars' flows, chroma cut at the sRGB edge), with two new role tokens
   `--role-income` / `--role-budget` (`:root` = `--flow-in` / `--muted-foreground`, other themes unchanged) so the
   50/30/20 view's sources and Budget lift too. The owner's phone pass (390): fine as is. **Step 4 closed**, branch
   `feat/lime-frost-dark`.
5. **Upstream PR C — Esposizione a cinque viste** (issue first; it replaces upstream's three-view tile) —
   prerequisite of the optimizer. **09-26: opened as upstream issue #402 — Yahoo only, three views** (owner's call).
   Upstream gets the fork's engine on its OWN three views (Titoli · Settori · Emittenti): leverage as notional
   (Emittenti at market value, over every allocatable asset), the coverage line (read / not applicable / unread), the
   Allocazione base, and the fixed cache key (`buildExposureCacheKey` in `lib/utils/exposureCacheKey.ts`, closing
   upstream's PERF-10 § A). NOT proposed, and nothing promised: Paesi and Valute, the curated tables
   (`instrumentProfiles.ts`, `geoAreas.ts`), the issuers' factsheet PDFs, `exposure:refresh` / `exposure:report`.
   Why: upstream once specced justETF scraping for geography and currency and removed it for the site's terms
   (`c7f083b8`, 2026-05-14, inside PR #132), and Yahoo publishes no country or currency breakdown for funds; an honest
   «non letta» beats a figure from a source the repo cannot use. The fork keeps its five views and its tables. Four
   questions to the maintainer (the base; Emittenti over every allocatable asset; PERF-10 § A here or first; `develop`
   plus the tests). **The code waits for the answers.** The mechanism is Yahoo-only; the maintainer never saw the
   fork's `exposureRefresh.mts`, which sends a browser User-Agent — keep it out of any upstream branch.
   **09-27 — answered: «yes to the direction, with changes», and UPSTREAM WRITES IT ITSELF** from
   `doc/perf/PERF-00-esposizione-leva-copertura-cache.md` (before PERF-01; it closes PERF-10 § A); the fork «stays the
   reference we read». No PR C from the fork. Its § 4.9 questions are the maintainer's own. The issue stays open until
   it lands; at that realignment the fork keeps its five views (§ 1, «Esposizione engine (coming)»). Step 6's PR D
   will then sit on upstream's PERF-00 engine, not on the fork's.
6. **Upstream PR D — PAC + weight optimizer** on top of C (issue first); coupled through `OptimizerPanel`.
   **09-26 — consequence of step 5's Yahoo-only call** (owner, informed before choosing): D ships the optimizer
   WITHOUT the geography objective. Its class, leverage, factor (the asset's sub-category) and group objectives read
   nothing from the curated tables; geography needs `INDEX_PROFILES` countries for both the reference index and each
   ETF (`useOptimizerGeographyReference`, `resolveAreaPerEuro`), and without them `buildGeoRows` returns no row. So no
   «Geografia» in Allocazione ideale upstream, no `geoAreas`, no `otherAreaSplit`; the fork keeps all of it.
   **Open since 09-27** (step 8): whether D also carries the optimizer's third mode «Con vendite mirate» and
   `lib/utils/activeSetQP.ts`, or they stay fork-only — not discussed with the owner yet; decide when D is opened.
7. **Upstream PR E — the composite class chip on Patrimonio › Strumenti** (added 09-24, the item «Composite class
   chip» below). Small and upstream-neutral (chart slots, no Lime token), so it can move ahead of steps 2–6 whenever a
   short session is free; branch from `upstream/develop`, never from the fork's main.
   **09-26: opened as upstream DRAFT #403** (branch `feat/composite-class-chip` on `upstream/develop` `48cb44aa`, one
   commit `00573cbc`) and **merged into the fork the same day** (branch `feat/composite-chip-fork`, a merge, not a
   cherry-pick, so upstream's merge of #403 finds the same commit — as with #391). The owner's calls: segments as wide
   as each leg's share; «Azioni · Obbl.» for two, «Misto» from three; a leg under 5 % gets no segment (the `sr-only`
   shares keep it). Found in the browser and fixed before the PR: a `border-box` gradient under the translucent fill
   doubled the tint — the ring is a masked overlay. The owner approved on screenshots (1440 light and dark, 390).
   The merge also brought upstream's `48cb44aa` (the Draft Release deleted at the v10.0.0 tag): the fork's draft
   took upstream's recreated file, the fork-only entries stay in git history and in § 1. **CLOSED 2026-09-27**:
   integrated with changes in `17b92183` (#405/#406; the 112px floor desktop-only, the 5 % floor on the printed
   share), #403 closed; the fork took upstream's version whole in the ninth realignment.
8. **Fork only — the optimizer's third mode «Con vendite mirate»** (added 09-27, outside the 09-22 plan) —
   **DONE 2026-09-27**, fork PR #23 (commit `f9ae9376`, merge `10af705e`; it also brought the spec's commit
   `ab6897c`, written in another session). Spec `doc/weight-optimizer-targeted-ate.md`; a tax cap in euro plus a
   «Non vendere» box per row, only in Composizione ideale (the PAC keeps two modes). The owner's calls: after a
   review of the solver measured on the real case (prototype 525 ms, the spec's § 5 as written 373), an exact
   active-set solver (0,2 ms) only where the cap binds, Ideale's and Raggiungibile's pipelines elsewhere; the minimum
   tax forced by Impostazioni's limits becomes the cap. Details in `doc/guide/ottimizzatore.md`. Its upstream fate is
   step 6's open question.

**Next UI session — the owner's list after the fourth upstream merge (2026-09-22):**
- [x] **Staggered tiles with the new layouts**: upstream's natural-height columns (Storico, Allocazione, Rendimenti)
  leave some tiles out of line with their neighbours — walk the pages at 1440 and 390 and name each one. **Closed
  2026-09-25** (owner): the item meant Allocazione only, solved by its two independent stacks (§ 1). The walk on the
  mirror at 1440 found, for the record and NOT as the owner's items: Storico's second row starts 77px apart (Evoluzione
  taller than Raddoppi), Rendimenti's lower columns end 74px apart, Budget leaves a 79px hole under Categorie a
  rischio · Avvisi when there is no annual budget (the hero keeps its two rows). 390: one column everywhere.
- [x] **Allocazione — the two fork features' UI** (done 2026-09-25, branch `feat/allocazione-pac-composizione-ui`):
  the page as two independent stacks (§ 1, «Allocazione grid»), Composizione ideale under the Piano, its reading its own («Il portafoglio che rispetta
  meglio…») and the index by name; Accumulo in two columns from `desktop:` (lines | «Classi del piano»), the class
  strip as rows with a track (today · target · end-of-plan ring, dormant classes dropped, amber only out of band),
  44px targets on a phone, the undo actions as ghosts, the months bar on `--progress-fill`. doc/guide/accumulo.md
  § Il tile attivo — forma.
- [~] **Esposizione on desktop is now full width**: enrich it with a pie/donut beside the ranked rows (one per view),
  using the space upstream gave it. **Archived 2026-09-25** (owner): since the two stacks (§ 1, «Allocazione grid»)
  Esposizione sits in the 662px right stack, not a full row, and the donut has no room beside the rows.
- [x] **Analisi › Flusso «Per tipo» on a phone is still a Sankey** — done 2026-09-25 (branch
  `feat/flusso-per-tipo-mobile`): the roles view's twin, one `FlowShareMobile` for both. The owner's calls: bar + rows;
  no «Entrate» block; the bar is the SPENDING by type (the reading's own shares, one base per screen), Risparmio a
  block under it. The agent's, confirmed by the owner in the tour: the shares moved from white text inside the segments
  to a legend under the bar (both views). doc/guide/cashflow-analisi.md, the Flusso item. Open: the Sankey builders' `isMobile` branches now serve only
  a drill carried across a resize — delete them with PR B or keep them.
- [x] **Is Lime Frost light ready to flip to dark?** Superseded: the dark was built and closed with step 4 (09-26). Decide what must close first (see the Carta's «Verso il tema
  scuro» and the light items below) before touching `.dark[data-theme="lime-frost"]`.

- [x] **Flusso on a phone, «Per tipo»**: the Sankey does not read at 390px. Rethink an insight view for the type
  split on mobile (the roles view already has the 50/30/20 bar + rows); owner's note 09-15. Done 2026-09-25, see above.
- [x] **Production 50/30/20 data**: applied by the owner on 2026-09-15 (one atomic batch: 16 categories, 25 rows,
  2 deletions; backup `scratchpad/backup-503020-prod-2026-09-15T19-52-43-025Z.json`, `--restore` undoes).
- [x] **Deploy the roles code** (PR #3 merged, main `f6c834d`, 2026-09-15 20:17; Vercel green) — then: Production code (`origin/main` = `9f1f6da`) does not have the roles yet: after
  deploying, turn on «Ruoli 50/30/20» in Impostazioni (the script does not write `spendingRolesEnabled`). Until the
  deploy, avoid editing categories from the live app (a subcategory edit could rewrite the array without its role
  override).
- [x] **Dark Lime Frost**: the five open decisions of the Carta (ground tint, hover direction, lime as text, series
  lightness, neutral «Elimina» on navy), then the same page audit in dark, desktop and iPhone. **09-25: decided and
  built** (roadmap step 4 above); **09-26: the owner's tour and phone pass done, closed.**
- [x] **Composite class chip** — **done 09-26**: upstream draft #403, in the fork too (step 7 above;
  doc/guide/patrimonio.md). The original note (owner, 09-24): in Patrimonio › Strumenti a composite instrument (a 60/40 fund, a
  leveraged equity/bond ETF) stays ONE row — it is one instrument — but its chip shows only the prevailing class
  (`resolveDisplayAssetClass`), so a 60/40 reads as pure «Azioni». Make the chip split: one segment per composition
  leg, each tinted like that class's own chip (`AssetClassChip`: `getAssetClassCssVar`, 15% fill, 30% border), the
  owner's picture being half Azioni, half Obbligazioni. Where: the desktop row (`StrumentiTile.tsx`, the `Classe`
  column) and the phone row (`AssetRow.tsx`); NOT the group header, which names the group, and the row stays grouped
  and sorted under the prevailing class. To settle in the session: equal halves or widths by composition (60/40), the
  label for two legs and for three or more («Azioni · Obbl.», «Misto»), the accessible name with the shares («Azioni
  60%, Obbligazioni 40%»), and a phone width that does not squeeze the name. Same look-through as Classi and the
  Piano (`assetClassLegs` in `assetDisplayClass.ts`), so the three surfaces tell one story.
- [x] **Piano on a leveraged portfolio misses upstream's 09-21 redesign** (#377) — **upstream PR #391, in the fork since 09-25** (merged ahead of upstream): with `targetLeverageRatio` the Piano
  takes the leverage engine's flat `InstrumentTrade` list (`view.trades`), so no class row with its instruments
  under it, no withholding estimate (`estimatePlanSaleTax` reads `PlanNode`s only, `allocazioneSummary.ts` ~457) and a
  GROSS withdrawal (`grossedUp: false`). Same gap in upstream's own code (its demo has no leverage, so it never shows).
  To do: group the trades by class into `MoveRow`s with legs, price the sold instruments through `estimateSaleTax`,
  solve the net withdrawal (`solveWithdrawalGross`) on the leverage path too; tests + mirror. Candidate PR to upstream.
- [x] **Lime Frost fails upstream's chart-distinctness floors** — **light fixed 09-25** (Liquidità L 0.55, the
  light block in the test, `--chart-9` reviewed); **dark fixed 09-25 too** (light hues, `'lime-frost'` in `THEMES`).
  The original note: (`__tests__/chartPaletteDistinctness.test.ts`, which
  lists the twelve upstream blocks, not Lime Frost): light Liquidità ↔ Trend Following ΔE00 11,7 (< 14), and dark's
  slots are not the light ones' hue bands (Azioni 264° light vs 128° dark). Settle it with the dark decisions, then add
  `'lime-frost'` to the test's `THEMES`. `--chart-9` (Previdenza band) was added on 09-21 at hue 40, unreviewed.
  **Checked 09-26 against step 4's close**: `'lime-frost'` is in `THEMES`, so both blocks meet the ΔE00 floor, the
  luminance guard and the light/dark hue band; the 09-26 tour notes (`0771efbb`) touched role and type-flow tokens,
  not the nine slots — the entry holds, the test green in the eighth realignment.
- [x] The annual-cost amber and the sign rule are Lime-only: decide whether they become fork-wide. **Decided
  09-25: they stay Lime-only** (§ 2).
- [x] Commit, push and PR of `feat/ui-lime-frost-agentation` — **closed 09-26**: the branch merged whole into main
  with fork PR #3 on 09-15 (its tip `3f08b8ca` is an ancestor of main); build and the full Playwright suite have run
  green many times since (136/136 on 09-26).
