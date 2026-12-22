# Budget: configurazione, cron, «Fuori dal budget», email

> **When to open this guide** — you are editing the budget CONFIGURATION or its readers outside the page:
> `budgets/{userId}` (`lib/services/budgetService.ts`), `components/cashflow/budget/*` (the window «Tetto e budget»),
> `lib/utils/{budgetUtils,budgetSummary,budgetNarrative,budgetDraft,budgetHistory}.ts`, the cron's `budget-history`
> phase, the weekly budget email. **There is no Budget tab since CF10 (2026-12-16, D-CF1)**: the ceiling and the
> budgets are read and edited in Cashflow › Tracciamento (the verdict, the Andamento's ceiling, the mosaic «Spese e
> budget per categoria»), doc/guide/cashflow-tracciamento.md; the design in doc/cashflow-revisione/README.md.

## Files

- Config `lib/services/budgetService.ts` (`getBudgetConfig`, `saveBudgetConfig`), collection `budgets/{userId}`; the window
  `components/cashflow/budget/TettoEBudgetDialog.tsx` (+ `BudgetDeleteButton`, `BudgetTrack` and `budgetProgressStyle.ts`,
  which Centri di costo's Costo tile reads too); pure `lib/utils/{budgetUtils,budgetSummary,budgetNarrative,budgetDraft,budgetHistory}.ts`;
  `lib/server/budgetHistoryService.ts` (cron phase 8), collection `budgetHistory/{userId}/months/{YYYY-MM}`;
  `lib/server/weeklyBudgetEmailService.ts`, `lib/server/monthlyEmailService.ts` (`evaluateBudgetAlerts`).
- Specs: `e2e/cashflow.budget{,.mobile}.spec.ts` (the window from the mosaic's pencil, `?tab=budget` → Tracciamento).
- **Suites to run after a change here**: `budgetUtils`, `budgetSummary`, `budgetNarrative`, `budgetDraft`, `budgetHistory`,
  `expenseWindows`, `trackingBudget`, `budgetMosaic`, `weeklyBudgetEmailService`, `monthlyEmailService`.

## Rules that stay

- **`?tab=budget` is an alias of Tracciamento** (`CASHFLOW_TAB_ALIASES` in `app/dashboard/cashflow/page.tsx`): an old
  bookmark lands on Tracciamento and the URL is rewritten to `tab=tracking`. Impostazioni › Cashflow's «Si regola
  altrove» line says «Tetto e budget · Cashflow › Tracciamento».
- **Opt-in**: `reconcileBudgetItems` only refreshes denormalized names and drops orphans, never auto-creates.
  `BudgetItem` fields are all required, fixtures included: `amount`, `period`, `kind`, `order`.
- **Period semantics** (`getPeriodActual`): monthly = the month's spend, annual = year-to-date; annual budgets never
  enter `validateBudgetAllocation`. The **overall** budget (the ceiling) is a cap on ALL the month's spending, while the
  validator sums only the monthly expense *category* budgets — the ceiling is not their sum (D-CF3).
- **ONE window, «Tetto e budget»** (CF5, D-CF11, D-CF20; `TettoEBudgetDialog`, `budgetDraft.ts`): opened by the mosaic's
  pencil («Modifica tetto e budget»), it works on a LOCAL DRAFT of the whole configuration with «Annulla» · «Salva»
  (off while nothing changed, a row is empty, or the month's budgets exceed the ceiling); Tracciamento writes it with
  `saveBudgetConfig` and invalidates `['budget-config', ownerId]`. Sections: Tetto del mese · Budget del mese (categories,
  a subcategory under its category) · Budget dell'anno · Obiettivi di entrata · Avvisi soglia; one budget per
  target; the control line is `describeBudgetWindowCheck`. A new row's amount is last year's average
  (`getDefaultAmount` over `budgetSuggestionWindow`: WHOLE years from the floor to last year), read from the moment the
  window opens for a new row; a later pick drops an earlier answer.
- **No pace and no month-end estimate** (D-CF41, 2026-12-22, supersedes D-CF4 and D-CF23): `projectMonthEnd`,
  `buildSpendingForecast`, `resolveItemPace` and `projectCrossingDay` are gone. What is left is
  `ceiling − booked − scheduled` and that figure over the days left (`summarizeCeiling`, `resolveTrackingBudget`);
  fixed or variable changes no budget figure. Do not bring a pace back for one surface.
- **No budget over a whole spending type** (D-CF42, 2026-12-22, supersedes D-CF19): a budget is on a category or a
  subcategory, whatever its rows are, «fisse» or not. `isRetiredTypeBudget` drops the stored ones at every reader
  (`getBudgetConfig`, both emails, the cron's capture); the window names them once with their amounts
  (`BudgetConfig.retired`, `describeRetiredBudgets`) and the first «Salva» leaves them out. «Tutte le entrate» stays: it
  is an income target.
- **The crossing day is a fact of the EXPENSE DATES** (`findCrossingDay`): the first Italian day the running total
  goes past the limit; a scheduled row can put it in the future, a backdated row moves it. The Tracciamento verdict's
  «Il tetto è superato dal 12» reads it (CF4).
- **Thresholds are facts of what is BOOKED** (`evaluateBudgetAlerts`, the monthly email): `BudgetAlert.spent` is the
  spend up to today against its own calendar, and an alert exists only when a threshold is crossed.
- **«Speso» is the booked part, «in calendario» its own clause** (DESIGN.md → The Scheduled-Is-Not-Spent Rule):
  `CeilingSummary.spent` includes the scheduled rows for ratios and `remaining`, but no sentence prints it as spending.
- **The ceiling is historicised by the cron** (D-CF25): the `budget-history` phase of `/api/cron/monthly-snapshot`
  (`captureBudgetHistory`) merges every `budgets/{uid}` into `budgetHistory/{uid}/months/{YYYY-MM}` every day, so a
  month's record is its LAST captured configuration. The client never writes it (rule `allow write: if false`) and,
  since CF10, no client reads it: the capture is kept for a later reader.
- **A row «Fuori dal budget» counts in no budget figure and in every other figure** (owner, 2026-10-17;
  `Expense.excludeFromBudget`, the form's checkbox for spending types, every occurrence of a series or an instalment plan
  carrying it): ONE gate, `countsTowardBudget` (`budgetUtils.ts`; a transfer fails it too) — the ceiling, the
  per-category and annual items, the verdict and the mosaic of Tracciamento, `splitMonthlyTotalExpenses`, the crossing
  day, the weekly email's overspend list and `evaluateBudgetAlerts`. Tracciamento's totals, Analisi, Panoramica, Storico
  and FIRE keep the row (the refund compensates it). The feed and the table print a «fuori budget» chip; the words are
  `EXPENSE_BUDGET_EXCLUSION_*` in `dialogNarrative.ts`. Pinned by `__tests__/budgetUtils.test.ts`.
- **GOTCHA**: never reconcile items against `categories` while `categories.length === 0` (they load async) — every
  category budget is dropped as an orphan and a later edit can persist the empty set.

## Per-page blind spots

- **The fee of a row «fuori dal budget» stays IN the budget** (2026-10-17): the flag is the row's alone, and a fee is a
  row of its own (doc/guide/cashflow.md). Mark the fee row too if it should not count. The CSV import writes no flag.
- **The ceiling history starts with the first cron run after the deploy** and nothing reads it since CF10.
- **`TettoEBudgetDialog` is the one place to create and edit** a budget: no inline editing in the mosaic.
