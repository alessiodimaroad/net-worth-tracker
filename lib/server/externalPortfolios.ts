import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { getDailyCloses, todayInItaly } from '@/lib/server/marketCloses';
import { PortfolioError } from '@/lib/server/portfolios';
import { invalidateDashboardOverviewSummaryServer } from '@/lib/services/dashboardOverviewInvalidation.server';
import { getItalyDateIso, toDate } from '@/lib/utils/dateHelpers';
import { withNormalizedType } from '@/lib/utils/expenseKind';
import {
  buildExternalHistory,
  canFeedPortfolio,
  planTradesFromExpenses,
  priceTrade,
  replayExternalTrades,
  resolveExternalPrice,
  type DailyClose,
} from '@/lib/utils/externalPortfolio';
import { removeUndefinedDeep } from '@/lib/utils/firestoreData';
import { cashAmountOf } from '@/lib/utils/provisions';
import type { Expense } from '@/types/expenses';
import {
  EXTERNAL_PORTFOLIOS_COLLECTION,
  EXTERNAL_TRADES_COLLECTION,
  MAX_EXTERNAL_INSTRUMENTS,
  type ExternalInstrumentInput,
  type ExternalPortfolio,
  type ExternalPortfolioInput,
  type ExternalPortfoliosState,
  type ExternalTrade,
  type ExternalTradeInput,
  type LinkableExpense,
} from '@/types/externalPortfolios';
import { MAX_PORTFOLIOS, PORTFOLIOS_COLLECTION, type CashView, type Portfolio, type PortfolioAssignment } from '@/types/portfolios';

/**
 * The portfolios outside the wealth: the only door to `externalPortfolios` and `externalTrades`
 * (doc/portafogli/README.md § Fase 2).
 *
 * The operations FOLLOW the expenses by being compared with them, not by being told: `sync` reads the
 * linked expenses and makes the operations agree. Whoever wrote the expense (the form, a series, a
 * delete, the CSV) needs to know nothing about this, and running it twice changes nothing.
 */

const portfoliosRef = (ownerId: string) => adminDb.collection(EXTERNAL_PORTFOLIOS_COLLECTION).doc(ownerId);
const tradesOf = (ownerId: string) => adminDb.collection(EXTERNAL_TRADES_COLLECTION).where('userId', '==', ownerId);
const expenses = () => adminDb.collection('expenses');
const BATCH = 400;

async function readPortfolios(ownerId: string): Promise<ExternalPortfolio[]> {
  return ((await portfoliosRef(ownerId).get()).data()?.portfolios ?? []) as ExternalPortfolio[];
}

async function readTrades(ownerId: string): Promise<ExternalTrade[]> {
  const snap = await tradesOf(ownerId).get();
  return snap.docs.map((doc) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the owner is the query's, not the reader's
    const { userId, ...trade } = doc.data();
    return { ...trade, id: doc.id } as ExternalTrade;
  });
}

const toExpense = (doc: FirebaseFirestore.QueryDocumentSnapshot | FirebaseFirestore.DocumentSnapshot): Expense =>
  withNormalizedType({ ...doc.data(), id: doc.id, date: toDate(doc.data()?.date) }) as Expense;

async function readLinkedExpenses(ownerId: string, portfolioIds: readonly string[]): Promise<Expense[]> {
  const snaps = await Promise.all(portfolioIds.map((id) => expenses().where('userId', '==', ownerId).where('externalPortfolioId', '==', id).get()));
  return snaps.flatMap((snap) => snap.docs.map(toExpense));
}

async function mutate(ownerId: string, change: (current: ExternalPortfolio[]) => ExternalPortfolio[]): Promise<void> {
  await adminDb.runTransaction(async (tx) => {
    const ref = portfoliosRef(ownerId);
    const current = ((await tx.get(ref)).data()?.portfolios ?? []) as ExternalPortfolio[];
    tx.set(ref, { userId: ownerId, portfolios: removeUndefinedDeep(change(current)), updatedAt: new Date() });
  });
}

function find(portfolios: readonly ExternalPortfolio[], portfolioId: string): ExternalPortfolio {
  const portfolio = portfolios.find((candidate) => candidate.id === portfolioId);
  if (!portfolio) throw new PortfolioError(404, 'Portafoglio non trovato.');
  return portfolio;
}

