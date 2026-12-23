# FIRE, What If and Goals

> **When to open this guide** — you are touching the FIRE page as a whole (`components/fire-simulations/*`, `lib/services/{fireService,whatIfService,monteCarloService,goalService}.ts`, `lib/utils/{pensionUnlock,monteCarloParams,goalTrajectory,goalMath}.ts`) or its first tab, the Calcolatore (`components/fire-simulations/FireCalculatorTab.tsx`, `components/fire-simulations/tiles/*`, `lib/utils/{fireSummary,fireNarrative}.ts`). **The page-wide rules live here**, in § FIRE, What If and Goals — every citation in the repo points at that section — and the Calcolatore section follows, because the first tab shares the most with them. The other five tabs have a guide apiece, each opening with the same page-wide rules and closing with its own blind spots: `doc/guide/fire-coast.md` (Coast FIRE, `coastFireView.ts`), `doc/guide/fire-what-if.md` (What If, `whatIfSummary`/`whatIfNarrative`), `doc/guide/fire-monte-carlo.md` (the «Dopo il FIRE» tab since T5, the Monte Carlo method: `monteCarloSummary`/`monteCarloNarrative`, `fireStart`), `doc/guide/fire-proiezione.md` (Proiezione, `projectionSummary`/`projectionNarrative`; the accumulation engine's `savingsYears`, `collectPaths` and `snapshotYears` live there), `doc/guide/fire-obiettivi.md` (Obiettivi, `goalsSummary`/`goalsNarrative`). In `AGENTS.md` only the stub with the essentials remains (§ FIRE, What If and Goals, which names the five files). Modules and files: § *Files* below. Fixture and E2E specs: `scripts/seedCoastFireE2E.mts`, `e2e/fire*.spec.ts` and `e2e/coast*.spec.ts` (`coast.mobile.spec.ts` and `fire.mobile.spec.ts` measure `main`'s overflow); the pension-lock emulator exercise script relies on `pensionUnlock` being override-only when there are no settings.

## Files

Moved here from `CLAUDE.md` → *Key Files* on 2026-09-19.

- **FIRE**: Calcolatore `components/fire-simulations/FireCalculatorTab.tsx` + `plan/FirePlanBlock.tsx` («Il mio piano») + `tiles/*` + `{FireDettaglio,FIREProjectionChart,FireFanChart,FireYearDistributionView,SettledValue}.tsx`, pure `lib/utils/{fireSummary,fireNarrative,fireDistribution,fireTargetAge,sustainableWithdrawal,yearHistogram,withdrawalTax,seededRandom}.ts`; shared `lib/services/{fireService,whatIfService,monteCarloService,goalService}.ts`, `lib/utils/{pensionUnlock,monteCarloParams,goalTrajectory,goalMath}.ts` (`pensionUnlock` = the single unlock resolution, `deriveMonteCarloAllocation`, `serializeGoalForFirestore` = the persistence allowlist); Coast `CoastFireTab.tsx` + `coast/*`, pure `lib/utils/coastFireView.ts`; «Il mio piano» `lib/utils/firePlan.ts` + `lib/hooks/useFirePlan.ts` (H1); What If `WhatIfAnalysisTab.tsx` + `whatif/*`, pure `lib/utils/{whatIfSummary,whatIfNarrative}.ts`, `types/whatIf.ts`; Monte Carlo `MonteCarloTab.tsx` + `components/monte-carlo/*` (`SCENARIO_SLOT`, `WeightsFields` shared with Proiezione), pure `lib/utils/{monteCarloSummary,monteCarloNarrative}.ts`; Proiezione `ProjectionTab.tsx` + `components/projection/*`, pure `lib/utils/{projectionSummary,projectionNarrative,valueHistogram}.ts`; Obiettivi `GoalBasedInvestingTab.tsx` + `components/goals/*`, pure `lib/utils/{goalsSummary,goalsNarrative}.ts`; specs `e2e/fire*.spec.ts`, `e2e/coast*.spec.ts`, fixture `scripts/seedCoastFireE2E.mts`
- **Suites to run after a change here — FIRE / Goals** (moved from `AGENTS.md` § Commands on 2026-09-30): **FIRE/Goals** `fireService`, `monteCarloService`, `monteCarloSummary`, `monteCarloNarrative`, `goalService`, `goalMath`, `goalProposal`, `coastFireView`, `whatIfService`, `whatIfSummary`, `whatIfNarrative`

## FIRE, What If and Goals

- **The three scenarios are Bear · Base · Bull, in English, everywhere the user reads them** (owner, 2026-10-05): the terms are born as «bear/bull market» and an Italian reader says «un bull market», never «un mercato toro». Labels capitalised («Scenario Bear», the rows of the tables), prose lowercase with the masculine article («il bear lo sposta al 2036», «nel bull», «tra bear e bull»). The code keys were already `bear`/`base`/`bull`. The dossiers (`doc/fire-ipotesi/`, `doc/montecarlo/`, `doc/mobile/`) keep «Orso/Toro» as the record of their decisions: there they mean Bear/Bull.

- **The recurring costs are ONE reading too** (2026-10-04, doc/fire-ipotesi/README.md § 9, task C1): every rate the page
  prints is NET of TER and stamp duty, from `lib/utils/fireCosts.ts`. **RC1** `resolveClassCosts`: per class, on the legs of
  the instruments of `K` (`expandAssetExposure`, the same read as the weights) weighted on the MARKET value (never the
  notional), `TER_i` from `Asset.totalExpenseRatio` (none = 0; **Trend and Carry always 0**, their default CAGRs are already
  net, D-C2) and `bollo_i = stampDutyRate · quota soggetta` when `stampDutyEnabled` (Impostazioni › Allocazione › Costi,
  default OFF) — a checking account (`isCheckingAccount`, the rule `calculateStampDuty` shares) counts in the denominator but
  pays nothing here (its 34,20 € flat fee is outside the model, D-C4). **RC2** a class with no instrument takes the average TER
  of `K` and the full duty. **RC3** `portfolioCost`: weights brought to 100, so leverage never multiplies the costs (D-C3).
  **RC4** the cost comes off once a year AFTER the return: `portfolioReturn(…, costPct)` for the stochastic engines
  (`annualCostRate` in `MonteCarloParams`/`AccumulationSimulationParams`), `portfolioCompoundReturn(…, costPct)` for RP1
  (`g_net = (1 + g_p)(1 − c) − 1`, exact; the real return is Fisher on the net one). **RC5** `goalAnnualReturn` uses the
  goal allocation's own weights on the same per-class costs. **«Costs are ONE reading»**: no engine that calls
  `portfolioReturn` or `portfolioCompoundReturn` may skip the cost — pass `assumptions.cost.total` (page weights) or
  `portfolioCost(runWeights, assumptions.costs).total` (a run whose weights the user can move). The «Ipotesi usate» line says
  «costi 0,36% (TER 0,16%, bollo 0,20%)», «solo TER; bollo non attivo…», «solo bollo; TER non inseriti…» and links the Costi
  tile when the duty is off. `resolveFireAssumptions` computes `costs`/`cost` only with `assetValue` (like `capital`): the
  Assistant passes it, so it quotes the page's net figure. Not modelled: transaction costs, spreads, IVAFE.
- **The page's hypotheses are ONE reading** (2026-10-03, doc/fire-ipotesi/README.md, task L1): Calcolatore, Coast, What If and
  Monte Carlo read `resolveFireAssumptions` (`lib/utils/fireAssumptions.ts`, hook `useFireAssumptions`), never their own
  rates. The three scenarios are the TARGET portfolio's: **RP1** `portfolioCompoundReturn` is R2 applied to the portfolio
  (a 100% class returns exactly its CAGR, the volatility drag is in, leverage costs the Liquidità return plus the spread);
  **RP2** `realReturn` is Fisher, `(1 + g) / (1 + π) − 1`, in Coast, `resolveFireRequirement` and What If's baseline (the
  leaf `lib/utils/realReturn.ts`, so services import it without the Firestore graph); **RP3** π is the scenario's inflation in
  Impostazioni › Simulazioni; **RP4** the weights are the effective Allocazione targets (R6), else the portfolio held, else a
  declared 60/40 (`weightsOrigin`). `fireProjectionScenarios` is no longer read or written by the fork (the type and the
  settings plumbing stay: they are upstream's), and `getDefaultScenarios()` survives only for tests and as the loading
  placeholder. The «Ipotesi usate» line (`FireAssumptionsRow` + `describeFireChips`, H2 below) is the same row in the four
  tabs; the Parametri «Scenari» tile only DECLARES the rates (rendimento, reale, inflazione, media, volatilità).
  **L2 (2026-10-03, D4–D6)** adds the other three: **RP5** the capital is `K` (`computeSimulatedCapital`, the closed pension funds out) in
  EVERY tab — **since K1 (2026-10-04) RP5 is the PORTFOLIO, not `K`: see § K1 below** — `resolveFireCapital` returns it with its liquid part, what stays outside (Immobili incl. the residence, Crypto, said in
  the «Ipotesi usate» line) and the cost basis behind it (`taxProfile`: crypto and real estate out of the basis, a composite asset
  scaled by `simulatedShare`), so the Calcolatore's old `basisScale` is gone; **RP6** `resolvePlanExpenses` — `plannedAnnualExpenses` typed in
  Calcolatore › Parametri («Spesa del piano», empty = from the Cashflow), else `getAnnualCashflowData` — one figure for the four tabs,
  the Monte Carlo seeding its withdrawal with it (30.000 € only while there is none anywhere); **RP7** the saving of year t is
  `S·(1+π)^(t−1)`: `calculateFIREProjection(…, indexSavings)` (each scenario with its own π), `calculateFIRESensitivityMatrix(…, indexSavings)`,
  `WhatIfBaseline.indexSavings`, `runAccumulationSimulation({ savingsInflationRate })` — all default to the constant saving, so upstream's calls and
  the older tests are byte-identical. `useFireAssumptions(lockedIds, { withCashflow: true })` is what the tabs call (the Settings tile does not
  read the Cashflow). The residence switch left Parametri: the FIRE capital never holds real estate; `includePrimaryResidenceInFIRE`
  (Impostazioni › Generale) now moves only the runway history, the PDF and the dashboard. The Coast «spesa personalizzata» is gone: its value
  stands in as the plan's expenses until a save moves it (`coastFireCustomExpenses` is no longer written; the stores clear it with `deleteField`).
  What If's job-loss income stays the Cashflow's (`WhatIfBaseline.annualIncome`), not plan expenses + savings.
  **L3 (Obiettivi, D8)**: a goal's return is `goalAnnualReturn(allocation, assumptions)` (`goalTrajectory.ts`) — RP1 on the BASE scenario, the goal's
  recommended allocation with crypto and real estate taken out and the rest rescaled to 100 (declared in the Traiettoria footer), else the target
  portfolio's own Base return; `GOAL_CLASS_RETURNS`, `DEFAULT_GOAL_RETURN` and `expectedAnnualReturn` are gone. The tab reads the page's hypotheses
  through `useFireAssumptions` (the same pension-locked ids as the other tabs) and prints the «Ipotesi usate» line; the Assistant's month context
  runs the same pure `resolveFireAssumptions` on the data it already reads (no pension lock there: only the weights could differ). Goal amounts
  stay nominal, no inflation.
- **What If = perturbation + diff, no new projection math**: every v1 life event is a year-0 perturbation, then
  `fireService` is re-run on baseline vs adjusted and diffed. Do NOT add a second projection engine for timed events: an event of a LATER year (the «Quando» field, F3) is turned into dated flows (`buildEventFlows`, RF11) laid over the saved ones on the «dopo» side and read by the SAME walk, requirement and Coast functions; an event of the running year stays the year-0 perturbation, byte-identical. **Keep the
  pure layer category-agnostic** — the selection of lost income sources and its sum live in the UI
  (`components/fire-simulations/whatif/incomeSelection.ts`). **The bridge rides on the baseline** (`WhatIfBaseline.pensionBridge`,
  2026-08-25): with the lock on, `calculateWhatIfImpact` reads the bridge FIRE number (`calculateFireBridgeNumber`) and passes
  the bridge to BOTH walks, so the «prima» side agrees with the Calcolatore's year; without it the walk is byte-identical.
- **Pension unlock is ONE rule in ONE place** (`lib/utils/pensionUnlock.ts`, explicit `now`): per-fund `unlockDate`
  override > RITA rule from `userAge` (INPS age − 5, or − 10 with `pensionRitaLongUnemployment`) > `null` = NOT locked
  (and the UI must say why). `pensionFire.calculatePensionLockedValue` is a thin wrapper — with no settings it is
  override-only, the behaviour the emulator exercise script relies on.
- **Coast FIRE is the same IA on a different question** — «posso smettere di versare?» — answered by the shortfall
  against `coastFireNumberToday`, with an inflow timeline that names the pension unlock and each state pension.
- **The bridge model reuses the Coast rule, never a second formula.** `buildCoastFIRERetirementNeeds` takes
  `capitalInflows` (amounts AT the inflow year) and extends its horizon to `max(bridgeYears, max inflow year)` —
  without the extension the FIRE-tab case (no state pensions → bridgeYears 0) silently drops the inflow. **Since
  FC-NF (2026-11-15, doc/fire-ipotesi/README.md § 23 RN1–RN5, audit H1)** the requirement is no longer a backward walk:
  it is `n_0/SWR` minus what each later pension frees (`Δn/SWR` discounted at `ρ`) minus each arrival `A/(1+ρ)^y`,
  floored by the waiting years' cost up to the last arrival (RN3, never above `n_0/SWR`). The walk financed the
  waiting years at the real return instead of the SWR, so 1 € of fund moved the number by 12–16%; now 1 € moves it by
  1 €. "Reduction = A/(1+ρ)^y" (C3) holds wherever the floor does not bind; no pension and no fund = expenses ÷ SWR.
- **`respectPensionLockInFire` governs the WHOLE FIRE page** (Calcolatore, Coast, What If via its baseline, Monte
  Carlo): each tab subtracts the locked total from its starting capital AND passes the inflows — doing only the
  subtraction reintroduces the "sottratto per sempre" bug the bridge model replaced. Monte Carlo adds inflows at
  TODAY's value (no deterministic fund growth inside a stochastic run, declared in the form's read-only row), order
  inflow → return → withdrawal. The fund grows to its unlock and is discounted at the same `ρ` (RN4), so it enters the
  number at its value of the year read and the bridge number is insensitive to the unlock year until the floor binds, which is why the FIRE tab aggregates multi-fund unlocks on the LATEST year.
