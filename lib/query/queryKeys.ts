// WARNING: a key that starts with one of `PERSISTED_QUERY_PREFIXES` (lib/constants/persistCache.ts)
// is written to IndexedDB and kept for 24 hours, and the segment RIGHT AFTER the prefix is read as
// the owner's uid — it is what keeps the demo account's data off a visitor's disk. So under those
// prefixes the owner comes first (`['expenses', uid, …]`, never `['expenses', 'range', uid]`), and a
// new builder there is declared in `__tests__/persistCache.test.ts` (`OWNER_KEYED_BUILDERS`).
export const queryKeys = {
  // Dashboard
  dashboard: {
    overview: (userId: string) => ['dashboard', 'overview', userId] as const,
  },

  // Assets
  assets: {
    all: (userId: string) => ['assets', userId] as const,
  },

  // Settings — the ONE key for the owner's settings document (assetAllocationTargets/{uid}):
  // every reader goes through `useSettings`, every writer invalidates this key (2026-09-29).
  settings: {
    all: (userId: string) => ['settings', userId] as const,
  },

  // The months the VIEWER took out of the mean of «Andamento del mese» (userPreferences/{uid}).
  trendExcludedMonths: {
    all: (userId: string) => ['trend-excluded-months', userId] as const,
  },

  // Goal-based investing — the owner's goals and assignments (goalBasedInvesting/{uid}).
  goals: {
    all: (userId: string) => ['goal-data', userId] as const,
  },

  // Dividend receipts — the owner's dividend records as receipts (Rendimenti's attribution).
  dividendReceipts: {
    all: (userId: string) => ['dividend-receipts', userId] as const,
  },

  // The ECB anchors (`ecb-rate-cache/market-anchors`): global data, but keyed by the reader's uid so the
  // persister can carry them (lib/constants/persistCache.ts) — Rendimenti's metrics wait for them when no
  // risk-free rate is typed, and a reload with them missing painted the skeleton (2026-11-03).
  marketAnchors: {
    all: (userId: string) => ['market-anchors', userId] as const,
  },

  // Rendimenti — the pre-computed metrics, named by the service's own cache key (every input they
  // depend on: a changed snapshot, base or setting is a new key), and the dividend yields, named by
  // the windows asked. Both persisted (lib/constants/persistCache.ts): a reload paints the last
  // known figures and rereads behind them.
  performance: {
    data: (userId: string, cacheKey: string) => ['performance', 'data', userId, cacheKey] as const,
    yields: (userId: string, periodsSignature: string) => ['performance', 'yields', userId, periodsSignature] as const,
  },

  // Hall of Fame — the pre-computed rankings document (hall-of-fame/{uid}).
  hallOfFame: {
    all: (userId: string) => ['hall-of-fame', userId] as const,
  },

  // Snapshots
  snapshots: {
    all: (userId: string) => ['snapshots', userId] as const,
    summaries: (userId: string) => ['snapshot-summaries', userId] as const,
    range: (userId: string, startYear: number, startMonth: number, endYear: number, endMonth: number) =>
      ['snapshots', userId, 'range', startYear, startMonth, endYear, endMonth] as const,
  },

  // Expenses
  expenses: {
    all: (userId: string) => ['expenses', userId] as const,
    // A window of the collection, both bounds as ISO instants (lib/utils/expenseWindows.ts is the
    // ONE source of the windows, since 2026-09-30). `all` is its prefix, so every expense write —
    // they all invalidate `all` — reaches every window a page holds, whatever its bounds.
    range: (userId: string, fromIso: string, toIso: string) => ['expenses', userId, 'range', fromIso, toIso] as const,
    // The dates of the oldest and of the newest row: what a page that reads a window still has to
    // know about the rest of the collection (the years a picker offers, an account with no rows).
    bounds: (userId: string) => ['expenses', userId, 'bounds'] as const,
    // The rows that move one account (the count of the meal vouchers).
    account: (userId: string, assetId: string) => ['expenses', userId, 'account', assetId] as const,
    // The movements as Storico, FIRE and Rendimenti read them: aggregated rows from the monthly
    // totals for the closed months, real rows for the others (doc/totali-mensili/README.md § 6).
    // Under `all` like every expense key, so a write's invalidation reaches it after the rebuild.
    flows: (userId: string, fromIso: string, realRowsCategoryId: string) =>
      ['expenses', userId, 'flows', fromIso, realRowsCategoryId] as const,
    month: (userId: string, year: number, month: number) =>
      ['expenses', userId, year, month] as const,
    // The accantonamenti and the expenses that used them (lib/utils/provisions.ts), whatever their year.
    provisions: (userId: string) => ['expenses', userId, 'provisions'] as const,
    categories: (userId: string) => ['expense-categories', userId] as const,
  },

  // Budget — the monthly records of the configuration, written only by the cron
  budgetHistory: {
    months: (userId: string, monthKeys: string[]) => ['budget-history', userId, ...monthKeys] as const,
  },

  // Assistant
  assistant: {
    threads: (userId: string) => ['assistant', 'threads', userId] as const,
    thread: (threadId: string) => ['assistant', 'thread', threadId] as const,
    memory: (userId: string) => ['assistant', 'memory', userId] as const,
    // Month-level context (month_analysis, chat)
    context: (userId: string, year: number, month: number) =>
      ['assistant', 'context', userId, year, month] as const,
    // Year-level context (year_analysis). month=0 signals year period.
    contextYear: (userId: string, year: number) =>
      ['assistant', 'context', userId, year, 0] as const,
    // YTD context. month=-1 signals YTD period.
    contextYtd: (userId: string, year: number) =>
      ['assistant', 'context', userId, year, -1] as const,
    // History context. month=-2 signals history period.
    contextHistory: (userId: string, startYear: number) =>
      ['assistant', 'context', userId, startYear, -2] as const,
  },
  // Benchmarks
  benchmarks: {
    returns: (benchmarkId: string) => ['benchmarks', 'returns', benchmarkId] as const,
    fxRates: () => ['benchmarks', 'fx-rates'] as const,
    ecbRates: () => ['benchmarks', 'ecb-rates'] as const,
  },

  // Portfolio
  portfolio: {
    exposure: (userId: string) => ['portfolio', 'exposure', userId] as const,
  },

  // Instrument profiles for a specific asset set (weight optimizer's PAC candidates) — ids sorted
  // here so two calls with the same set in a different order share the same cache entry.
  instrumentProfiles: {
    byAssets: (ownerId: string, assetIds: string[]) =>
      ['instrument-profiles', ownerId, ...[...assetIds].sort()] as const,
  },

  // Asset trade ledger (Registro operazioni asset).
  // `all` is a prefix of `byAsset` so invalidating `all` refreshes any open movements list
  // (the costCenters prefix-invalidation precedent).
  assetTransactions: {
    all: (userId: string) => ['asset-transactions', userId] as const,
    byAsset: (userId: string, assetId: string) => ['asset-transactions', userId, assetId] as const,
    meta: (userId: string) => ['asset-transactions-meta', userId] as const,
  },

  // Fondo pensione — contributions in the dedicated `pensionContributions` collection.
  // `all` is a prefix of `byAsset` so invalidating `all` also refreshes any per-fund view.
  pensionContributions: {
    all: (userId: string) => ['pension-contributions', userId] as const,
    byAsset: (userId: string, assetId: string) =>
      ['pension-contributions', userId, assetId] as const,
  },

  // Accumulation plans (PAC) — one document per plan, filtered by userId only (no composite index).
  accumulationPlans: {
    all: (userId: string) => ['accumulation-plans', userId] as const,
  },

  // Buste paga (doc/buste-paga/README.md § 10.2): the uploader's own data, NEVER persisted (absent from
  // `PERSISTED_QUERY_PREFIXES`, held by `persistCache.test.ts`).
  payslips: {
    all: (uid: string) => ['payslips', uid] as const,
    byYear: (uid: string, year: number | 'all') => ['payslips', uid, year] as const,
  },
  payslipSettings: {
    byUser: (uid: string) => ['payslipSettings', uid] as const,
  },

  // Model portfolio (PAC / Accumulo) — one document per account, `modelPortfolios/{ownerId}`.
  modelPortfolio: {
    byOwner: (userId: string) => ['model-portfolio', userId] as const,
  },

  // Separate portfolios — one document per account, read and written through /api/portfolios.
  portfolios: {
    byOwner: (userId: string) => ['portfolios', userId] as const,
  },

  // Portfolios outside the wealth — read and written through /api/external-portfolios.
  externalPortfolios: {
    byOwner: (userId: string) => ['external-portfolios', userId] as const,
  },

  // Salvadanai — one document per account, read and written through /api/savings-jars. Persisted.
  savingsJars: {
    byOwner: (userId: string) => ['savings-jars', userId] as const,
  },

  // Cost centers: the centres ALONE (since 2026-09-29 — the key used to carry one query per
  // centre for its rows, and the detail had a `expenses(userId, centerId)` key of its own; the rows
  // are now grouped in memory from `useExpenses`, lib/utils/costCenterUtils.ts).
  costCenters: {
    all: (userId: string) => ['cost-centers', userId] as const,
  },
} as const;