const replaceOne = (portfolios: readonly ExternalPortfolio[], portfolioId: string, change: (own: ExternalPortfolio) => ExternalPortfolio): ExternalPortfolio[] => {
  find(portfolios, portfolioId);
  return portfolios.map((portfolio) => (portfolio.id === portfolioId ? change(portfolio) : portfolio));
};

function assertCanAdd(portfolios: readonly Pick<Portfolio, 'id' | 'name'>[], name: string, exceptId?: string): void {
  if (!exceptId && portfolios.length >= MAX_PORTFOLIOS) throw new PortfolioError(422, `Puoi avere al massimo ${MAX_PORTFOLIOS} portafogli.`);
  if (portfolios.some((other) => other.id !== exceptId && other.name.trim().toLowerCase() === name.trim().toLowerCase())) {
    throw new PortfolioError(422, `Hai già un portafoglio «${name}»: scegli un altro nome.`);
  }
}

// ─── Reading and keeping in step ──────────────────────────────────────────────

/** Closes by ticker, read once per call; `null` = nothing known of it. */
async function readCloses(portfolios: readonly ExternalPortfolio[], firstDay: string, fresh: boolean): Promise<Map<string, DailyClose[] | null>> {
  const tickers = [...new Set(portfolios.flatMap((portfolio) => portfolio.instruments.flatMap((instrument) => (instrument.ticker ? [instrument.ticker] : []))))];
  return new Map(await Promise.all(tickers.map(async (ticker) => [ticker, await getDailyCloses(ticker, firstDay, { fresh })] as const)));
}

function closesByInstrument(portfolios: readonly ExternalPortfolio[], closes: Map<string, DailyClose[] | null>): (instrumentId: string | null) => DailyClose[] | null {
  const tickers = new Map(portfolios.flatMap((portfolio) => portfolio.instruments.map((instrument) => [instrument.id, instrument.ticker] as const)));
  return (instrumentId) => closes.get((instrumentId && tickers.get(instrumentId)) || '') ?? null;
}

function toState(portfolios: ExternalPortfolio[], trades: ExternalTrade[], closes: Map<string, DailyClose[] | null>, today: string): ExternalPortfoliosState {
  const closesOf = closesByInstrument(portfolios, closes);
  const instruments = portfolios.flatMap((portfolio) => portfolio.instruments);
  return {
    portfolios,
    trades,
    prices: Object.fromEntries(instruments.flatMap((instrument) => {
      const price = resolveExternalPrice(instrument, closesOf(instrument.id), trades);
      return price ? [[instrument.id, price]] : [];
    })),
    history: Object.fromEntries(portfolios.map((portfolio) => [portfolio.id, buildExternalHistory(trades.filter((trade) => trade.portfolioId === portfolio.id), closesOf, today)])),
  };
}

const firstDayOf = (days: readonly string[], today: string): string => days.reduce((first, day) => (day < first ? day : first), today);

/** The picture as it stands, with nothing written of the operations (the demo reads this one). */
export async function getExternalPortfolios(ownerId: string): Promise<ExternalPortfoliosState> {
  const portfolios = await readPortfolios(ownerId);
  if (portfolios.length === 0) return { portfolios: [], trades: [], prices: {}, history: {} };
  const today = todayInItaly();
  const trades = await readTrades(ownerId);
  return toState(portfolios, trades, await readCloses(portfolios, firstDayOf(trades.map((trade) => trade.day), today), false), today);
}

/** The operations made to agree with the expenses, then the picture. An account without such portfolios costs one read. */
export async function syncExternalPortfolios(ownerId: string, options: { fresh?: boolean } = {}): Promise<ExternalPortfoliosState & { changed: number }> {
  const portfolios = await readPortfolios(ownerId);
  if (portfolios.length === 0) return { portfolios: [], trades: [], prices: {}, history: {}, changed: 0 };
  const today = todayInItaly();
  const [trades, linked] = await Promise.all([readTrades(ownerId), readLinkedExpenses(ownerId, portfolios.map((portfolio) => portfolio.id))]);
  const plan = planTradesFromExpenses({ portfolios, expenses: linked, trades, today, now: new Date().toISOString() });
  const firstDay = firstDayOf([...trades, ...plan.write.map(({ trade }) => trade)].map((trade) => trade.day), today);
  const closes = await readCloses(portfolios, firstDay, options.fresh ?? false);
  const closesOf = closesByInstrument(portfolios, closes);

  const stored = new Map(trades.map((trade) => [trade.id, trade]));
  const next = plan.write
    .map(({ trade, reprice }) => (reprice ? priceTrade(trade, closesOf(trade.instrumentId), today) : trade))
    .filter((trade) => JSON.stringify(sortKeys(trade)) !== JSON.stringify(sortKeys(stored.get(trade.id))));

  const written = await writeTrades(ownerId, next, plan.removeIds, stored);
  const after = new Map(stored);
  written.forEach((trade) => after.set(trade.id, trade));
  plan.removeIds.forEach((id) => after.delete(id));
  return { ...toState(portfolios, [...after.values()], closes, today), changed: next.length + plan.removeIds.length };
}

