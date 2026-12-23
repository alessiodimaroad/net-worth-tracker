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

## Phases

1. Portfolios, target, operations, Allocazione, emails/PDF/assistant (this one).
2. A portfolio outside the wealth (a plan for somebody else), fed by expenses.
3. The accumulation plan divided among portfolios.
4. FIRE: which portfolios count.
5. Return per portfolio.

Until phase 3 the plan (Accumulo) and until phase 4 FIRE read the account's one target, still edited in Strategia › Tutto;
the model portfolio and the optimizer's criteria are hidden there while portfolios exist, so no second target is shown.
Done right after phase 1 (2026-12-23): «Investito nel {anno}» in Patrimonio and Panoramica (`doc/guide/patrimonio.md`).

Going back to a version before this one loses the division of a trade that is then edited.
