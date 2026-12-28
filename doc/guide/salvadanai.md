# Salvadanai

Money the reader keeps in sight and the app never counts (D-CF56–D-CF60, 2026-12-27, fork). The decisions are in
`doc/cashflow-revisione/README.md` § 8. Not an accantonamento (`doc/guide/accantonamenti.md`): that one IS a spending
of its month; a salvadanaio is in no month at all.

## Files

- `types/savingsJars.ts` — the document and its writes. `lib/utils/savingsJars.ts` — every figure and word, and the rows
  of Movimenti (`toJarRows`).
- `lib/server/savingsJars.ts` behind `app/api/savings-jars` — the one door; `lib/services/savingsJarService.ts` and
  `lib/hooks/useSavingsJars.ts` on the client.
- `components/savings-jars/` — `JarCreateForm` (the «Salvadanaio» card of «Nuova voce»), `JarMovementForm` (an income or a
  spending of «Nuova voce», and the movement's own window),
  `SavingsJarDialog`, `SalvadanaiTile`.
- Tests: `__tests__/savingsJars.test.ts` (with the list of the files allowed to read the document),
  `e2e/cashflow.salvadanai.spec.ts` and `.mobile.spec.ts`.

## The rules

0. **An income alone fills a salvadanaio** (D-CF60, 2026-12-28, the owner's call «per adesso»): Entrata → «Nel salvadanaio».
   No screen records a new `savings` movement and the server refuses one, on a new row and on an edit; the ones recorded
   before are still read, corrected and deleted, with everything written about them here. The «Salvadanaio» card of the
   picker only creates one: a name and what is already in it.

1. **Three movements.** `income` = money just arrived, put straight in; `savings` = money already on an account, whose
   balance goes down; `spending` = money taken out for an expense. None is an income or a spending of the month, for any
   figure, budget, email, FIRE or CSV. Only `savings` touches the wealth, and only because the account really has less.
2. **What was already there** is the salvadanaio's `opening`: no movement and no date. It is corrected with «Modifica».
3. **Movimenti shows them** in violet (`--jar-figure`, one colour in every theme) with «Nel salvadanaio» or «Dal
   salvadanaio». They join the LIST alone (`listedExpenses` in `ExpenseTrackingTab`), never `expenses` or
   `filteredExpenses`, which the figures, the reading and the CSV read; the reading names them apart (`withJarRows`).
   A row is shaped as a `transfer` so that every sum of the list already leaves it out. A filter by type, category or
   member hides them: they have none. A tap opens their own window, never `TransactionDetailModal`; the table has no bin.
4. **Never below zero**: a spending beyond the balance is refused with what is there; the rest is an ordinary expense.
5. **Never in the future**: no recurrence, no calendar.
6. Deleting or editing a `savings` movement moves its account back, in the same transaction. Deleting a whole
   salvadanaio does NOT: the accounts stay as they are, and the dialog says so.
7. **A cost center on `income` and `spending`** (`costCenterId`, D-CF59): the CENTER counts the movement like any other row
   (total, ceiling, charts, «Movimenti collegati» in violet), the month never does. `toCenterJarRows` makes those rows for
   `CostCentersTab` alone. Only the id is stored: a deleted center matches nothing, a renamed one needs no write.
   «Scollega» there writes the movement (`withCostCenter`), never `expenses`; «Collega voci…» does not list them.

## Data

`savingsJars/{ownerId}` = `{ jars, movements }`, Admin SDK only; `firestore.rules` denies the client, which is also what an
unpublished file does, so there is nothing to publish. In a collection of its own because `expenses` is read in dozens of places.

## Rendimenti

With the whole wealth as the base, the flows come from the cashflow, where a `savings` movement does not exist: the
account's drop would read as a loss. `jarWithdrawals` → `ReturnFlowContext.jarWithdrawals` counts it as a withdrawal in the
cashflow branch alone (a measured month reads the account's balance). The page, the PDF and the emails all pass it.

## Blind spots

- Storico's Driver has no line for it: the money that left an account falls in the rest («resto»).
- An income already registered as such, or an accantonamento, is not converted: delete it and enter it again here.
- There is no «rimetti su un conto»: delete the `savings` movement, or lower the salvadanaio and correct the account.
- A `savings` movement with a past date changes the account today, not the snapshots of the months in between.