const sortKeys = (value: object | undefined) => (value ? Object.entries(value).filter(([, inner]) => inner !== undefined).sort(([a], [b]) => a.localeCompare(b)) : null);

/**
 * Write the planned operations. The prices were read outside, and that takes seconds: an operation
 * corrected by hand in the meantime is read again here and wins.
 */
async function writeTrades(ownerId: string, trades: readonly ExternalTrade[], removeIds: readonly string[], before: ReadonlyMap<string, ExternalTrade>): Promise<ExternalTrade[]> {
  const collection = adminDb.collection(EXTERNAL_TRADES_COLLECTION);
  const result: ExternalTrade[] = [];
  for (let start = 0; start < trades.length; start += BATCH) {
    const slice = trades.slice(start, start + BATCH);
    result.push(...(await adminDb.runTransaction(async (tx) => {
      const snaps = await tx.getAll(...slice.map((trade) => collection.doc(trade.id)));
      return slice.map((trade, index) => {
        const current = snaps[index].data();
        if (current?.manuallyEdited && !before.get(trade.id)?.manuallyEdited) return { ...current, id: trade.id } as unknown as ExternalTrade;
        tx.set(collection.doc(trade.id), { ...removeUndefinedDeep(trade), userId: ownerId });
        return trade;
      });
    })));
  }
  for (let start = 0; start < removeIds.length; start += BATCH) {
    const batch = adminDb.batch();
    removeIds.slice(start, start + BATCH).forEach((id) => batch.delete(collection.doc(id)));
    await batch.commit();
  }
  return result;
}

// ─── The portfolio itself ─────────────────────────────────────────────────────

export async function createExternalPortfolio(ownerId: string, input: ExternalPortfolioInput): Promise<{ id: string; state: ExternalPortfoliosState }> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await mutate(ownerId, (current) => {
    assertCanAdd(current, input.name);
    return [...current, { ...input, id, instruments: [], createdAt: now, updatedAt: now }];
  });
  return { id, state: await getExternalPortfolios(ownerId) };
}

export async function updateExternalPortfolio(ownerId: string, portfolioId: string, input: ExternalPortfolioInput): Promise<ExternalPortfoliosState> {
  await mutate(ownerId, (current) => {
    assertCanAdd(current, input.name, portfolioId);
    return replaceOne(current, portfolioId, ({ id, createdAt, cashView, instruments, link }) => ({ ...input, id, createdAt, cashView, instruments, link, updatedAt: new Date().toISOString() }));
  });
  return getExternalPortfolios(ownerId);
}

export async function setExternalCashView(ownerId: string, portfolioId: string, cashView: CashView): Promise<ExternalPortfoliosState> {
  await mutate(ownerId, (current) => replaceOne(current, portfolioId, (own) => ({ ...own, cashView })));
  return getExternalPortfolios(ownerId);
}

/** The portfolio and its operations go; the expenses stay, only without the link. */
export async function deleteExternalPortfolio(ownerId: string, portfolioId: string): Promise<ExternalPortfoliosState> {
  find(await readPortfolios(ownerId), portfolioId);
  const linked = await expenses().where('userId', '==', ownerId).where('externalPortfolioId', '==', portfolioId).get();
  await writeLinks(linked.docs.map((doc) => doc.ref), null);
  await mutate(ownerId, (current) => current.filter((portfolio) => portfolio.id !== portfolioId));
  const own = (await readTrades(ownerId)).filter((trade) => trade.portfolioId === portfolioId);
  await writeTrades(ownerId, [], own.map((trade) => trade.id), new Map());
  return getExternalPortfolios(ownerId);
}