- **Config-first collapse: decide ONCE after the form has settled.** A "collapsed if already configured" panel cannot key
  on the transient `hasUnsavedChanges` — use a `useRef` seeded-flag set when `!isLoadingSettings && !hasUnsavedChanges`,
  and gate the temp-sync effect on `!isLoadingSettings` (not `if (settings)`).
- **The Ventaglio engine mirrors the deterministic walk BY CONSTRUCTION** (`runAccumulationSimulation`): per year
  inflow → random return → savings (stopped once the path retires), moving target = inflated expenses ÷ WR. At zero
  volatility every path collapses float-for-float onto `calculateFIREProjection`'s base scenario — the coherence test
  pins that identity WITHOUT inflows, because the deterministic bridge grows the pension compartment while a Monte
  Carlo run injects inflows at today's value. Do not "fix" the test to include them: the divergence IS the model.
- **The capital and its weights are ONE pair of functions** (`computeSimulatedCapital` in `lib/utils/monteCarloParams.ts` +
  `weightsFromHoldings` / `seedWeightsFromTargets` in `lib/utils/monteCarloWeights.ts` (T3: the Ventaglio projects the portfolio HELD,
  so its weights are the notional held, leverage included, and it reads `leverageSpread` from the same resolved market; `deriveMonteCarloWeights`
  stays the integer normaliser inside them), since T1 of the Monte Carlo epic, doc/montecarlo/README.md § 5): MonteCarloTab's
  auto-fill and the FIRE Ventaglio consume them and must never re-inline them. SEVEN classes (Azioni, Obbligazioni,
  Oro, Materie prime, Liquidità, Trend, Carry — cash is now simulated); crypto and real estate (and the legs of a
  composite in those classes) are OUTSIDE the capital `K` in BOTH engines, reported in a read-only row under the
  weights. **Oro** is the commodity sub-category named in Impostazioni › Simulazioni (rule RG), everything else of
  `commodity` is Materie prime. `null` means "keep the previous allocation"; the rounding residual lands on the
  smallest class, even a zero-value one, and is taken off the largest instead if it would turn a class negative.
  The Ventaglio draws with the same correlation matrix as the Monte Carlo (T2: `resolveMonteCarloMarket(...).correlations`, one source, no copy). It starts from `K` — as every tab does since L2 — and its withdrawal-tax cost basis is `K`'s own (`resolveFireCapital`). **The market both engines draw from is ONE read**:
  `resolveMonteCarloMarketForPortfolio(settings, assets)` (`lib/utils/monteCarloMarket.ts`) — saved
  `monteCarloMarket` (v2; a v1 migrated at read, Q1), else the legacy `monteCarloScenarios` migrated (R2 then v1 → v2), else the defaults. Nobody reads the two
  settings fields directly.
- **Memoize every input feeding the fan's `useMemo`** — a `pensionLockState` (and therefore `fanInputs`) rebuilt per
  render re-runs 1000 simulations on every keystroke. The fan is armed only on first opening its view.
- **The Coast tab computes nothing**: `lib/utils/coastFireView.ts` chooses which of `fireService`'s own fields to show
  and in which words (the verdict included — see `doc/guide/fire-coast.md § FIRE › Coast FIRE — a verdict over tiles`); `CoastFireTab.tsx`
  orchestrates, `components/fire-simulations/coast/tiles/*`, `CoastIpotesi` and `CoastDettaglio` render,
  `useCoastFireSettingsDraft` owns the form. A figure that cannot be pointed at inside a `CoastFIREScenarioMetrics` does
  not belong on that tab. **The Afflussi tile is the visual explanation of the discount**, not a second model: state
  pensions come from the scenario's `pensionBreakdown`, the fund from `resolvePensionLockState`'s inflows AT TODAY'S
  VALUE — growing it there double-counts what the walk already does.
- **Goal trajectory is annuity math in a tested pure layer** (`goalTrajectory.ts`), never a `useMemo` in the card; the
  verdict compares the *projected value at the deadline* against the target with a 1% tolerance, not contribution ≥
  requiredMonthly (float flapping). Coast FIRE's nested pension rows must be serialized without `undefined` fields.
- **The goal math the SERVER also needs lives in `lib/utils/goalMath.ts`, re-exported by `goalService.ts`** — that
  service imports `doc/getDoc/setDoc` + `db` at top level, so server code can never import it. `goalMath` imports
  `calculateAssetValue` DIRECTLY (the second sanctioned route) rather than taking an injected `valueOf`: identical
  signatures are what let the re-export be literal and leave every client call site untouched.
- **`serializeGoalForFirestore` IS the persistence allowlist for `InvestmentGoal`**, the single copy used by
  `saveGoalData` (client) and `POST /api/goals` (server). A new optional field on the type is silently dropped on save
  until it is added there. **A quota (`GoalAssetAssignment`) is a percent of the asset OR a number of its units**
  (2026-10-17: quote of an instrument, euro of an account or a property — a discriminated union, `percentage` | `units`),
  stored as typed (`serializeAssignmentForFirestore`, beside the goal's allowlist, the only other field set the document
  carries) and resolved into a fraction by `assignmentFraction` (over lib/utils/assetSlice.ts, the primitive the
  Intestatari share) before ANY formula — `calculateGoalProgress`, `rankGoalProgress`, `summarizeAssignments`,
  `getAvailablePercentage` (which takes the ASSET since then) — so the trajectory, the derived allocation and the
  Panoramica never see the form. A units quota a sale outgrew is declared («quote da riassegnare»), never rescaled.
- **The goal document is rewritten WHOLE, never patched.** So the Admin append is a transaction (the FIRE page writes
  the same doc), the goals already stored and `assignments` pass through **verbatim**, and the colour is picked INSIDE
  the transaction (`pickNextGoalColor`), or two goals created concurrently come out the same hue.
- **Only the Calcolatore is in the page's initial JavaScript** (2026-09-30): Coast FIRE, What If, Monte Carlo
  and Obiettivi are `lazyComponent`s at module level in `app/dashboard/fire-simulations/page.tsx`, one chunk each,
  preloaded once the Calcolatore's four reads are in and the page is idle (`usePreloadWhenIdle(LAZY_TABS, ready)`), so
  a tab opens at once (4–37 ms on the mirror; Monte Carlo ~420, its simulation) — only the active panel ever mounted,
  what the page saves is their CODE on the critical path: 749,9 → 653,7 KB gz. If a tab is opened before its chunk
  the panel shows that tab's OWN `TileGridSkeleton`, whose cells live
  in `components/fire-simulations/tabSkeletons.ts` — imported by the tab AND by the page — so the chunk's wait and the
  data's wait are one skeleton. A new lazy tab takes its cells there, never from its own module (a value import from
  the tab would put it back in the page's graph). recharts stays initial here: the Calcolatore draws with it.

- **Monte Carlo decumulation engine, factors apart (S1, 2026-10-04)**: `runSingleSimulation` is «draw the path's factors (`drawPathFactors`), then play the
  withdrawal ledger (`runWithdrawalLedger`)»; `runMonteCarloSimulation(params, { keepFactors: true })` returns the `n × N` factors and `countSuccesses`
  replays any withdrawal on them (doc/guide/fire-monte-carlo.md, Spesa sostenibile). The default call is unchanged (upstream and the Ventaglio never pass the
  option); `runAccumulationSimulation` is untouched.

## FIRE › Calcolatore — a verdict over tiles (`components/fire-simulations/FireCalculatorTab.tsx`, `components/fire-simulations/tiles/*`, `lib/utils/{fireSummary,fireNarrative}.ts`)

- The tab owns three states — `view` (Ventaglio | Distribuzione, the Traguardo tile's aside; Ventaglio is the default since 2026-10-05), the pension-lock switch
  (persisted on change) and the Parametri form (a preview until «Salva») — and computes nothing: numbers come from
  `fireSummary.ts` and `fireDistribution.ts` over the engines the tab already ran (`calculateFIREProjection`, `calculateFIREMetrics` +
  `calculateFireBridgeNumber`, `resolvePensionLockState`, `runAccumulationSimulation`), words from `fireNarrative.ts`.
- **The Distribuzione view is the FIRE year across the fan's paths** (2026-09-24, `lib/utils/fireDistribution.ts`,
  `components/fire-simulations/FireYearDistributionView.tsx`): `runAccumulationSimulation` already recorded each
  path's FIRE year (`fireYears`) and no screen read it. The view bins those years by calendar year (`binYears`,
  `lib/utils/yearHistogram.ts` — the ONE binning, shared with the Monte Carlo's Esaurimento; width 1/2/3/5/10 so a
  hand-written bar chart never labels forty columns), the base year's bin outlined, the paths past the horizon as one
  muted bar; three KPIs (the year by which one path in ten, half, nine in ten are FIRE — NEAREST RANK,
  `ceil(n × p) − 1`, not the fan's `floor(n × p)`: «nove percorsi su dieci entro il 2041» must be exactly true, ties
  included, and with exactly 10% never `floor` would read «never»); the reading names the median against the base
  and the «never» count as its own clause. **Not a Gaussian**: skewed right, cut by the horizon, a mass on «mai» —
  the view bins years and fits no curve. Rendered in FLOW, not in the Recharts' absolute box (`TraguardoTile` switches
  the wrapper on the view): its sentences take the height they need and can never overrun the footer; the bars are the
  one element that stretches. The footer says what the bars are, the method sits behind «Come si calcola»
  (`describeFireDistributionMethod`, the tile's `method` prop → `TileMethodNote`).
- **THE ONE RULE of the requirement is `resolveFireRequirement`** (2026-09-24, `fireService.ts`): what the free
  capital must hold at year t so that, retiring then, the expenses are covered — the state pensions taken off from
  their start, the tax on withdrawals added on what the portfolio funds, the locked fund arriving at its unlock. It is
  `buildCoastFIRERetirementNeeds` (RN2–RN3 since FC-NF; `ρ` = `flowsRealReturnRate` when passed, else the scenario's
  real, RN4) read from year t as the retirement day (`currentAge = età + t`,
  `currentDate = oggi + t`, expenses in year-t euro), with the new `portfolioNeedMultiplier` = 1/(1 − g_t·τ) on
  `max(E − P, 0)` — applied to what the portfolio funds, NEVER to the pensions, which arrive net. With nothing in it
  is expenses ÷ SWR; with the fund alone it is `calculateFireBridgeNumber`'s figure (kept, same walk). The walk
  (`calculateFIREProjection`, 8th param `honest: FireHonestInputs`) reads it per scenario per year for the reached
  test AND writes it into `*FireNumber` — so the Scenari chart's dashed line IS the target the verdict runs on, and
  **the fan's targets are those rows** (`resolveFanFireTargets(todayRequirement, projection)` →
  `AccumulationSimulationParams.fireTargets`; `buildBridgeFireTargets` lived for three hours and is gone). Until
  then the row printed expenses ÷ SWR while the test ran on the bridge figure, and the fan aimed at the number
  WITHOUT the lock under a verdict that named the bridge one: on the owner's mirror (lock on, unlock 2060) the
  Distribuzione read «Meno di metà dei percorsi è FIRE entro il 2066» under «FIRE nel 2049» and the lever asked
  for 67.000 € a year. Zero-volatility coherence: without pensions and tax `honest` passed or not is byte-identical
  (pinned); with the bridge the fan lands on the walk's year BEFORE the unlock (pinned); after it the two diverge by
  the compartment's growth (the walk merges the grown fund, the fan injects today's value — the documented model).
