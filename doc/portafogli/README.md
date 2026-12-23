# Portafogli separati (2026-12-23, fork)

One target for the whole wealth hides two wrong portfolios behind a right-looking sum. An account can now split what it
owns into portfolios, each with its own target, rule and orders. How it works and where it lives:
`doc/guide/portafogli.md`.

## Decisions

- **D-PF1 · Nothing changes until one exists.** Without portfolios every page, email and figure is the one of before; the
  only addition is a tile at the bottom of Allocazione › Strategia.
- **D-PF2 · The total is never judged.** «Tutto» says how much and how it is spread: no target, chip, order or alert. The
  same in the periodic emails, the PDF and the assistant, which say one row per portfolio.
- **D-PF3 · Trades decide the quotas.** Each purchase or sale is divided in percent; what is not assigned stays «Fuori dai
  portafogli». A sale with no division follows what each one holds; a quantity correction rescales everybody. What has no
  trades (accounts, properties) is divided directly, in euro or in percent.
- **D-PF4 · A new portfolio can be born inside an operation**, with its full form; what was typed stays, and it takes what
  was left to assign.
- **D-PF5 · Liquidity «separata» or «inclusa»**, the last choice saved on the account for each view. It changes what the
  percentages are measured on, never the orders: with no target for the liquidity the instruments' targets shrink in
  proportion. A liquidity target is optional and counts in both views.
- **D-PF6 · Every line is measured on its own.** Within one class, too much large cap does not cover missing small cap.
- **D-PF7 · Templates are starting points**: Golden Butterfly, 90/10, 60/40, Permanent, «Copia il target di oggi», «Da
  zero». Percentages are of the whole portfolio, must make 100%, and show the distance from the template.
- **D-PF8 · An instrument with no line is shown, never guessed.** «Da classificare» suspends that portfolio's orders; a
  suggestion from the name waits for a click. The line belongs to the instrument, so it holds in every portfolio.
- **D-PF9 · Server only.** `portfolios/{ownerId}` goes through `/api/portfolios`; the rules deny the client explicitly and
  nothing has to be published for the feature to work.

### Fase 2 (2026-12-23)

- **D-PF10 · A plan for somebody else is a portfolio outside the wealth.** «Fa parte del mio patrimonio» is chosen at
  creation and changes only while the portfolio is empty. Never offered from inside an operation of one's own.
- **D-PF11 · It lives in collections of its own**, `externalPortfolios/{ownerId}` and `externalTrades/{id}`, not behind a flag
  in `portfolios` or `assets`: those are read in dozens of places and one forgotten filter would count it. The files allowed
  to read it are a list held by `__tests__/externalPortfolioIsolation.test.ts`.
- **D-PF12 · The payments stay expenses.** `Expense.externalPortfolioId`/`externalInstrumentId` are two optional fields on an
  ordinary row; every total, budget and account treats it as before.
- **D-PF13 · The operations follow the expenses by comparison**, not by notification: `syncExternalPortfolios` makes them
  agree at every read and in the evening run. An expense changed or deleted from anywhere is enough; twice changes nothing.
- **D-PF14 · The price is the close of the day in euro**, or the first one after it (at most 10 days). Before the close it is
  provisional and priced again; not found, it is typed by hand. A quantity corrected by hand is never recomputed.
- **D-PF15 · Sales and rebalances are typed on its page** and create no expense. A purchase spends the portfolio's liquidity
  first; what is missing counts as money put in.

### Fase 3 (2026-12-23)

- **D-PF16 · One plan, divided.** `AccumulationPlan.split` (percents, Σ = 100, own portfolios only); absent = the plan of
  before, float for float. A new plan starts divided in equal parts when portfolios exist; a running one changes only through
  «Rivedi il piano», from its first untouched installment.
- **D-PF17 · Inside a portfolio the weights are its target.** One position per target line; the reader chooses only the
  instrument that buys it. The money of one portfolio never tops up another, not even the crumbs of a whole share.