/** Add an instrument, or change one (same id). Changing the ticker prices again what was not corrected by hand. */
export async function saveExternalInstrument(ownerId: string, portfolioId: string, input: ExternalInstrumentInput): Promise<ExternalPortfoliosState> {
  const { manualPriceEur, id: givenId, ...fields } = input;
  const id = givenId ?? crypto.randomUUID();
  let tickerChanged = false;
  await mutate(ownerId, (current) =>
    replaceOne(current, portfolioId, (own) => {
      const before = own.instruments.find((instrument) => instrument.id === id);
      if (givenId && !before) throw new PortfolioError(404, 'Strumento non trovato.');
      if (!before && own.instruments.length >= MAX_EXTERNAL_INSTRUMENTS) throw new PortfolioError(422, `Un portafoglio può avere al massimo ${MAX_EXTERNAL_INSTRUMENTS} strumenti.`);
      tickerChanged = !!before && before.ticker !== fields.ticker;
      const manualPrice = manualPriceEur === undefined ? before?.manualPrice : { eur: manualPriceEur, day: todayInItaly() };
      const saved = { ...fields, id, ...(manualPrice ? { manualPrice } : {}) };
      return { ...own, instruments: before ? own.instruments.map((instrument) => (instrument.id === id ? saved : instrument)) : [...own.instruments, saved] };
    })
  );
  if (tickerChanged) {
    const stale = (await readTrades(ownerId)).filter((trade) => trade.instrumentId === id && trade.expenseId && !trade.manuallyEdited);
    // Marked as unpriced: the sync below prices them on the new ticker, and says so when it cannot.
    await writeTrades(ownerId, stale.map((trade) => ({ ...withoutPrice(trade), pending: 'missing' as const })), [], new Map());
  }
  return syncExternalPortfolios(ownerId);
}

function withoutPrice(trade: ExternalTrade): ExternalTrade {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- what the price said goes with it
  const { priceDay, provisional, pending, manuallyEdited, ...rest } = trade;
  return { ...rest, quantity: 0, priceEur: 0 };
}

export async function removeExternalInstrument(ownerId: string, portfolioId: string, instrumentId: string): Promise<ExternalPortfoliosState> {
  const linked = await readLinkedExpenses(ownerId, [portfolioId]);
  const used = (await readTrades(ownerId)).some((trade) => trade.instrumentId === instrumentId) || linked.some((expense) => expense.externalInstrumentId === instrumentId);
  if (used) throw new PortfolioError(422, 'Questo strumento ha delle operazioni o delle spese collegate: toglile o spostale, poi eliminalo.');
  await mutate(ownerId, (current) =>
    replaceOne(current, portfolioId, (own) => ({
      ...own,
      instruments: own.instruments.filter((instrument) => instrument.id !== instrumentId),
      ...(own.link?.instrumentId === instrumentId ? { link: { ...own.link, instrumentId: null } } : {}),
    }))
  );
  return getExternalPortfolios(ownerId);
}

/**
 * «Fa parte del mio patrimonio» changed on a portfolio still EMPTY: it moves between the two lists
 * with the same id. With operations or assignments it would rewrite what the wealth was, so it is refused.
 */
export async function movePortfolio(ownerId: string, portfolioId: string, inNetWorth: boolean): Promise<void> {
  const refused = new PortfolioError(422, 'Si può cambiare solo finché il portafoglio è vuoto.');
  const insideRef = adminDb.collection(PORTFOLIOS_COLLECTION).doc(ownerId);
  const [external, linked, ledger] = await Promise.all([
    readTrades(ownerId),
    readLinkedExpenses(ownerId, [portfolioId]),
    adminDb.collection('assetTransactions').where('userId', '==', ownerId).get(),
  ]);
  const divided = ledger.docs.some((doc) => ((doc.data().portfolioShares ?? []) as Array<{ portfolioId: string }>).some((share) => share.portfolioId === portfolioId));
  if (divided || linked.length > 0 || external.some((trade) => trade.portfolioId === portfolioId)) throw refused;

  await adminDb.runTransaction(async (tx) => {
    const [insideSnap, outsideSnap] = await tx.getAll(insideRef, portfoliosRef(ownerId));
    const inside = insideSnap.data() ?? {};
    const insideList = (inside.portfolios ?? []) as Portfolio[];
    const outsideList = (outsideSnap.data()?.portfolios ?? []) as ExternalPortfolio[];
    if (((inside.assignments ?? []) as PortfolioAssignment[]).some((assignment) => assignment.portfolioId === portfolioId)) throw refused;
    const updatedAt = new Date();
    const moving = (inNetWorth ? outsideList : insideList).find((portfolio) => portfolio.id === portfolioId);
    if (!moving) throw new PortfolioError(404, 'Portafoglio non trovato.');
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- what only an outside portfolio has stays behind
    const { instruments, link, ...plain } = moving as ExternalPortfolio;
    assertCanAdd(inNetWorth ? insideList : outsideList, plain.name);
    const without = <T extends Portfolio>(list: T[]): T[] => list.filter((portfolio) => portfolio.id !== portfolioId);
    tx.set(insideRef, { ...inside, userId: ownerId, assignments: inside.assignments ?? [], portfolios: inNetWorth ? [...insideList, plain] : without(insideList), updatedAt });
    tx.set(portfoliosRef(ownerId), { userId: ownerId, portfolios: inNetWorth ? without(outsideList) : [...outsideList, { ...plain, instruments: [] }], updatedAt });
  });
  await invalidateDashboardOverviewSummaryServer(ownerId, 'portfolio_updated');
}

