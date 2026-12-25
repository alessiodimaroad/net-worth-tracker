# Portafogli separati

Several portfolios in one account, each with its target and orders (fork, 2026-12-23). Decisions D-PF1–D-PF9 in
`doc/portafogli/README.md`.

## Files

- `types/portfolios.ts`; `lib/constants/portfolioModels.ts` — templates, the fixed sub-category names, `OUTSIDE_LABEL`.
- `lib/utils/portfolioSlices.ts` — who holds what: `portfolioQuantities` replays an asset's trades in ledger order,
  `buildPortfolioSplit` gives every asset's fraction per portfolio, `assetsForPortfolio` the assets cut to it.
- `lib/utils/portfolioTargets.ts` — lines, templates, 100%, classification. `portfolioBalance.ts` — percentages, orders,
  `summarizePortfolios`. `portfolioShareInput.ts` — what is typed in a division. `portfolioNarrative.ts` — every word.
- `lib/utils/portfolioReport.ts` (+ `portfolioReportText.ts` for the prompts, SDK-free) — email, PDF, assistant.
- `lib/server/portfolios.ts`, `app/api/portfolios/*`, `app/api/asset-transactions/assign`; `lib/services/portfolioService.ts`,
  `lib/hooks/usePortfolios.ts` (key `queryKeys.portfolios.byOwner`).
- `components/allocation/portfolios/*`: `PortfoliosPanel` (its own chunk) holds the scope, the three views and the dialogs;
  `PortfolioShareField` is the one division field, also in `TransactionDialog`.
- Tests: `__tests__/portfolio*.test.ts`, `portfoliosServer.test.ts`, `e2e/allocation.portafogli.spec.ts` and
  `.mobile.spec.ts` on `portafogli@example.com` (`npm run e2e:seed:portafogli`).

## The rules a change must keep

1. **The parts always add up to the whole asset**: portfolios plus outside, loans included (a loan follows what it finances).
2. **Orders never depend on the liquidity switch.** `buildPortfolioOrders` works on one canonical measure; the switch only
   changes `baseValue`. With `cashTargetPct` set, that measure is instruments plus liquidity.
3. **The average cost stays the instrument's**, never the portfolio's: the sale tax is computed on it.
4. **A division is sent only when typed.** Untouched, a sale follows the quotas and an edit keeps what was stored; `[]`
   clears it. The server refuses a sale that takes from a portfolio more than it has (422), and an unknown portfolio on a
   new division, but keeps the ids of a deleted one already stored: they read as outside.
5. **The editor is rendered outside the operation's `<form>`**: a submit bubbles through the React tree.
6. **A new reader of the account's target** asks first whether portfolios exist: if so it must not judge the total.
7. `AssetDialog` lists the portfolios' sub-categories through `withPortfolioSubCategories`, without writing the settings.

## Panoramica (2026-12-23, D-PF29)

- `buildPortfolioPulse` (`lib/utils/portfolioPulse.ts`, pure) runs in the overview recompute: value and status from
  `summarizePortfolios`, gain from `measurePortfolioReturns` from the first trade (never from the first snapshot: the cost is in
  the ledger), with the running month's snapshot replaced by today's prices. Null
  without portfolios, or when they or the ledger were not read; the dividends unread leave the rows without a gain.
- The dividends are read only for an account with portfolios, after the portfolios: the recompute's one read in series.
- Every write that moves a figure marks the summary stale: portfolios, direct assignments, the division of trades, the dividends' routes.
- Words in `portfolioPulseNarrative.ts`, kept free of `portfolioNarrative`/`performanceNarrative`: it is in the Panoramica's first bundle.
- The same tile, from the same payload, stands in Patrimonio beside Costi (2026-12-25, D-CF53).
- Files: `components/dashboard/overview/PortafogliOggiTile.tsx`; tests `portfolioPulse`, E2E `rendimenti.portafogli{,.mobile}`.

## Per-page blind spots

- Leveraged instruments count for their market value, not their exposure; the page says so.
- Rebalancing moves only the lines past their band, so purchases and sales may not match: the tile says what is needed from
  the liquidity or what is left in it.
- FIRE reads the account's one target until a choice is made in «Il mio piano» (phase 4, `doc/guide/fire.md` § PF4), and so does an accumulation plan with no division.
- The accumulation plan divided among portfolios: `doc/guide/accumulo.md` § Il piano diviso.
- The panel is plain tiles at every width: no closed rows on a phone, so it is outside the first-screen budget.

## Portafogli fuori dal patrimonio (fase 2)

Decisions D-PF10–D-PF15 in `doc/portafogli/README.md`. Page `/dashboard/allocation/external/[portfolioId]`, reached from the tile
«Fuori dal tuo patrimonio» at the foot of Bilanciamento; it is not in the menu.

- **Files**: `types/externalPortfolios.ts`; pure `lib/utils/externalPortfolio.ts` (plan from the expenses, price of a day, replay,
  summary, history), `externalPortfolioNarrative.ts`, `externalPaymentChoice.ts`; server `lib/server/externalPortfolios.ts` and
  `marketCloses.ts`; routes `app/api/external-portfolios/*` and `app/api/portfolios/[portfolioId]/move`; `components/external-portfolios/*`.
- **Reading is syncing**: `useExternalPortfolios` POSTs `/sync` (staleTime 0; the demo only GETs). The evening run
  (`daily-dividend-processing`, phase `external-portfolios`) does the same with fresh closes. An operation of an expense has the
  id `expense_{expenseId}`, so it can never be made twice.
- **Closes**: `market-closes/{ticker}`, shared by all accounts, 6 hours, daily closes already in euro at the rate of each day
  (Frankfurter), pence divided by 100. A failed read keeps the saved ones.
- **Target and orders** reuse `buildPortfolioBalance`: the instruments become `Asset`-shaped objects in memory, never saved.
- **The form**: «Versamento per» appears on a spending row only with an external portfolio; a new row follows its linked
  sub-category until touched, a saved one never changes by itself. Series, instalments and renewals carry the link on every row.
- **Tests**: `externalPortfolio`, `externalPortfoliosServer`, `externalPaymentChoice`, `externalPortfolioIsolation`;
  `e2e/esterno.portafogli{,.mobile}.spec.ts`.

Blind spots: Yahoo's closes are adjusted for splits, so a split after a payment changes the units of the ones priced later;
the 26% of an estimated sale tax is fixed; a payment waiting for its price counts as liquidity.

## Il rendimento di ognuno (fase 5)

- `lib/utils/portfolioReturns.ts` (`measurePortfolioReturns`, pure) replays the ledger through `portfolioQuantities`' `onTrade` and
  measures every portfolio plus `OUTSIDE`; the words are in `portfolioReturnsNarrative.ts`, the tile in
  `components/performance/tiles/PortafogliTile.tsx`, the email's rows in `portfolioReport.ts` (`returnPct`, `gain`).
- It takes the RAW snapshots (`useSnapshots`), never Rendimenti's projected base: that one drops the instruments left out of the base.
- The gains of the rows add up to the gain of every instrument with trades. They do NOT add up to the page's: that one has the
  liquidity and the assets with no trades.
- Blind spot: the running month stops at the day its snapshot was written, so a trade of this morning is not in the figure yet.