- **D-PF18 · The same instrument is one purchase**, `positionId` = `buy:{assetId}`, with `portions` saying who takes what.
  «Registra» fills the division in; «Conferma» gives it to a trade found without one, and never replaces a typed one.
- **D-PF19 · The target is frozen at save.** Changed afterwards, Questo mese says so and offers the review; nothing moves alone.
- **D-PF20 · No sale from a divided plan**, and no share of the liquidity target: it buys instruments. A sale already in the
  running plan stays and its money counts. An instrument to classify stops the plan, as it stops the orders (phase 1).
- **D-PF21 · A portfolio in an open plan cannot be deleted** (409): it comes off the plan first.

### Fase 4 (2026-12-23)

- **D-PF22 · One choice in «Il mio piano».** `firePortfolioIds` (portfolio ids plus `OUTSIDE`); absent = the FIRE of before,
  float for float, and nothing more is fetched. Every tab, the Panoramica tile and the assistant read it through
  `resolveFireAssumptions`. All ticked is still a choice: it follows the portfolios' targets, not the account's one. A deleted
  portfolio drops out of the choice; when none is left, everything counts again. A portfolio created later does not count until ticked.
- **D-PF23 · The targets weigh by value.** Each chosen portfolio brings its target in euro of its instruments (an empty one
  nothing; all empty, the same each). What is outside every portfolio has no target: it weighs as it is composed today.
- **D-PF24 · What the choice does not touch.** The pension fund follows its switch and takes no part in the weights; real estate
  and loans stay out as always. The liquidity left out covers the emergency fund before the plan's does. The yearly saving stays
  the whole account's: no part of it is taken away for the portfolios left out.

### Fase 5 (2026-12-23)

- **D-PF25 · The return is of the instruments, rebuilt from what is already saved.** Quantities from the ledger, prices from the
  month-end snapshots; nothing new is stored, so assigning an old trade changes that portfolio's past. Accounts and assets with no
  trades stay out: which part belonged to whom in a past month is not recorded.
- **D-PF26 · Rendimenti's own measure.** Sub-periods between month ends, chained, money in weighed for half the period, gross of tax,
  net of fees; a gross dividend goes to whoever held the instrument the day before the ex-date. Never annualised. A position from
  before the ledger enters at its first month's price; a quantity correction moves no money.
- **D-PF27 · A missing price is said, never filled in.** The month joins the next one with every price; a measure that starts late
  or stops early says from when or until when. A deleted instrument leaves at its last price.
- **D-PF28 · Shown in Rendimenti and in the periodic emails.** «Portafogli» is there only with portfolios, on the page's period; the
  page's own figures do not change. A portfolio outside the wealth never enters: its page has its own result. PDF and assistant say
  the targets only.
- **D-PF29 · A row each on the Panoramica** (2026-12-23). Value today, gain in euro and percent since it is measured, status on its
  own target; a tap opens it in Allocazione. Rendimenti's measure, but from the first trade even when no month was saved then (first version: from the
  first snapshot, «guadagno non misurabile» for who had just begun saving them), and the running month is
  priced now: value and gain on one row speak of the same moment, so the two pages can differ by the days since the last snapshot.

## Phases

1. Portfolios, target, operations, Allocazione, emails/PDF/assistant (done).
2. A portfolio outside the wealth (a plan for somebody else), fed by expenses (done).
3. The accumulation plan divided among portfolios (done).
4. FIRE: which portfolios count (done).
5. Return per portfolio (done).

A plan that is not divided, and FIRE without a choice, read the account's one target, still edited in Strategia › Tutto;
the model portfolio and the optimizer's criteria are hidden there while portfolios exist, so no second target is shown.
Done right after phase 1 (2026-12-23): «Investito nel {anno}» in Patrimonio and Panoramica (`doc/guide/patrimonio.md`).

Going back to a version before this one loses the division of a trade that is then edited.