// ─── The expenses behind it ───────────────────────────────────────────────────

/** The link alone changes: not `updatedAt`, which the monthly totals read as «this month's figures moved». */
async function writeLinks(refs: readonly FirebaseFirestore.DocumentReference[], link: { portfolioId: string; instrumentId: string | null } | null): Promise<void> {
  const patch = {
    externalPortfolioId: link ? link.portfolioId : FieldValue.delete(),
    externalInstrumentId: link?.instrumentId ?? FieldValue.delete(),
  };
  for (let start = 0; start < refs.length; start += BATCH) {
    const batch = adminDb.batch();
    refs.slice(start, start + BATCH).forEach((ref) => batch.update(ref, patch));
    await batch.commit();
  }
}

/** The expenses already happened in a category (or one of its subcategories) that this portfolio could be fed by. Newest first. */
export async function listLinkableExpenses(ownerId: string, portfolioId: string, categoryId: string, subCategoryId?: string): Promise<LinkableExpense[]> {
  find(await readPortfolios(ownerId), portfolioId);
  const today = todayInItaly();
  const snap = await expenses().where('userId', '==', ownerId).where('categoryId', '==', categoryId).get();
  return snap.docs
    .map(toExpense)
    .filter((row) => (!subCategoryId || row.subCategoryId === subCategoryId) && canFeedPortfolio(row) && (!row.externalPortfolioId || row.externalPortfolioId === portfolioId))
    .map((row) => ({
      id: row.id,
      day: getItalyDateIso(row.date),
      amount: -cashAmountOf(row),
      label: row.notes?.trim() || row.subCategoryName || row.categoryName,
      categoryLabel: [row.categoryName, row.subCategoryName].filter(Boolean).join(' · '),
      linked: row.externalPortfolioId === portfolioId,
      instrumentId: row.externalInstrumentId ?? null,
      isSeries: !!(row.recurringParentId || row.installmentParentId),
    }))
    .filter((row) => row.day <= today)
    .sort((a, b) => b.day.localeCompare(a.day));
}

export interface ExternalLinkInput {
  instrumentId: string | null;
  linkIds: string[];
  unlinkIds: string[];
  category: { categoryId: string; subCategoryId?: string };
}

/** Link and unlink past expenses, remember the category, and build the operations. */
export async function linkExpenses(ownerId: string, portfolioId: string, input: ExternalLinkInput): Promise<ExternalPortfoliosState> {
  const portfolio = find(await readPortfolios(ownerId), portfolioId);
  if (input.instrumentId !== null && !portfolio.instruments.some((instrument) => instrument.id === input.instrumentId)) throw new PortfolioError(422, 'Lo strumento scelto non è in questo portafoglio.');
  const snaps = await Promise.all([...input.linkIds, ...input.unlinkIds].map((id) => expenses().doc(id).get()));
  if (snaps.some((snap) => !snap.exists || snap.data()?.userId !== ownerId)) throw new PortfolioError(404, 'Una delle spese scelte non esiste più: riapri l’elenco.');
  const rows = snaps.map(toExpense);
  const toLink = rows.slice(0, input.linkIds.length);
  if (toLink.some((row) => !canFeedPortfolio(row) || (row.externalPortfolioId && row.externalPortfolioId !== portfolioId))) {
    throw new PortfolioError(422, 'Una delle spese scelte non può alimentare questo portafoglio: riapri l’elenco.');
  }
  await writeLinks(snaps.slice(0, input.linkIds.length).map((snap) => snap.ref), { portfolioId, instrumentId: input.instrumentId });
  await writeLinks(snaps.slice(input.linkIds.length).filter((_, index) => rows[input.linkIds.length + index].externalPortfolioId === portfolioId).map((snap) => snap.ref), null);
  await mutate(ownerId, (current) => replaceOne(current, portfolioId, (own) => ({ ...own, link: { ...input.category, instrumentId: input.instrumentId } })));
  return syncExternalPortfolios(ownerId);
}

