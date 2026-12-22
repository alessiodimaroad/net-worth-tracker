# Accantonamenti

A future expense counted today (D-CF43, 2026-12-22, fork). The decision is in `doc/cashflow-revisione/README.md` § 8.

## Files

- `lib/utils/provisions.ts` — every figure: what is left, what can be used, what counts, the refusals, `cashAmountOf` / `toCashRows`.
- `lib/utils/provisionNarrative.ts` — every word. `lib/utils/provisionBudget.ts` — the grey note on the budgets.
- `lib/hooks/useProvisions.ts` — the one read (`userId` + `provision`, key `queryKeys.expenses.provisions`).
- `lib/services/expenseService.ts` — the guards before a write, `releaseProvision`, `moveProvision`.
- `components/expenses/ProvisionUseBlock.tsx` (the form), `components/cashflow/tiles/AccantonamentiTile.tsx`,
  `components/cashflow/ProvisionDialog.tsx`, `components/assets/SetAsideLine.tsx` (Conti in Patrimonio, its own chunk).
- Tests: `__tests__/provisions.test.ts`, `e2e/cashflow.accantonamenti.spec.ts` and `.mobile.spec.ts`.

## The rules

1. An accantonamento is for ONE expected expense, in its category. It counts as spending in the month it is recorded
   in, ceiling and budgets included, and moves no account. There is no generic or monthly fund: that is saving.
2. The expense that arrives is recorded as any other and the reader picks the accantonamento, never the app. The account
   pays the whole; the month counts only what was not covered.
3. What is left stays open («Tieni», the default), becomes savings («Rendi risparmio») or moves to another category
   («Sposta»). The last two change the month it was SET ASIDE in, never the running one: the closed month keeps its real
   cost, and this month does not show a saving that is not its own. The screen says which month changes before the click.
4. Only a single «Spesa» row can use one: no series, instalments, fees or «Debito». Only accantonamenti of the same
   category, set aside in the same month or before.
5. The budgets look at what counts. Where a limit holds only because of an accantonamento, a grey line says by how much
   it would have been exceeded; where the month's own accantonamenti are inside an overrun, how much of it they are.
   Never an alert, never in the emails.

## The data: `amount` counts, `cashAmount` moved

Optional fields on `Expense`, no new collection, no rules to publish:

- the accantonamento: `provision: 'accrual'`, `provisionDue` ('YYYY-MM'), type `variable`, no `linkedCashAssetId`;
- the expense that uses it: `provision: 'use'`, `provisionUses: { expenseId, amount }[]`, `cashAmount` (the price paid,
  negative), and `amount` = only what counts (0 when wholly covered).

**A new reader decides which of the two it needs.** Spending (totals, Analisi, budgets, FIRE, cost centres, emails) reads
`amount` and needs nothing. Money that moved reads `cashAmountOf(row)`, or takes `toCashRows(rows)`: the account
(`balanceEffectsOf`), Rendimenti (`getCashFlowsFromExpenses`), Storico (Driver, Lavoro e investimenti), Divisione. The month's
split in Panoramica and Patrimonio keeps «risparmiati» as Tracciamento says it and names the difference on its own,
«+400 € accantonati», then «−400 € pagati da accantonamenti» (`setAsideFlow`). A list
prints `displayAmountOf(row)` and, under it, `describeCoveredRow(row)`.

What is left is never stored: it is computed from the rows, so deleting the expense opens the accantonamento again. A
leftover already turned into savings or moved does not come back, and the delete says so.

The monthly totals (`expense-totals`) carry `cashSum` in a cell only where it differs from `sum`. Absent means equal, which
is true of every document built before: hence no bump of the schema version, nor of `CACHE_MATH_VERSION` (without
accantonamenti every figure is the same, float for float).

## Refusals

Checked on rows read just before the write: not more than what is left; an accantonamento in use is not deleted, does not
change category and does not go under what was used; no category holding one is retyped. The messages are
`userFacingError`s, so the form and the delete toasts print them.

## Per-page blind spots

- The tile follows no period: an accantonamento is open until its expense arrives.
- An expense wholly covered is a row of 0 € for the spending readers: it is in Movimenti at its price, and in Analisi's
  category sheet at 0 € with its line.
- The leftover is settled in a second write, after the expense is saved. If it fails the expense stays, the leftover stays
  set aside and a toast says so.
- A version of the app from before this one reads `amount` as the money that left the account: do not roll back after the
  first use.