- **The state pensions are the Coast tab's, dated by the saved age** (`settings.coastFirePensions`,
  `coastFireTaxBrackets`, `userAge`): net through the IRPEF brackets; **since FC-NF the gross is at today's prices** as the INPS simulator «La mia pensione futura» gives it, never divided by the inflation (RN7, D-FC4/D-FC5: a saved figure is re-read as it is; `grossAnnualFutureNominal` is gone) (the default IRPEF brackets are the ones in force from 2026 — 23% up to 28.000 €, 33% up to 50.000 €, 43% above (`DEFAULT_COAST_FIRE_TAX_BRACKETS`, FC-IR, doc/fire-ipotesi/README.md § 23 RN8); a saved list equal to the old 2022 defaults (15.000/23, 28.000/25, 50.000/35, 43) reads as the new ones in `normalizeCoastFireTaxBrackets` (D-FC7) and Firestore follows at the next save of the brackets; any other saved list stays) —
  `calculateCoastFireNetRealAnnualPension`, the SAME figure the Afflussi tile prints. **No age places no pension**
  and the Base di calcolo says so («non considerate: manca l'età in Coast FIRE › Ipotesi»); none saved is the row's
  «nessuna in Coast FIRE › Ipotesi: il numero le esclude» — never a silent «as if no pension». `FireTargetHonest`
  (`fireSummary.ts`) is what the tile's two rows, the caption («, meno la pensione dal 2060, tasse sui prelievi
  comprese»), `describeBase` («; nel numero anche …») and the verdict's closing clause read.
- **The tax on withdrawals is ONE rule in `lib/utils/withdrawalTax.ts`**: `resolvePortfolioTaxProfile` reads the
  FIRE-eligible assets minus the locked funds (`filterFireEligibleAssets`, the same set `currentNetWorth` sums) —
  basis = Σ quantità × PMC in euro, cash and pension funds AS basis (a fund's exit taxation is another regime,
  declared), an instrument with no EUR basis as basis too and COUNTED (`uncoveredCount`); τ is value-weighted on
  the positive gains (26% where an asset carries none); `null` when no instrument has a basis at all, and the row
  says «non stimate: nessun PMC in euro» — a gain share of 0 there would read «no tax» about a portfolio nobody
  measured. The gain share g_t = max(0, 1 − B_t/V_t) with the basis growing by every euro saved and by the fund at
  its unlock, never by the market; `withdrawGross(capital, basis, net, rate)` sells `net / (1 − g·τ)` and consumes
  the basis in proportion (average-cost logic), so a sale never moves the gain share — only the market does. Both
  engines read it: the fan's retirement ledger (`retirement: { statePensions, withdrawalTax }`) withdraws
  `max(0, E_t − P_t)` grossed up, the decumulation engine (`MonteCarloParams.annualInflows`, `withdrawalTax`) the
  plan's withdrawal net of the pensions active that year, indexed like it. What If rides the same inputs
  (`WhatIfBaseline.honest`), with the basis moved by the event: money that arrives (a windfall) is basis, money that
  leaves is sold at the portfolio's own gain share (`honestFor`). Coast takes `withdrawalTax` on the projection and
  reads the gain share on the capital grown to the target (a coaster adds no basis); its Ipotesi line says «tasse
  sui prelievi comprese (26% sulla plusvalenza)» or «non stimate».
- **The fan is SEEDED** (2026-09-24; `FAN_SEED`, `createSeededRandom` in `lib/utils/seededRandom.ts`, mulberry32): the same inputs
  give the same thousand paths at every opening, and — the reason it exists — the lever re-runs on the SAME shocks
  (common random numbers), so a difference between two runs is the difference between two plans and not noise. The
  Monte Carlo tab stays unseeded until T3: its «Esegui» is a new draw by design. `drawYear` (`lib/utils/monteCarloDraw.ts`,
  the ONE draw both engines call) takes the source as a parameter, guards `log(0)` (a uniform can return exactly 0) and
  consumes two uniforms per class whatever the volatility, so a seeded run stays comparable across plans.
- **The lever on the bad tail** (`solveSavingsForTail`): the extra annual saving that brings the 90th-percentile FIRE
  year within the deterministic base year, by bisection over the injected runner (`run(annualSavings)`, ~13 seeded
  re-runs, under 100 ms), rounded UP to 100 € and RE-RUN so the printed figure is one that meets the target; the cap
  is `resolveLeverCap` (three savings, or the expenses, never under 12.000 €) and past it the sentence says what the cap
  buys instead. The lucky tail is named too («il 10% più fortunato passerebbe dal 2030 al 2029»): more saving weighs on
  both tails, and the sentence must not sell the lever as free. No lever without a base year (never within 50 years)
  or with a target already cleared (year 0): nothing to aim at, clause absent (The Narrative Honesty Rule).