// ─── Operations by hand ───────────────────────────────────────────────────────

function assertHolds(trades: readonly ExternalTrade[]): void {
  const { oversold } = replayExternalTrades(trades);
  if (!oversold) return;
  const held = oversold.held.toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 4 });
  throw new PortfolioError(422, `Così venderesti più quote di quelle che il portafoglio ha in quel giorno (${held}).`);
}

/** Create, correct (`change`) or delete (`change` null) one operation, on what the ledger holds at that instant. */
async function changeTrade(ownerId: string, portfolioId: string, tradeId: string, change: ((current: ExternalTrade | undefined, portfolio: ExternalPortfolio) => ExternalTrade) | null): Promise<ExternalPortfoliosState> {
  await adminDb.runTransaction(async (tx) => {
    const portfolio = find(((await tx.get(portfoliosRef(ownerId))).data()?.portfolios ?? []) as ExternalPortfolio[], portfolioId);
    const snap = await tx.get(tradesOf(ownerId));
    const own = snap.docs.map((doc) => ({ ...doc.data(), id: doc.id }) as unknown as ExternalTrade).filter((trade) => trade.portfolioId === portfolioId);
    const current = own.find((trade) => trade.id === tradeId);
    const next = change ? change(current, portfolio) : null;
    if (!next && !current) throw new PortfolioError(404, 'Operazione non trovata.');
    if (!next && current?.expenseId) throw new PortfolioError(422, 'Questa operazione viene da una spesa: scollega o elimina la spesa.');
    if (next?.instrumentId && !portfolio.instruments.some((instrument) => instrument.id === next.instrumentId)) throw new PortfolioError(422, 'Lo strumento scelto non è in questo portafoglio.');
    assertHolds([...own.filter((trade) => trade.id !== tradeId), ...(next ? [next] : [])]);
    const ref = adminDb.collection(EXTERNAL_TRADES_COLLECTION).doc(tradeId);
    if (next) tx.set(ref, { ...removeUndefinedDeep(next), userId: ownerId });
    else tx.delete(ref);
  });
  return getExternalPortfolios(ownerId);
}

function assertNotFuture(day: string): void {
  if (day > todayInItaly()) throw new PortfolioError(422, 'La data non può essere nel futuro.');
}

export async function createExternalTrade(ownerId: string, portfolioId: string, input: ExternalTradeInput): Promise<ExternalPortfoliosState> {
  assertNotFuture(input.day);
  const id = crypto.randomUUID();
  return changeTrade(ownerId, portfolioId, id, () => ({ ...input, id, portfolioId, createdAt: new Date().toISOString() }));
}

export async function updateExternalTrade(ownerId: string, portfolioId: string, tradeId: string, input: ExternalTradeInput | Pick<ExternalTradeInput, 'quantity' | 'priceEur' | 'fees'>): Promise<ExternalPortfoliosState> {
  if ('day' in input) assertNotFuture(input.day);
  return changeTrade(ownerId, portfolioId, tradeId, (current) => {
    if (!current) throw new PortfolioError(404, 'Operazione non trovata.');
    if (!current.expenseId) return { ...current, ...input };
    if (current.instrumentId === null) throw new PortfolioError(422, 'Questo versamento è rimasto in liquidità: scegli lo strumento nella spesa.');
    const { quantity, priceEur, fees } = input;
    return { ...withoutPrice(current), quantity, priceEur, fees, manuallyEdited: true };
  });
}

export async function deleteExternalTrade(ownerId: string, portfolioId: string, tradeId: string): Promise<ExternalPortfoliosState> {
  return changeTrade(ownerId, portfolioId, tradeId, null);
}