- **«Dal FIRE in poi» is a second ledger on the SAME returns** (2026-09-24; `retirementHorizonYears`, `retirements` in the engine):
  from the year after its FIRE year a path withdraws that year's inflated expenses instead of saving (inflow → return →
  withdrawal, the decumulation engine's order) and the ledger records the year the capital runs out; `paths` and
  `percentiles` (the fan) never change — the coherence test stays byte-identical, and one draw per path per year up to
  the retirement horizon is made whether or not a ledger still needs it. The horizon is age 90 with an age, 50 years
  from today without one (said in the sentence: no age, no «a 90 anni»), never past 70 years. `summarizeRetirementSurvival`
  reads the paths that RETIRE only (the never paths are the distribution's clause), and dates the worst tenth by nearest
  rank. The ledger withdraws the expenses LESS the state pensions from their start and ADDS the tax on the sale
  (`retirement: fanRetirement` = `statePensions` + `withdrawalTax`, the two inputs the FIRE number reads), and only
  where those inputs exist — a pension saved without an age, a portfolio without an EUR PMC, are out.
- **Year 0 is a year** (2026-09-22): both walks test the target BEFORE stepping — `calculateFIREProjection` on the
  starting values (the bridge requirement before the unlock, the standard one after), `runAccumulationSimulation` on
  every path's starting portfolio — so a target already cleared today is `yearsToFIRE = 0`, never «tra 1 anno». Until
  then the Scenari tile printed «2027 · tra 1 anno» three times and the fan «entro il 2027: 100%» under a verdict
  that said «Sei già FIRE.». Downstream, 0 is a WORD: `ScenariTile` prints «oggi · già raggiunto», `describeScenarios`
  «Nel base il FIRE è già raggiunto; il bear lo sposta al 2029, il bull concorda», `FanVerdict.atStart` turns the
  footer into «FIRE già raggiunto oggi, quindi in tutti i N percorsi…», and `FIREProjectionChart` draws no marker for
  it (the plot starts at year 1). `summarizeTimeline` reads no row for year 0 (`yearlyData[-1]` is the last row, not
  today). What If's `resolveYearsToFIRE` already patched this downstream; the engine now agrees with it.
- **(Superseded 2026-10-05, see «Calcolatore: Ventaglio, Scenari, Reddito, Età» below.) The grid is Traguardo 5×2 | Base di calcolo 7, then Reddito passivo 4 | Scenari 3** (2026-09-22): Base took two
  rows at 3 columns and ended 190 px above its own footer, measured; at 3 columns beside Reddito the void moved into
  Reddito (173 px, measured the same day) — a tile shares a row only with tiles of its own height (AGENTS.md →
  Hierarchy). Base is the tallest, so it takes the first row alone, and its lock block sits BESIDE its rows through a
  container query (`@[560px]`: the same tile is a full card on a phone); Reddito and Scenari are within 30 px of each
  other and share the second row. The Traguardo's chart is the one element that can be any height and takes the
  slack. Below `desktop:` this grid is not drawn: the page is the composition (§ Composizione mobile — at 768 two columns,
  in landscape the stage, since 2026-10-16), and the tiles read in the DOM's order — Traguardo, Base, Reddito, Scenari — with no `order-*` (since 2026-10-15, § Composizione mobile). The FOUR
  cells are module constants (`TRAGUARDO_CELL` …) shared by the data and the empty branches, so the two can never drift.
- **«Nothing recorded» keeps the four tiles** (2026-09-22, `describeEmptyTiles`): every tile keeps its eyebrow and
  says why it cannot answer, and ONLY the Traguardo offers the action — «Aggiungi il primo asset» → Patrimonio
  without a positive net worth, «Registra le spese nel Cashflow» → Cashflow without expenses. With a net worth and no
  expenses the Reddito passivo tile still ANSWERS (the allowance is the SWR of the net worth, `passiveIncome` is
  non-null there), so it renders its figures; Base di calcolo does not, because «Spese annue 0 €» would be the second
  name of an absence. Until then this state dropped the whole grid and linked nowhere. Pinned by
  `e2e/fire.degraded.spec.ts` (the degraded account has no cashflow rows, whichever pension scenario it holds).
- **The three charts' legends are `SeriesLegend`, their targets neutral ink dashed, their accessible names hue-free**
  (2026-09-22): bear/base/bull are chart SLOTS (4 / 0 / 1, `SCENARIO_SLOT`), and on a themed palette the bear is not
  red — the aria-label used to say «Bear (rosso)» while the fixture painted it green. Recharts' `<Legend>` measured
  3,11:1 and 3,77:1 on the tile. The FIRE-year markers of the Scenari chart are ONE per distinct year
  (`buildFireYearMarkers`, «FIRE Base · Bull»): three labels on one x overlapped and clipped. Whole euros in every
  projection tooltip; the axis ticks read `850k €`, since `formatCurrencyCompact` puts the euro after the figure.
- **No confetti** (2026-09-22): the one-shot burst inherited from the old FireReachedBanner is gone with its five
  hexes and with `shouldReduceMotion` (`celebrationUtils` keeps only the once-per-milestone record for the savings
  badge). A reached target is the verdict's sentence — the product reports, it does not cheer.
- **ONE expense figure for the number, the verdict and the chart**: `computeAnnualCashflowData` (the last full year, else
  the running year annualized — the Base di calcolo aside says which). `buildFIREData`'s own `metrics.annualExpenses`
  reads the last full year ONLY and is not used for the number: on an account with no last-year rows it is 0, and the
  page called the number «non calcolabile» beside a projection it kept drawing (caught by Playwright on the base
  fixture). `buildFIREData` still feeds the runway and the cashflow history.
- **The page reads FOUR keys in parallel and computes the rest in memory** (2026-09-29): `useAssets`,
  `useSettings`, `useSnapshots` and the expenses — and the pure twins in `fireService.ts` do what the readers did:
  `selectExpensesBetween` is `getExpensesByDateRange` on the list (both ends included, the same instants),
  `computeLastYearExpenses` is `getAnnualExpenses` (which stays, for the PDF, implemented on the twin),
  `computeAnnualCashflowData` is the retired `getAnnualCashflowData`, `buildFIREData(snapshots, expenses, …, now)` the
  retired `getFIREData` (the window from eleven months before the first snapshot to the end of the last). Until then
  the Calcolatore chained three round trips — assets → snapshots + last year → the snapshot window — and the What If
  and Coast tabs read the same ranges on keys of their own. The history is a `useMemo`, not a query: a lock flip
  moves `currentNetWorth` and it recomputes in the same render (the `keepPreviousData` the query needed is gone with
  it). A failed read is the expenses key's `isError`: the three tabs' notice. `__tests__/fireCashflowInMemory.test.ts`
  pins the twins.
- **The expenses are TWO WINDOWS of MOVEMENTS, not the collection** (2026-09-30, `fireWindows` in `lib/utils/expenseWindows.ts`;
  the rule in doc/guide/cashflow.md § Expenses by window; since 2026-11-23 each window is read through `useExpenseFlows`,
  closed months as the aggregated rows of the monthly totals, doc/guide/cashflow.md § Monthly totals). `recent` — January of last year to December of this one —
  is what `computeAnnualCashflowData` and `computeLastYearExpenses` read, on all three tabs (`useExpenseFlows`
  with the same key, so Coast and What If read nothing after the Calcolatore); it closes on December and not on this
  month because the history reads up to the month of the LAST snapshot, which the server stamps, and a device whose
  clock is behind would otherwise lose it. `older` — from eleven months before the first snapshot
  (`FIRE_HISTORY_LOOKBACK_MONTHS`, the constant `buildFIREData` reads too) to one millisecond before `recent` —
  exists only when the history reaches further back, is asked for once the snapshots say where it starts, and feeds
  the «Dettaglio» alone: `historyExpenses` is the two lists joined (disjoint and contiguous, no row twice), the grid
  no longer waits for the snapshots, and `FireDettaglio` takes `loading` and shows its own skeleton until the history
  is in — a wait is not the «no history» readings. Since the totals the history is ONE list from the first month to
  December (`olderAndRecentExpenses`), not two joined. A failed read of either window is the tab's notice. Until then the
  page read the whole collection (1547 rows on the owner's account against 1299 + 48). Pinned by
  `__tests__/expenseWindows.test.ts` (the number and the history on the windows against the whole list, a last
  snapshot ahead of the device's clock included).
- **The lock switch saves on change** (optimistic `setRespectPensionLockIn`, reverted on error, disabled while
  pending and in demo with the reason in visible copy) and is NOT part of `hasUnsavedChanges`; the form keeps the SWR,
  the residence, the INPS age and the RITA hypothesis behind an explicit save. The config-first collapse (`useRef`
  seeded, never keyed on the transient `hasUnsavedChanges`) is unchanged; the effects that seed it defer their
  `setState` with `setTimeout(…, 0)`.
- **The fan's verdict is pure** (`resolveFanVerdict`: the deterministic base year when it lies inside the simulated
  horizon, else the horizon and `onHorizon` says so), read by the Traguardo footer and the chart's `aria-label`;
  `FireFanChart` renders no prose. Both charts take `height="100%"` inside `relative flex-1 min-h-[240px]` with an
  `absolute inset-0` box (the EvoluzioneTile technique): a Recharts `ResponsiveContainer` with a percentage height
  needs a definite parent, and the prop type is a template literal (`number | \`${number}%\``), not `string`.
- **Every FIRE tab reads and writes with `ownerId`, never `user.uid`** (fixed 2026-08-25 on all four tabs: Calcolatore,
  Coast, What If, Monte Carlo — Obiettivi already did). The React Query keys were namespaced by `ownerId` while the
  functions took `user!.uid`, so a guest on a shared account saw their OWN (empty) FIRE data and saved settings on
  their own doc. `enabled: !!user && !!ownerId` gates every query; `ownerId!` is safe past that gate. **The Coast
  form's hook was the one WRITE that sweep missed** (`useCoastFireSettingsDraft`, until 2026-09-23): it took both ids
  and wrote under the viewer's — a hook that takes a `userId` beside an `ownerId` is the tell; it now takes `ownerId`
  alone (doc/guide/fire-coast.md).
- **`PageContainer` (1920px) on every FIRE tab** (Obiettivi joined on 2026-08-26, the last of the five; the `width` prop went on 2026-09-06). Every
  propagated tab loads as `TileGridSkeleton` with its own cells (`FireCalculatorSkeleton`, `GoalsSkeleton`,
  `WhatIfAnalysisSkeleton` and `MonteCarloSkeleton` are gone).
- **The passive income at the FIRE year is nominal and never stands alone** in the verdict: beside today's expenses
  with the inflation named («2300 € al mese di oggi, 2667 € del 2032 con l'inflazione al 2,5%»), or one figure when
  inflation is 0. A projection carries no sign colour; the only signed figure on the page is the current withdrawal
  rate over the SWR, in the Reddito passivo tile.
- **The form re-seeds from the SAVED values only when they change** (`lastSyncedFormRef`): the lock switch saves on
  its own and refetches the doc, and a refetch that changed nothing the form edits must not wipe a typed SWR. The
  `fireData` query keys on `currentNetWorth`, so it uses `placeholderData: keepPreviousData` — without it a lock
  flip or the residence switch dropped the whole tab to the skeleton mid-interaction. Every write restates
  `respectPensionLockInFire` from the local state, because the cached `settings` it spreads can lag a lock save.
- **A chart slot is not a text colour, here either**: the scenario labels of Parametri (and the Scenari rows) are
  muted text beside an 8px swatch in the slot. **No sign token on a projected figure.** The year-by-year table was
  dropped on request (2026-08-25): the Scenari chart and tile already carry what it listed. **A caption is a fact, so
  it takes the full muted ink** (2026-09-22): `text-muted-foreground/70` measured 2,60:1 in light on the thirteen
  captions that carry the window and the rule («124 € al mese», «fondo pensione bloccato escluso»). The muted token
  itself measures 4,38:1 on the tile in the default light theme — a `doc/guide/temi.md` debt, not this page's.
- **The Parametri form says an out-of-range value AT the field** (`aria-invalid` + `aria-describedby` on the SWR and
  the INPS age, the help line turning into the bound in `text-destructive`), and the toast on «Salva» repeats it in
  the product's term (SWR, never «Withdrawal Rate»). The Parametri trigger names the scenarios' growth in words
  («crescita bear 6%, base 8,3%, bull 11,1%» on a 60/40 with the defaults): «4/3,5 · 7/2,5» was a code. The Traguardo's chip reads «del numero FIRE»
  once the target is reached («verso FI» is a direction), and the progressbar's `aria-valuetext` says the true share
  where `aria-valuenow` is capped at 100.
- **«Età obiettivo» is a tile on a third row, and its three figures are inverses of what the page already computes**
  (2026-10-04, E1, `doc/fire-ipotesi/README.md` § 10.5 RS5–RS9, `lib/utils/fireTargetAge.ts`,
  `components/fire-simulations/tiles/EtaObiettivoTile.tsx`): the saving the Base needs to reach FIRE within the target age
  (RS7, a bisection on the SAME `calculateFIREProjection` call the verdict names — a `walk(savings, expenses)` closure in
  the tab, so bridge, pensions and tax are in; rounded UP to 100 €, 0 = Coast), the saving that lets nine paths in ten
  arrive (RS8, `solveSavingsForTail` unchanged with `targetYears = T` on the Ventaglio's own `runFan`; never below today's
  saving, it only looks for an extra) and the plan expenses today's saving allows (RS9, rounded DOWN to 100 €). The
  **target age is ONE for the page**: `coastFireRetirementAge`, written by Coast › Ipotesi and by the Calcolatore's
  Parametri («Età obiettivo», same bounds as Coast: an integer above today's age, at most 100), so a save from either
  tab moves the other. The tile and the personal SWR read the age TYPED in the Parametri (a preview like the SWR; an
  invalid typed age falls back to the saved one); without `userAge` the tile says where to write it and links to Coast.
  The summary is computed from a `useDeferredValue` request: RS8 is ~14 runs of the fan (≈0,4 s measured on the cloud
  container, 1.000 paths, 30 years), so an edit paints first and the three figures always come from ONE request.
  Grid: Traguardo 5×2 · Base 7 · Reddito 4 · Scenari 3, then Età obiettivo 12 and, since W1, Sensibilità 12; a phone reads it after Scenari, a tablet
  last (Reddito stays beside Scenari).
- **The personal SWR is proposed, never imposed** (E1, D-S4, RS5, `solvePersonalSwr` in `sustainableWithdrawal.ts`): under
  the SWR field of the Parametri, «SWR personale 4,3%: 9 simulazioni su 10 reggono 30 anni di prelievi (portafoglio
  target, scenario Base, costi compresi)» and «Usa 4,3%», which only types the value into the field (a preview, then
  «Salva»). It is RS1–RS3 on a PURE plan — capital 1, no inflows, no pensions, no tax (the FIRE number counts those apart) — on
  the page's weights, the Base market, the saved correlations and spread, `assumptions.cost.total`, 10.000 paths,
  `MONTE_CARLO_SEED`, horizon `clamp(90 − age, 10, 60)`, step 0,001 (= the rounding down to 0,1 points). Computed only
  while the Parametri are open, from a deferred request (≈0,4 s at 30 years, ≈0,65 s at 60 on the cloud container).
  With a leverage that ruins more than one path in ten on its own, no rate reaches 90% and the line says so.
- Playwright locates the tiles by `role=region` + `aria-label` («Traguardo FIRE», «Base di calcolo del FIRE», «Reddito
  passivo sostenibile», «Scenari di mercato», «Età obiettivo»), the verdict by «Verdetto sul FIRE», the view switch by `role=group`
  «Vista della proiezione» (`aria-pressed` buttons), the switch by its `aria-label`, the two disclosure triggers by
  their VISIBLE text (`/^Parametri/`, `/^Dettaglio/` — no `aria-label`, so «Anteprima non salvata» is part of the
  name); the hero is `p:has-text("Numero FIRE") + span`, never «the first mono span» (the reading comes first). The
  Distribuzione's histogram is `[role="img"][aria-label*="Distribuzione dell'anno FIRE"]`, its method trigger the
  button «Come si calcola: Distribuzione dell'anno FIRE». The 390 guard opens Parametri, Dettaglio, the Ventaglio and
  the Distribuzione (the view with the most text) before measuring `main`.

## K1 — patrimonio e portafoglio (2026-10-04, doc/fire-ipotesi/README.md § 11)

- **The five simulating tabs start from the PORTFOLIO** (Calcolatore, Coast, What If, Monte Carlo + Spesa sostenibile, Proiezione), not from the net worth. `lib/utils/fireCapital.ts` (`resolveFireCapitalDetail`, `resolveFireCapital`) is the ONE reading: **RK1** the portfolio is the instruments whose `allocationRole` is `tradable` or `frozen` in the seven classes; **RK2** Liquidità sits in it only up to its effective Allocazione target (percentage `t`: `C_in = min(C, t/(100−t)·N)`, fixed amount: `min(C, F)`, no target: all of it); **RK3** the cash to invest `L` is the Liquidità of the `excluded` accounts (a negative balance lowers it) plus the excess over the target of the included ones — an `excluded` instrument that is NOT cash stays out and is declared; **RE1** (EF1, 2026-10-05, replaces K1's RK4; doc/fire-ipotesi/README.md § 14) the capital is `P + U`, `U = max(0, L − F)`, `F` = `fireEmergencyFund` in EUR (the cash the user keeps outside as an emergency fund); no fund set = `U = 0`, all of `L` stays out; a fund above `L` enters nothing (RE3, declared, the portfolio is never cut); `U` is a year-0 deposit on the target weights, no flow in the engines. **RE5**: a legacy `fireCashToInvestPct` = `q` with no fund saved reads as `F = (1 − q/100)·L` on today's `L`, and is fixed in euro (and the share deleted) by the first «Salva» of the Calcolatore's Parametri.
- **The weights carry no `E_c` any more** (RK5, `weightsForFireCapital` in `monteCarloWeights.ts`; `seedWeightsFromTargets` stays for its tests and for the no-value-function path): `w_c = t_c`, a fixed-amount cash target takes `C_in / capital`. Before K1 an excluded cash account diluted the weights (70/30 became 63/27/10).
- **RK6**: tax profile, liquid part and the recurring costs (`resolveClassCosts(…, { legShare })`) read the same per-leg share of what enters the capital; an excluded cash account contributes its part of `U` only (RE2: factor `U / L`).
- **RK7**: `FireAssumptions.capital` (+ `weightSeeds`, the targets and holdings seeds on that capital) is the only source — Monte Carlo and Proiezione no longer call `computeSimulatedCapital`, `seedWeightsFromTargets` or `weightsFromHoldings`; `computeSimulatedCapital` stays for Impostazioni › Simulazioni.
- **Where `F` is set**: the Calcolatore's Parametri («Fondo di emergenza (€)», next to «Spesa del piano», always visible: a fund typed can exceed `L`), PREVIEWED in every tab until «Salva» (`useFireAssumptions(…, { emergencyFund })`; a number, `null` = emptied, absent = the saved one). Under it `describeEmergencyFund` says what stays as fund (with the months of the plan's expense, RE4, text only, never saved), what enters, the shortfall in `text-warning-foreground` (RE3) and, for a derived value, «Calcolato dalla quota del 50% salvata prima: salva per fissarlo in euro» (form flag `fundDerived`). Impostazioni › Parametri del piano declares it read-only («Fondo di emergenza»).
- **The line** (`describeCapitalBreakdown`, the same string in six tabs and under «Capitale iniziale» in the two Parametri tiles): «capitale 430.000 € (portafoglio 400.000 € + 30.000 € di liquidità oltre il fondo; fuori: fondo di emergenza 30.000 €, Immobili 250.000 €, Crypto 10.000 €)»; with no fund set «capitale 400.000 € (portafoglio; fuori: Liquidità 60.000 €, …)».
- Obiettivi keeps the instruments assigned to each goal; the runway history stays on the FIRE net worth (facts, not hypotheses).

## F1 — flussi datati (2026-10-04, doc/fire-ipotesi/README.md § 12)

- **ONE model of dated flows** (`DatedFlow`, `types/assets.ts`; saved in `fireDatedFlows`, at most 20; validation in `lib/utils/datedFlowValidation.ts`, shared by the dialog and the save): recurring expense/income, lump in/out, anchored to a year, an age or the FIRE year (`afterYears`, recurring only), in today's euro or fixed nominal (a fixed one needs an end). The Calcolatore's Parametri carries the section «Flussi nel tempo» (`FireDatedFlowsSection` + `DatedFlowDialog`, a PREVIEW until «Salva», `form.datedFlows`), the state pensions listed read-only after the flows (D-F4: they stay in Coast FIRE › Ipotesi).
- **`lib/utils/datedFlows.ts` is the ONE reading** (pure): `resolveDatedFlows` (RF1: windows from the year offset, the age needs `userAge`, an excluded flow carries its reason), `buildFlowSchedule` per scenario (its own π: `savingsDelta` RF3, `lump`, `needDelta` RF4, `horizon`), `flowsRequirementAdjustment` (RF5). `useFireDatedFlows(draft?)` is the hook (settings + assets + the instalments of the «Mutuo» tile) the Calcolatore (draft) and Coast (saved list) share.
- **The permanent part of the flows starts the year they stop changing (RN6, FC-NF, audit H4)**: in `FlowSchedule.horizon` a recurring flow's start counts as `first − 1`, so an income forever from the FIRE is `δ/SWR` (350.000 € for 6.000 € on 20.000 €, not 351.290) and a net pension and the same income dated from the same year give one requirement; ends and lumps as before.
- **THE RULE of the requirement with flows (RF5, D-F7)**: the flows are SUMMED to `resolveFireRequirement`'s base figure — temporary parts at the real return, the permanent part (equal for every year after the last start/end `J`) at the SWR, a year's surplus of income over the need is NOT reinvested (`max(0, E − P + n)`), outflows carry the tax multiplier. Never extend the backward walk of `buildCoastFIRERetirementNeeds` to the last flow: with a real return above the SWR that LOWERS the requirement (a child would take it from 750.000 to 732.000 €). Without flows the figure is identical (`flows` absent or empty). A pure extra expense never lowers the requirement. **The flows are discounted at the Base's real return in all three scenarios** (owner, 2026-10-05, `flowsRealReturnRate` on `resolveFireRequirement`, trailing parameter of `calculateCoastFIREMetrics`): at each scenario's own rate a lower return made a future inheritance or rent worth MORE, so with dated inflows the bear reached FIRE before the base (collaudo fixture: 2030 against 2031) — the spending is valued at the SWR, the same in every scenario, and the flows now at one rate too; the scenarios differ in the capital's growth (and Coast in the growth to the target) only. Absent the field, the scenario's own rate: the single-scenario callers (Calcolatore's number, What If, Coast's own tab line on the Base) read the same figure as before.
- **The deterministic walk (RF6)**: `calculateFIREProjection(…, flows?: FireFlowsInput)` — the year-0 lump is starting capital, the saving of year t gets `Δs_t` until FIRE, lumps enter EVERY year (also after FIRE, like the fund), a negative move sells at the portfolio's gain share (`applyCashMove`, no tax in the accumulation), the capital may go below zero. `calculateFIRESensitivityMatrix` takes the same list (it varies expenses and saving, not the flows). Età obiettivo and the lever read it through `fireWalk`.
- **«Già nel Cashflow di oggi»** (D-F6): a recurring flow active today is already in the saving, and in the plan's expenses ONLY when those come from the Cashflow (`planExpensesFromCashflow` = `expenses.origin === 'cashflow'`); typed by hand, the flows add on top (the Parametri help says to type it without the mortgage).
- **The mortgage** is linked, not copied (D-F5): `mortgageFlowSchedule(summary)` (`mortgageSummary.ts`, beside `projectPayoff`; `MortgageSummary.instalment` is the amount the payoff runs on) gives the instalment × the months that fall in each calendar year, from the next one to the projected end; `never` / no instalment → the flow is excluded with its reason.
- **Coast (RF9)**: the requirement at the target age is RF5 with `T` = the target (FIRE-anchored flows start there); before it only the LUMPS count (D-F11), discounted to today; the portfolio line of the chart carries them grown, and `resolveCoastPace` takes an optional `savingsDeltaReal` (RF3 in today's euro).
- **Where the user sees it**: Base di calcolo row «Flussi nel tempo» («spostano il FIRE dal 2034 al 2029» = the Base year of the same walk with an empty list against the real one), a sign per lump on the Scenari chart (tooltip names it), «· 4 flussi datati» in «Ipotesi usate» of the Calcolatore and Coast, Impostazioni › Parametri del piano «Flussi nel tempo». F2 adds Monte Carlo and Proiezione to the clause and the read-only line under «Capitale iniziale» («Flussi nel tempo: 4 (quelli dal FIRE partono dal primo anno)», link to the Calcolatore's Parametri); What If reads them too (F3, below): «prima» is the plan with the saved flows, the clause is in its «Ipotesi usate» line.

## F2 — flussi datati nei motori stocastici (2026-10-04, doc/fire-ipotesi/README.md § 12, RF7, RF8, RF10)

- **The engines take `flows?: DatedFlowsInput`** (the resolved list + `planExpensesFromCashflow`), never a schedule: each engine builds `buildFlowSchedule` + `buildFlowYearTables` from ITS scenario's inflation, once per run (`flowTablesFor` in `monteCarloService.ts`), so one list serves the three scenarios. Absent or empty → the engine of before, float for float (tests pin it on a seeded run).
- **Ventaglio (RF7, `runAccumulationSimulation`)**: per year ONE move = `(saving + Δs_t while the path saves) + L_t` summed like the walk sums it, so at zero volatility a path is the deterministic Base curve (F18: the Distribuzione puts every path at the walk's year). Lumps enter every year, also on the fan after the FIRE. The retirement ledger («dal FIRE in poi») reads the need from the PATH's own FIRE year (`needFor(fireYear)`): a FIRE-anchored flow starts after each path's FIRE, a lump in lands after the return (and is basis), a lump out leaves with the withdrawal after the `max(0, …)` floor. The basis follows the moves only while the ledger still shares the accumulation.
- **`runBaselineProjection(baseline, { years? })`** (whatIfService.ts) returns the Base walk of the saved plan, its FIRE year and `fireNumberToday` (the Calcolatore's requirement of today). With `years` the walk runs exactly that long, past the FIRE years (T6: the Proiezione's threshold series, `resolveProjectionFireSeries`); without it, as before (What If, «Dopo il FIRE», Obiettivi unchanged).
- **Monte Carlo (RF8, `runWithdrawalLedger` via `ledgerSchedule`)**: «if I stop today», `T = 0` (T5: `MonteCarloParams.startYear` = the Calcolatore's FIRE year, the tables read at `T + s` and brought to today's euros, doc/guide/fire-monte-carlo.md; `FIREProjectionYearData.baseCostBasis` exists for it): a FIRE anchor opens in year `1 + afterYears`; order inflow → return → `+ L⁺_s` → withdrawal `max(0, W·(1+π)^s + n_s − P_s) + L⁻_s`, grossed up for the tax. The tables live in the per-`params` schedule cache, so Spesa sostenibile replays `W` on the same factors with the flows in (S5 holds exactly, F19); the personal SWR (RS5) stays pure, no flows. The unleveraged comparison run reads the same flows (it spreads the same params).
- **Proiezione (RF10)**: the lumps land every year, `Δs_t` only while the saving is paid (`t ≤ savingsYears`), a FIRE anchor does not exist (no path ever reaches FIRE with `withdrawalRate: 0`); the lumps of the running year join `startValue`.
- **Tabs**: Monte Carlo and Proiezione read the SAVED list (`useFireDatedFlows()`, no draft); `haveRunInputsChanged` / `haveProjectionInputsChanged` compare `datedFlowsSignature` (a `Map` does not survive `JSON.stringify`), and the first auto-run waits for `isLoading` of the flows (the mortgage's instalments). The Calcolatore's fan gets `flowsInput` (the preview list) like the walk.
- **Cost**: 10.000 × 3 × 50 with leverage, tax and three flows measured 1,5 s for the runs and 1,7 s for the nine sustainable figures in the cloud container, the same with and without flows (2026-10-04).


## F3 — What If «Quando» (2026-10-04, doc/fire-ipotesi/README.md § 12, RF11, D-F9)

- **One field, «Quando (anno)»** in the Evento tile (blank = today). `parseWhenYear` reads it: blank, text or a year not after the running one = today; a year past `maxEventYear` (the 50-year horizon) is held at it and the hint says so. With today the calculation is the year-0 perturbation of before, **identical** (pinned: `calculateWhatIfImpact` with and without `whenYear` return equal objects).
- **A later year leaves today's inputs alone** (`applyScenarioToBaseline` returns the baseline) **and becomes flows on the «dopo» side only** (`buildEventFlows`, euros of today, `indexed`): job loss → a lump out of `lost × months / 12`; purchase / windfall → a lump out / in; cashflow change → TWO recurring flows with a `scope` (`ResolvedFlow.scope`, new): `saving` (RF3 on the saving from that year) and `need` (RF4, forever, in the requirement), so the expense delta never touches the saving a second time. A flow without `scope` (every saved one) keeps touching both.
- **«Prima» is the plan with the SAVED flows** (`WhatIfBaseline.flows`, from `useFireDatedFlows()`), so it agrees with the Calcolatore: the requirement of today through `resolveFireRequirement` with `flows` (even without bridge or pensions), the walk and Coast too. With flows `resolveYearsToFIRE` trusts the walk's own year-0 test (it starts from the capital plus the running year's lumps). The Sensibilità matrix runs on the same saved flows (it still varies expenses and saving, not the flows). Without saved flows every figure is byte-identical to before (pinned).
- **The words**: `WhatIfEvent.calendarYear` (null = today) and `hitToday`; the verdict's event clause says «… nel 2029» / «… dal 2029» only when it is not today, and has no «il patrimonio scende» clause (today's capital does not move); `describeEvent`, the Evento aside and footer and the chart footer name the year; the job-loss decomposition is hidden for a later year (it reads today's saving). «N flussi datati» is in the tab's «Ipotesi usate» line, and the tab waits for the mortgage read like the others.
- **Per-page blind spot**: the Coast block reads the later event as the lump/need it becomes (RF9: only lumps before the target age count, the expense delta lands in the requirement); a job loss in the future is a lump out, not a stop of the saving.

## O1 — goals as dated flows (2026-10-04, doc/fire-ipotesi/README.md § 13)

The `goal` source of `DatedFlow['source']` is now live, but only on the resolved side: `resolveGoalFlows` turns each goal with `countsInFire` into a fixed lump out (RO1) and `useFireDatedFlows` appends it to `resolved`, so Calcolatore, Coast, What If, Monte Carlo and Proiezione read it with no change (the «Flussi nel tempo: N» line and the «· N flussi datati» clause count it). Details in `fire-obiettivi.md` § O1. The What If's baseline now comes from `useWhatIfBaseline` (`fire-what-if.md`).

## H1 — «Il mio piano» (2026-10-05, doc/fire-ipotesi/README.md § 15, RP1–RP10, D-T1–D-T7)

- **ONE block for the plan, at the head of the page** (`FirePlanBlock`, in `app/dashboard/fire-simulations/page.tsx`, above the tab bar): age, target age, plan expense, SWR, emergency fund, dated flows, pensions, pension lock, IRPEF brackets (Coast). It replaces the Calcolatore's Parametri, Coast's Ipotesi and `useCoastFireSettingsDraft`: those are gone, the tabs only READ the plan. One «Salva il piano» (toast «Piano FIRE salvato») and one «Annulla modifiche». **The save writes ONLY the plan's own fields** (`buildFirePlanWrite`, review M1): never `targets`, never a copy of the cached document, so `setSettings` takes its merge branch and a stale cache (second device, the co-owner) cannot bring old targets back or drop `idealAllocation`, `monteCarloMarket`, `dividendCashAssetId`… (`__tests__/firePlanSave.staleCache.test.ts`).
- **ONE draft for six tabs** (`useFirePlanDraft()` in the page, `FirePlanContext`; `lib/utils/firePlan.ts` is the pure side: `planFormFromSettings`, `validateFirePlan`, `buildPlanOverlay`, `buildPlanPayload`). Every tab reads the settings through `useFireSettings()` = the saved document with the VALID edits laid over it (`applyPlanOverlay`; `overlay === null` when nothing is dirty, so the saved object keeps its identity): a typed expense or SWR reaches the six tabs, the «Ipotesi usate» line and the verdicts at once, labelled as a preview; «Annulla» takes it back everywhere. The draft lives with the page (a tab switch keeps it), is keyed by `planSeedKey(settings)` (a refetch that changes nothing the plan edits keeps what was typed; a save re-seeds) and is lost on reload.
- **Opens by itself ONCE per visit** when the plan is unwritten (no SWR, no age, an incomplete pension); otherwise closed. A tab's empty state points at the missing field with `focusField` (opens the block, scrolls, focuses; ids in `FIRE_PLAN_FIELD_IDS`). Each field carries an «Agisce su» line (`FIRE_PLAN_AFFECTS`).
- **The age is declared HERE** (`userAge`, `coastFireRetirementAge`): the Settings page no longer writes `userAge` (it was removed from its payload and from the allocation snapshot key); the IRPEF brackets moved to `components/settings/TaxBracketsTile.tsx` on the same field (`coastFireTaxBrackets`).
- **Fields cleared are removed** (`userAge`, `plannedAnnualExpenses`, `fireEmergencyFund`: key present, value `undefined`, `setSettings` merges); the legacy `fireCashToInvestPct` is converted by the first save (`derivedFund`, RE5).
- **Known limits**: the Monte Carlo and Proiezione «Prova» forms are seeded once per mount, so the plan's draft does not re-seed them live (the Stale-Run Rule is only partly covered there); the read-only «Scenari» tile of the old Parametri is gone until H2 (the «Rendimenti» chip).

## H2 — «Ipotesi usate» in chip and the Base di calcolo as a ledger (2026-10-05, doc/fire-ipotesi/README.md § 15, RC1–RC5, RB1–RB4, D-T8, D-T9)

- **Two rows above every verdict** (`FireAssumptionsRow`): the capital line («Capitale 430.000 €» + `describeCapitalBreakdown` in a smaller body, `describeCapitalRow`) and four chips — Rendimenti · Costi · Spesa · Flussi (`describeReturnsChip`, `describeCostsChip`, `describeExpensesChip`, `describeFlowsChip`; `describeFireChips` orders them). A chip is a pill button (`data-testid="fire-chip-<id>"`, 44px on touch) that opens a `Popover`: the detail in sentences and where to change it. It filters nothing. `describeFireAssumptions` is gone.
- **What each says**: Rendimenti «Rendimento Base 6,6% · reale 4,5%» (popover: weights origin, Bear/Bull, inflation, leverage if > 1; link to Impostazioni › Simulazioni); Costi «Costi 0,36%» / «Nessun costo» (the three readings of § 9; «Attiva il bollo» when it is off); Spesa «Spesa 25.200 €» (origin: plan, Cashflow year, none); Flussi «Flussi 4» / «Flussi: nessuno» (the flows in use as sentences and the excluded ones with the reason). **Obiettivi** (`view="goals"`) say «Flussi: solo nell'Effetto sul FIRE». The two «Il mio piano» links call `useFirePlan().focusField` (the block opens on the field, the tab stays); outside the page they fall back to `?piano=`.
- **A chip with nothing to say is left out** (costs not computed yet, no expenses, count not set): never a «—» (RC5). The tabs lay the flows on the assumptions with `withFlowsDetail(assumptions, resolved, excluded)` (count + the popover's lines).
- **Base di calcolo = a telescopic ledger** (`lib/utils/fireBaseLedger.ts`, `buildFireLedger`): R0 = expenses ÷ SWR → + withdrawal tax → + state pensions → + locked pension fund → + dated flows = R4 = `requirementToday.withBridge.requirement`. Each row is the difference of two successive `resolveFireRequirement` calls with one more ingredient, printed as the difference of the ROUNDED cumulatives, so the printed rows add up to the printed number to the euro. The order is declared (an interaction goes to the step after it); the steps carry a sign and NO colour; an ingredient that does not enter prints «—» and its reason. «Risparmio annuo» sits apart below the total (it moves the year, not the number). The capital, expenses and SWR rows are gone («Capitale e spesa: vedi Ipotesi usate»); the reading is `describeLedgerReading` («Il numero FIRE parte da 720.000 € (spesa ÷ SWR); tasse, pensioni e flussi lo portano a 606.961 €.»).

## W1 — What If and the Sensibilità (2026-10-05, doc/fire-ipotesi/README.md § 16)

- The Calcolatore's grid has a ninth cell: **Sensibilità**, 12 columns under Età obiettivo (a phone reads it after Età obiettivo, a tablet last). It is the What If's tile
  moved (`whatif/tiles/SensibilitaTile.tsx`) with `calculateFIRESensitivityMatrix(…, flows, pensionBridge, honest)`, so the outlined cell is the year the verdict names.
  The reference expenses are session-only. Empty state: `describeEmptyTiles().sensitivity`.
- The Dettaglio's «Reddito passivo» series is rescaled to the plan's PREVIEW SWR (`rescaleMonthlyAllowance`): the history is built on the saved rate. The runway
  series stays on the real trailing-12-month spending (not the plan's expense) by design; only its target years and progress follow the SWR.

## NF1 — one FIRE number (2026-10-07, doc/fire-ipotesi/README.md § 19)
- **«numero FIRE» is a reserved name**: it is the Calcolatore's requirement (`resolveFireRequirement`, Base, saved plan) —
  today in the hero, the Base di calcolo and the What If, year by year in the Scenari chart and the Proiezione's
  threshold. Any other figure takes its own name (numero Coast FIRE, «A regime · dal …», Capitale al FIRE, soglia,
  «Spese ÷ SWR» in the PDF, «Progresso su spesa ÷ SWR» in the historical runway) and, where it could be mistaken for it,
  a line saying it is not the Calcolatore's. The glossary is § 19.1 of the dossier: a new figure goes there first.

## CG-A — capital run out and FIRE beyond the horizon (2026-10-09, doc/fire-ipotesi/README.md § 21, RE1–RE10)
- **The walk does not change** (RF6 still lets the capital go below zero); only the reading does. `lib/utils/fireDepletion.ts` is the ONE
  home: `findDepletion` (RE1, the calendar year the series first reaches ≤ 0; null when the start is already ≤ 0), `depletionCause`
  (RE2, the biggest fixed-year `lumpOut` of that year), `clipDepletedSeries` (RE3: 0 in the depletion year, `null` after, the axis
  stops at zero, a dot in the series' colour on the year, «esaurito nel {anno}» in the tooltip and the `aria-label`),
  `quotaAtTarget` / `formatQuota` (RE5, D-CG8: `max(0, W_T) / N_T`, whole percent TRUNCATED, «100%+» when the series reaches the FIRE
  within `T`), `targetYearsOf` (the saved target age, or `DEFAULT_FIRE_TARGET_AGE`, against the plan's age).
- **Verdict**: when the Base runs out before any FIRE year, `buildFireVerdict` opens with «Il capitale si esaurisce nel 2032 con
  Acquisto Casa (41.777 €).» (or «… per le uscite del piano.»).
- **Out of the horizon (`baseYearsToFIRE === null`) with the target age known** the tiles measure the share of the FIRE number at
  that age: the Sensibilità cells (`calculateFIRESensitivityMatrix(…, targetYears?)` adds `quotaAtTarget` per cell and `byQuota`
  on the matrix; absent = the matrix of before, byte for byte) and the Scenari rows (`ScenarioRow.quotaLabel`, each scenario its own
  series). Without the target age they stay as before plus «Imposta l'età obiettivo in Il mio piano …».

## Per-page blind spots
- **After a depletion the chart ends, even if the saving would cover the debt later** (CG-A, D-CG7): the walk is unchanged, a path that came back above zero is not shown because after the run-out it is no longer a credible story.
- **The share at the target age is truncated, not rounded** (D-CG8): 99,6% reads «99%», never «100%»; «100%+» only when the series reaches the FIRE within the target age.
- **Dated flows** (F1): deterministic (the same in every path); amounts are NET and typed by the user; the surplus of a year of income over the need is not reinvested; no tax on what the accumulation sells; a linked mortgage changes the FIRE year by itself when an instalment is settled or the TAN changes (that is the point); a flow anchored to an age is excluded without `userAge`; an age anchor on a typed Coast draft age is not previewed (the saved age counts); the stochastic engines read the SAME deterministic flows in every path (no probability on an inheritance), the Ventaglio's FIRE-anchored flows follow each path's own FIRE year while Monte Carlo starts them in year 1, and the Proiezione ignores them.
- **With no emergency fund set, the cash outside the portfolio does not count, and the year FIRE moves away** (K1, rewritten by EF1, 2026-10-05): it is declared in the line («fuori: Liquidità …») and the fund is set in Parametri (0 € = all of it enters). Not a bug: the portfolio is what the target weights describe. A fund larger than the cash outside enters nothing and the field says it is not covered.


- **FIRE › Calcolatore › Età obiettivo / SWR personale** (E1): the figures are the DETERMINISTIC Base walk's, so they move with the expenses of the last full cashflow year like the verdict does; RS8 never goes under today's saving and reads the Ventaglio's seed (a different `FAN_SEED` would shift it by a few hundred euros); the personal SWR is a pure-plan rate (no pensions, no tax, no inflows): the FIRE number that uses it counts those apart, so do not compare it with the Monte Carlo tab's «Spesa sostenibile», which includes them; RS8 needs the target within the Ventaglio's horizon (40 years): beyond it the tile shows «—» for that figure.
- **FIRE › Calcolatore**: «FIRE nel {anno}» is the BASE scenario of a deterministic walk on the last full cashflow year (or the running year annualized, said in Base di calcolo) — changed expenses read stale until the year closes; a target reached «today» prints no passive-income clause, the Scenari rows say «oggi · già raggiunto» and the Scenari chart draws no FIRE marker for it; the fan runs on every Calcolatore mount since 2026-10-05 (the Ventaglio is the default view), the probability lives in the Traguardo footer; **the fan is seeded** (since 2026-09-24): two openings show the same thousand paths and the same distribution — not a frozen cache, a fixed seed — while the Monte Carlo tab's «Esegui» still draws anew; **the Distribuzione's percentiles are nearest-rank** and can differ by a year from what the fan's bands suggest; **the number is net of the state pensions and gross of the tax only where the inputs exist** — a pension saved in Coast FIRE without a saved age is OUT (the Base di calcolo row says it), a portfolio with no EUR PMC pays no modelled tax (the row says it), and an instrument with no PMC counts as basis, so a foreign position before its backfill understates the tax; the tax reads the gain share at the FIRE year of the deterministic walk (basis = today's + savings + the fund), so a rebalance that realises gains today lowers tomorrow's estimate; the pension's net figure is the Coast tab's (IRPEF brackets on the real-at-start gross), one year of bridge whatever the month; the median of the paths can land AFTER the deterministic base year (volatility drag: the arithmetic-mean return of the walk overstates the median path) and the reading says «dopo il base»; the lever's «servirebbero +X € l'anno» is rounded up to 100 € and re-run, so a smaller figure may also work; «dal FIRE in poi» withdraws the expenses less the state pensions and plus the tax, where the inputs exist (see the ledger bullet) — it understates nothing a saved pension or a tax basis would change; `getFIREData` still runs for runway and history but its `metrics` are ignored; the fan is unavailable without an allocation in the four MC classes; the pension-lock switch is optimistic (a failed save reverts with a toast), disabled in demo; Parametri reopens on every unsaved edit; the bridge number can stay put while the SWR moves (the pension floor binds) — the caption's «senza il vincolo sarebbe» is the figure that moves; the parameter inputs are native `type=number` and print `3.5` with a dot, a limit of the control the it-IT figures around it do not share; Recharts logs «The width(-1) and height(-1) of chart should be greater than 0» once when the Scenari or the Ventaglio mounts (the absolute box measures 0 on the first layout pass, then the chart draws) — seen in every Playwright run, harmless, the Distribuzione view (hand-written SVG) logs nothing.

## Composizione mobile

> **Fork (tenth realignment, T5, 2026-10-17):** the composition is upstream's on the five tabs; the fork's own surfaces are not part of it (D-UP4). In the Calcolatore the rows are Base di calcolo, Reddito passivo and Scenari (the Scenari keep the fork's chart and legend) and, **since 2026-10-18 (mobile-light C, D-CU10), the fork's Età obiettivo and Sensibilità as the last two rows** (`fire-eta`, `fire-sensibilita`; no strip cell; at 1440 two full-width tiles, as before), «Il mio piano» is the block above the tabs and «Ipotesi usate» (`FireAssumptionsRow`) sits above every verdict **at 1440 only: below `desktop:` the head of the page is composed (M3, below)**. The Monte Carlo, What If, Coast and Obiettivi notes in their own guides say what each tab leaves out.

Composed on 2026-10-15 (its spec, retired on 2026-10-16, is in `git log -- doc/mobile/`; the primitives and the sample page are Hall of Fame's, doc/guide/hall-of-fame.md § Composizione mobile). The rules are DESIGN.md's (§ 5 → Small-Screen Composition: The First-Screen, Lifted-Figure, Closed-Row and Binding-Clause Rules); here is what the page and its Calcolatore do with them. **The page-wide rules of the five tabs** («One controller per tab», «The curve yields», «The lock is the scope line», «The four builders cut at their first full stop», «Taxes and pensions») each follow the item they belong to; every other item is the Calcolatore's. Coast, What If, Monte Carlo and Obiettivi each in their own guide's § Composizione mobile.

- **The head of the page, M3 (2026-10-18, doc/contributi-upstream/composizione-mobile.md § 5, D-CU13, D-CU14)**: below `desktop:` «Il mio piano» is the system's closed row (`TileRowShell`, `id` `fire-piano`, 52px) with its aside in WORDS — «salvato nel profilo», or the amber «Anteprima non salvata» in the label — never a figure; remembered per device in `mobile-sections:fire-simulations:piano`, ONE memory for the six tabs (the block lives outside the panels). The hook's `open` still rules RP5 (a plan not written opens the row once per visit) and the chips' «Il mio piano» links (`focusField`): the row is open when the hook OR the memory says so, closing clears both. «Ipotesi usate» is not drawn above the verdict: `FireAssumptionsRow` returns `null` below `desktop:` and the verdict's `scope` carries `FireVerdictScope` — the lock line first when the tab has one, then «Ipotesi: Base {r}% reale, costi {c}%» (`describeFireScopeLine`, the chips' own figures; the Traguardi say «Base {r}% reale» only) and «Dettagli», a 44px button that opens ONE popover with the capital, its breakdown and the four chips' label, sentences and links. All six tabs, Proiezione included (its rows stay plain tiles until C). At 1440 nothing changes. Specs: `e2e/fire.mobile.spec.ts`.
- **THE tile**: Traguardo (`fire` tab), first in the DOM at every width, open and never a row (THE tile stays outside the sections controller: DESIGN.md → The First-Screen Rule); its plot at 120px below `desktop:`.
- **The curve yields** (never the reading: DESIGN.md → The First-Screen Rule): below `desktop:` the plot of THE tile sits at 120px (`max-desktop:min-h-[120px] desktop:min-h-[240px]` in `TraguardoTile`, `CoastTraguardoTile`, `ProbabilitaTile`); the reading stays whole. Evento and Obiettivi have no curve (with nothing to yield, a first closed row under the pill is recorded `false`: the `raisedBy` of What If in `perf/mobile-budget.json`).
- **The strip** (`selectFireStrip({ target, passiveIncome })`, `lib/utils/fireSummary.ts`): «Ti mancano» → `gap` (`currency`, the verdict's own first figure) → opens `fire-base`, `null` «già FIRE» on a reached target; «Rendita oggi» → `PassiveIncome.monthly` (`currency`, the Reddito reading's «renderebbe 1375 € al mese») → opens `fire-reddito`. Identity in `__tests__/fireNarrative.test.ts`.
- **Lifted blocks**: none. Nothing lifted: both readings stay whole (a cell may repeat a figure of the open tile's reading, only blocks are lifted — The Lifted-Figure Rule; the comment over `selectFireStrip`). No FIRE tab passes `liftedFigures` or wears `LIFTED_FIGURE_CLASS` — none of `components/fire-simulations/`, `components/monte-carlo/`, `components/goals/` holds either.
- **The rows and their aside, in DOM order** (`FIRE_SECTIONS` in the tab, ids `FIRE_SECTION_IDS` in `fireSummary.ts`, the words `FIRE_CLOSED_ASIDES` in `fireNarrative.ts` — never a figure; the open tiles keep «oggi, al 4%» and «crescita · inflazione»): `fire-base` «spese, risparmio e SWR» · `fire-reddito` «al tasso di prelievo» · `fire-scenari` «orso, base e toro» (owner, 2026-10-15, interactive) · `fire-eta` «cosa serve per smettere» · `fire-sensibilita` «anni al FIRE per spesa e risparmio» (the last two the fork's, 2026-10-18: they leave the plain grid after the stage and enter the index after Scenari, in `FIRE_SECTIONS`; at 1440 each is a `desktop:col-span-12` cell of the composed grid, which is where they already were in the DOM; without expenses Età obiettivo stays a row saying `FIRE_ROW_NOT_COMPUTABLE`; the Sensibilità's «spese di riferimento» input is page state, as before). The cells are the module constants of before (`TRAGUARDO_CELL` …), now without `order-*`: Traguardo, Base, Reddito, Scenari, Età obiettivo, Sensibilità at every width (the phone read Traguardo → Scenari → Reddito → Base until 2026-10-15); `PageRest` right after the Traguardo's cell; «Parametri» and «Dettaglio» stay disclosures after the rows.
- **`binding` clauses and the `scope`**: no segment of `buildFireVerdict` is `binding` — nor of the other four tabs' builders: the lock, the clause that changes the meaning of every figure, is the scope line instead; the sequel waits behind «Il perché»; taxes and pensions stay in the caption (the three page-wide items below, then the Calcolatore's cut). The tab passes `scope={lockScope && <FireLockScope … />}` on both of its branches, `lockScope` = `describeFireLockScope(lock)` only with `sections.compact` (`FireCalculatorTab.tsx`).
- **The lock is the scope line** (DESIGN.md → The Binding-Clause Rule; `describeFireLockScope(lock: FireLock): string | null`, `lib/utils/fireNarrative.ts`: «Modello ponte: fondo pensione escluso fino al 2050», plural «fondi pensione esclusi»): non-null exactly when `isLockStated(lock)` = `lock.active && lock.lockedValue > 0 && lock.unlockCalendarYear !== null` — the ONE predicate of the four builders, the scope and the Coast lock sentence; so the line also shows in the branches whose verdict states no lock sentence (Nulla registrato, Coast «non calcolabile», Monte Carlo without a run), where the lock still shapes what the tab will compute. Calcolatore, Coast, What If and Monte Carlo pass it as `PageVerdict.scope` only with `sections.compact` (`FireLockScope`, `components/fire-simulations/FireLockScope.tsx` — its own module, so the lazy tabs do not pull the Calcolatore into their chunk; Obiettivi passes no `scope`); at 1440 the whole paragraph says it. The lock sentence itself is always in the sequel (`leadLength` stops before it): the scope never doubles it. What If passes `summary.isBridge ? describeFireLockScope(lock) : null`.
- **The four builders cut at their first full stop** (`cutAtFirstSentence(sentence, restLabel)`: the lead is every segment up to and including the first one that ends with «.», `leadLength` only when something follows), in every branch — «Sei già FIRE.», «Proiezione non disponibile.», «FIRE oltre i N anni.», Coast reached, Monte Carlo not run, What If without an event included. The label names the sequel (`fireRestLabel(content, lockStated)`, the Italian list — «orso, toro e il fondo pensione», never a double «e»): the tab's own clause, « e il fondo pensione» when the lock sentence follows, «il fondo pensione» when it is alone, `null` with nothing behind the cut (owner, 2026-10-15, interactive).
- **The cut** (`buildFireVerdict`): the first sentence closes on the year («…ci arrivi nel 2032, a 44 anni.»); **«Da allora il 4% del patrimonio copre le tue spese…» is a sentence of its own, at 1440 too** (until 2026-10-15 «, e da allora»), the lock sentence after it; «Il perché · le spese da allora» (« e il fondo pensione» with the lock). A reached target, a missing projection and a horizon beyond 50 years cut before the lock sentence alone («il fondo pensione») or not at all.
- **Taxes and pensions** qualify the FIRE number but stay in the Traguardo's caption (`captionHonestClauses`), always open — the second branch of The Binding-Clause Rule; the lock goes in the scope.
- **Absences**: a failed read (settings, assets or the expenses) is the whole tab's `ErrorNotice`, decided before the wait (`resolveSurfaceState` in `FireCalculatorTab.tsx`); the wait is the tab's `TileGridSkeleton` — neither has a row, a strip or a scope line. Nothing to compute (no net worth, or no expenses) is «Nessun patrimonio FIRE.» or «Numero FIRE non calcolabile.» (`buildFireVerdict`): one sentence, no cut, and the tab passes no strip. **«Nulla registrato»** keeps the same rows, closed, with `FIRE_ROW_NOT_COMPUTABLE` («non ancora calcolabile») as their aside, the Traguardo open with its action and the scope line still naming the lock; Reddito passivo answers there when it can (a net worth without expenses), as before.
- **The memory**: `mobile-sections:fire-simulations:fire` (`useMobileSections({ route: 'fire-simulations', tab: 'fire', … })`, the key from `mobileSectionsKey` in `lib/utils/mobileSections.ts`) — per device and browser, not per account; absent or unreadable (a storage that throws, a value that is not a JSON array of strings) → the tab's defaults: it passes no `defaultOpen`, so the three rows and «Il perché» (`perche`) start closed. «Nulla registrato» hands the controller the same three rows, so it reads the same memory.
- **One controller per tab** (`useMobileSections({ route: 'fire-simulations', tab, sections })`, `tab` ∈ `fire` · `coast` · `whatif` · `montecarlo` · `goals`): every tab has its own memory (`mobile-sections:fire-simulations:<tab>`) and hands the controller only the rows it renders in that render (`goals-*` conditional, Parametri without a run no row at all); Radix `TabsContent` unmounts the inactive tab, so `dismissed` lives with the tab mounted — a failed read reopens when the tab comes back — and a tab returned to reads only `localStorage`. A tab with zero rows (What If without a base, Monte Carlo without a run, Obiettivi off or empty) renders neither `PageRest` nor «Il resto della pagina». No `SectionSpec` carries `failed` on the five tabs: a failed read is the whole tab's `ErrorNotice`, as at 1440.
- **768 and the landscape stage** (since 2026-10-16; `lib/utils/tabletComposition.ts`, `useTabletComposition` + `useTabletStage`; DESIGN.md → The First-Screen and Closed-Row Rules, AGENTS.md § Tailwind Breakpoints and Responsive Layout — the tablet's spec, retired on 2026-10-16, is in `git log -- doc/mobile/`), on both branches of the tab: at 768 two columns — Traguardo on both, «Il resto» on a row of its own, Base beside Reddito and Scenari, alone, on the whole row, an open row whole. **On a tablet in landscape** (a content box ≥ 880px below 1440: 936 at 1024×768 beside the icon rail) the tab is a STAGE: on the left the short verdict (title, the lock's scope line, «Il perché», the strip on one row) and Traguardo under it, 16px apart, both sticky while the page scrolls when the left stack fits the screen, Traguardo reaching the fold and its curve (`flex-1`) growing to fill it; on the right the 360px INDEX, ONE card with «Il resto» and the three rows flat under hairlines, each opening in place, at least as tall as the left stack. «Parametri» and «Dettaglio» stay after the stage. `BaseDiCalcoloTile`'s container query keeps its value at every width on purpose (no `desktop:` on the same property) and sits on an INNER box since 2026-10-16: a container on a row tile's own `section` answers the page's queries too, and hid the landscape answer beside the scope.
- **The closed rows answer in the index** (DESIGN.md → The Closed-Row Rule, landscape only, since 2026-10-16; `describeFireClosedAnswers({ base, passiveIncome, scenarioRows, horizonYears })` in `fireNarrative.ts`, through `RowAnswers`, on the computed branch only — «Nulla registrato» keeps «non ancora calcolabile»; a `null` keeps the aside):
  - Base: «cashflow {year}», or «{year} annualizzato» on the running year; null without a reference year.
  - Reddito (fork): «copre le spese al {%}» (the allowance as a share of the plan's expenses, unsigned; «copre {%}» past 22 characters); null without expenses. The upstream «prelievo attuale» row does not exist in the fork's tile.
  - Scenari: the Orso — «Orso nel {year}», «Orso già raggiunto» on year 0, «Orso oltre {N} anni» past the horizon; null without a projection.
  - Età obiettivo (fork, 2026-10-18; `targetAge` of the input = the tile's `TargetAgeSummary`): «servono +{€}» with «l'anno» when it fits the 22 characters (the saving ABOVE today's, `required.amount − annualSavings`, which the tile prints only inside a sentence), «basta il risparmio di oggi» when the capital, the course or today's saving already gets there; null with no age, an age passed, already FIRE, no saving that reaches, or no summary. Sensibilità: null (a table).
- **The specs**: `e2e/fire.mobile.spec.ts` (`mobile`, base account with the lock of `scripts/seedCoastFireE2E.mts`: the overflow guard presses «Apri tutte» before measuring; the Calcolatore's four tiles top to bottom with no `order-*` in `main` (seen red with `order-4` back on the Base, 2026-10-16); the scope line and «Il perché · il fondo pensione»; the memory per tab across Calcolatore → Coast → Calcolatore; Obiettivi off as one tile without `PageRest`; What If with the Evento first in the DOM), `e2e/fire.spec.ts` (1440: no `-trigger`, the strip hidden, no scope line, «anni. Da allora» on a plan with a year, the Evento the left cell of What If's first row — seen red on 2026-10-16 with `useCompactLayout` forced true and with the scope line passed at every width: that falsification cannot be seen by the mobile spec, which runs at 390 where `compact` is already true), `e2e/fire.degraded.spec.ts` (1440, degraded account: «Nulla registrato» keeps the four tiles and one link, the Traguardo's). Vitest: `__tests__/fireNarrative.test.ts` (the cut, `describeFireLockScope`, `selectFireStrip`, the asides, `describeFireClosedAnswers`), `__tests__/mobileSections.test.ts` (the key and the memory), `__tests__/tabletComposition.test.ts` (each of the five tabs takes its container queries from the constants alone; Monte Carlo and Obiettivi set THE tile through `leadCellClass` beside a plain grid). No `*.tablet.spec.ts` opens the FIRE page.

## RU10 — FIRE in three tabs (2026-11-26, doc/riordino-ui/ondata-3.md § 5.1, D-RU26–D-RU32)

- **Name and tabs**: the page and its menu entry are «FIRE». `FIRE_TAB_VALUES` = `quando` (the Calcolatore, opens first) · `ese` (What If) · `approfondimenti` (the Traguardi are the page `/dashboard/traguardi` since RU11; `?tab=goals` is a redirect to it by `router.replace`, `isGoalsTabAlias`, `GOALS_PAGE_HREF`). `resolveFireTab(tab, vista, sessionVista)` (pure, `lib/utils/firePlan.ts`) keeps the old ids as aliases: `fire`→`quando`, `whatif`→`ese`, `coast`/`montecarlo`/`proiezione`→`approfondimenti` + `coast`/`dopo`/`proiezione`; unknown → `quando`. The Calcolatore's «Vai a Coast» opens `approfondimenti` + `coast`. Route, query keys, `mobile-sections:fire-simulations:<fire|coast|whatif|montecarlo|proiezione>` keys and `FirePlanContext` are unchanged (the rows a reader opened stay as they were).
- **Approfondimenti** (`ApprofondimentiTab`): a `SegmentedPill` `radiogroup` «Vista di Approfondimenti» — the tab's AXIS, not a second bar of tabs — picks Coast FIRE · Dopo il FIRE · Proiezione. ONE element at every width, drawn by the tab (not by the views' verdicts, so it is there while a view loads and keeps its focus): above the verdict, full width, on a phone; from `desktop:` on the right of the verdict, out of the flow (`absolute`). `?tab=approfondimenti&vista=coast|dopo|proiezione`; without `vista` the session's last one (`sessionStorage` `fire.approfondimenti.vista`, try/catch), else Coast; changing it `router.replace`s. Each view is the tab of before, whole.
- **Parametri of Dopo il FIRE and Proiezione** is a closed row under the verdict at EVERY width (`useMobileSections({ rowsAtDesktop })`, the key it already had below `desktop:`: one memory for both widths). At 1440 the cell is `desktop:row-start-1` — **not** `order-*` (the First-Screen Rule and `e2e/fire.mobile.spec.ts` forbid it) — so the DOM, and the phone's rows, keep their order; the cost is that at 1440 the row's button comes after the results in the Tab order. `useStaleOpenCollapse` opens it while the form differs from the shown run (The Stale-Run Rule) and lets the reader close it for that spell; nothing is written to the memory by the forced opening. Without a run Parametri stays the one open tile.
- **Header** (D-RU30): `describeFireHeader` + `listFireOutside` (`fireAssumptionsNarrative.ts`): «Capitale 116.000 € su 400.000 € di patrimonio · fuori: Casa, Fondo pensione» — `assumptions.capital.total` (K1/EF1, the figure of the hypotheses' popover, NOT Allocazione's portfolio) over `capital.netWorth`, the two heaviest things left out by name (the locked pension fund is the lock's `totalLockedToday`: it is in the net worth and in neither the capital nor `outside`), «e un altro»/«e altri N»; `FirePageHeader` reads it inside the plan's provider (the plan's draft and lock preview move it like the tiles).
- **«Casa nel patrimonio FIRE»** (D-RU31) is a field of «Il mio piano» (capital tile, under the fund; `FIRE_PLAN_AFFECTS.home` = «Agisce su: Quando», because only the Calcolatore's net worth reads it today; `?piano=casa`), saved with «Salva il piano» (`includePrimaryResidenceInFIRE` in `FirePlanPayload`). Impostazioni › Investimenti lost the tile and the `investimenti` slice the field; a clean «Salva» there carries the value through from the document read just before, like `fireEmergencyFund` (`settingsDraft.test.ts`).
- **P6** (D-RU32): only Quando is in the page's initial JavaScript; What If and the three views of Approfondimenti (`APPROFONDIMENTI_LAZY`) are chunks preloaded in idle. The ceiling of `/dashboard/fire-simulations` in `perf/budget.json` drops on the Mac measure (not in this PR's cloud run).
- **Essenziale**: `VIEW_ROUTES` — `quando`/`ese` are the page's `fire` area, `approfondimenti` (and the old `coast`/`montecarlo`/`proiezione` of a bookmark) `simulazioni`; the Traguardi are no tab of the page any more (RU11).
- **Specs**: `e2e/fire.approfondimenti.spec.ts` (bar, alias, pill, Parametri row, header, casa); the six-tab specs go through `e2e/fireNav.ts` (`openFireTab`, `openFireView`). `mobile:census` learns `vista` (`scripts/mobileCensus.mjs`): `fire-calcolatore` = Quando, `fire-what-if` = E se…, `fire-coast`/`fire-monte-carlo`/`fire-proiezione` = Approfondimenti + vista.

## Per-page blind spots

- **FIRE › Calcolatore**: a loan (`loan`, since 2026-10-10) leaves the FIRE number with the excluded residence it finances — `__tests__/loanAssets.test.ts`, no browser proof (the base fixture holds none); «FIRE nel {anno}» is the BASE scenario of a deterministic walk on the last full cashflow year (or the running year annualized, said in Base di calcolo) — changed expenses read stale until the year closes; a target reached «today» prints no passive-income clause, the Scenari rows say «oggi · già raggiunto» and the Scenari chart draws no FIRE marker for it; the Ventaglio and the Distribuzione run only while open, the probability lives in the Traguardo footer; **the fan is seeded** (since 2026-09-24): two openings show the same thousand paths and the same distribution — not a frozen cache, a fixed seed — while the Monte Carlo tab's «Esegui» still draws anew; **the Distribuzione's percentiles are nearest-rank** and can differ by a year from what the fan's bands suggest; **the number is net of the state pensions and gross of the tax only where the inputs exist** — a pension saved in Coast FIRE without a saved age is OUT (the Base di calcolo row says it), a portfolio with no EUR PMC pays no modelled tax (the row says it), and an instrument with no PMC counts as basis, so a foreign position before its backfill understates the tax; the tax reads the gain share at the FIRE year of the deterministic walk (basis = today's + savings + the fund), so a rebalance that realises gains today lowers tomorrow's estimate; the pension's net figure is the Coast tab's (IRPEF brackets on the real-at-start gross), one year of bridge whatever the month; the median of the paths can land AFTER the deterministic base year (volatility drag: the arithmetic-mean return of the walk overstates the median path) and the reading says «dopo il base»; the lever's «servirebbero +X € l'anno» is rounded up to 100 € and re-run, so a smaller figure may also work; «dal FIRE in poi» withdraws the expenses only — no state pension, no tax — so its survival understates a plan that has either; `buildFIREData` still runs for runway and history but its `metrics` are ignored; the fan is unavailable without an allocation in the four MC classes; the pension-lock switch is optimistic (a failed save reverts with a toast), disabled in demo; Parametri reopens on every unsaved edit; the bridge number can stay put while the SWR moves (the pension floor binds) — the caption's «senza il vincolo sarebbe» is the figure that moves; the parameter inputs are native `type=number` and print `3.5` with a dot, a limit of the control the it-IT figures around it do not share; Recharts logs «The width(-1) and height(-1) of chart should be greater than 0» once when the Scenari or the Ventaglio mounts (the absolute box measures 0 on the first layout pass, then the chart draws) — seen in every Playwright run, harmless, the Distribuzione view (hand-written SVG) logs nothing.
- The blind spots of the other four tabs live at the end of their own guides: `doc/guide/fire-coast.md`, `doc/guide/fire-what-if.md`, `doc/guide/fire-monte-carlo.md`, `doc/guide/fire-obiettivi.md`.
- **Le 5 spec del Calcolatore FIRE falliscono se la suite E2E gira prima del 5 del mese**: `seedEmulator.ts` data le spese al giorno 5 del mese corrente e `computeAnnualCashflowData` legge «inizio anno → adesso», quindi la finestra è vuota. Artefatto della fixture, non una regressione. (moved from `CLAUDE.md` → Known Issues on 2026-09-19)

## Calcolatore: Ventaglio, Scenari, Reddito, Età (FEAT FIRE, 2026-10-05)

- **The Traguardo's toggle is Ventaglio | Distribuzione, Ventaglio first and the default** (`ProjectionView`). Without an allocation in the four Monte Carlo classes the toggle is hidden and the chart slot says the three scenarios are in the Scenari tile; the footer says why there is no fan.
- **The Scenari chart lives in the Scenari tile**, left of the three rows that are its legend (rows first on a phone). The tile is a full row of its own (`col-span-12` on the desktop grid, `col-span-2` on a tablet); Reddito passivo takes the second row beside the Traguardo at 7 columns. The dashed-line legend moved with it: `describeScenariosChartLegend` + `describeScenariosFooter` form the tile's footer (it was `describeTargetFooter`'s `scenari` branch).
- **Reddito passivo no longer prints «Prelievo attuale»**: the row is the distance from full cover in euros a year (`shortfallAnnual` = expenses − allowance, never below 0; «Mancano alla copertura piena», its month and the plan's expenses in the caption), or «Copertura piena» with the surplus when the allowance covers the expenses (`surplusAnnual`). It stays in income: turned into capital it would be a fifth «numero FIRE». `PassiveIncome.currentWR`/`overSwr` are gone; `FIREMetrics.currentWR` still feeds the PDF.
- **Età obiettivo, «per 9 percorsi su 10»**: when RS8's lever needs no extra saving (`tail.extra === 0`) the figure is today's saving and the caption says «il tuo risparmio di oggi basta»; with an extra the caption stays «l'anno, 9 percorsi su 10».

- **«Ipotesi usate» since 2026-11-02 (D-AS9, doc/unslop/README.md § Session 3)**: on the six tabs it is ONLY the verdict's scope line («Ipotesi: …» + «Dettagli» popover with the capital and the chips' entries) at every width; the capital row and the four mono chips above the verdict are gone, so a spec reads `fire-assumptions-scope` / `fire-assumptions-details` / `fire-detail-<chip>`, never `fire-assumptions-row` or `fire-chip-*`. The older paragraphs above that say «row» or «chips» describe the content, not the surface.

## ES2 — `useFireProgress`, one derivation for the Calculator and Panoramica (2026-11-26, doc/essenziale/README.md § 12)

The first half of `FireCalculatorTab` (settings with the plan's draft, assets, snapshots, the recent expenses window, the plan's
expenses, the dated flows, the pension lock, the capital `K`, `requirementToday`, `displayedFireMetrics`, `honestSummary`, the Base
projection) lives in `lib/hooks/useFireProgress.ts` and the tab destructures what it uses; Panoramica's «Verso il FIRE» tile reads
the same hook for a viewer with FIRE off. Moved whole: the same query keys, the same memos in the same order. The history of the
«Dettaglio» (the older expenses window, `buildFIREData`, the runway) and everything from `flowsEffect` down stay in the tab. A change
to the Calculator's capital or requirement is a change to the hook, and the tile follows (`__tests__/fireProgress.test.ts` pins 24.000 € at
4% = 600.000 € = 25% of 150.000 €). `PROJECTION_HORIZON_YEARS` is exported from the hook.

## PF4 — the portfolios that count (2026-12-23, doc/portafogli/README.md § Fase 4, D-PF22–D-PF24)

- `lib/utils/firePortfolios.ts` turns `firePortfolioIds` into a scope — the assets cut to the chosen parts, the targets mixed by
  value, what is left out — and `resolveFireAssumptions` applies it BEFORE the capital and the weights. No other module knows the choice.
- The market (and the name of its Oro) is resolved on the whole account: the choice never moves the assumptions.
- `capital.netWorth` stays the whole wealth, `capital.outside.portfolios` names the parts left out (header, hypotheses).
- `legShare` is scaled to the WHOLE instrument (`fractionOf`): the goals' flows hold the asset, not its slice.
- `useFireAssumptions` reads the portfolios and the ledger only with a choice; the tabs count that wait as loading, never as a zero.
- Dopo il FIRE and Proiezione seed their form once, so `ApprofondimentiTab` remounts them (`key`) when the choice changes: what was typed there goes.
- UI: `components/fire-simulations/plan/FirePortfoliosTile.tsx`, only with portfolios; focus link `?piano=portafogli`.
- Tests: `__tests__/firePortfolios.test.ts`, `e2e/fire.portafogli{,.mobile}.spec.ts`.
