import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';
import { syncOpenPaymentsForAsset } from '@/lib/server/dividendLedgerSync';
import type { Transaction, DocumentData, DocumentReference, DocumentSnapshot } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import {
  EPSILON,
  replayTransactions,
  buildDerivedAssetFields,
  computeCashDelta,
} from '@/lib/utils/assetTransactionUtils';
import {
  resolveTradePriceEur,
  resolveBaselinePriceEur,
} from '@/lib/server/tradeFxService';
import { getUserAssetsAdmin } from '@/lib/server/assetAdminRepository';
import { invalidateDashboardOverviewSummaryServer } from '@/lib/services/dashboardOverviewInvalidation.server';
import { rebuildExpenseTotalsForDates } from '@/lib/server/expenseTotals';
import { removeUndefinedDeep } from '@/lib/utils/firestoreData';
import { toDate, getItalyDayBoundsUtc } from '@/lib/utils/dateHelpers';
import { roundToCents } from '@/lib/utils/cents';
import { resolveExpenseFeeCategory, type ExpenseFeeCategory } from '@/lib/utils/expenseFee';
import { buildTradeFeeExpenseDoc, describeTradeFeeNote, planTradeFee, type TradeFeePlan } from '@/lib/utils/tradeFeeExpense';
import type { ExpenseCategory } from '@/types/expenses';
import {
  ASSET_TRANSACTIONS_COLLECTION,
  ASSET_TRANSACTIONS_META_COLLECTION,
  isLedgerAssetType,
  type AssetTransaction,
  type AssetTransactionFormData,
  type AssetTransactionType,
} from '@/types/assetTransactions';
import type { Asset, AssetType } from '@/types/assets';
import { getPortfoliosAdmin } from '@/lib/server/portfolios';
import { portfolioQuantities } from '@/lib/utils/portfolioSlices';
import type { PortfolioShare } from '@/types/portfolios';
import { withNormalizedType } from '@/lib/utils/expenseKind';

/**
 * Server-side orchestration for the asset trade ledger (Registro operazioni asset).
 *
 * DESIGN: every trade mutation atomically
 * (1) writes the trade doc, (2) rewrites the derived fields on assets/{assetId} from a FULL replay
 * of the asset's trades, and (3) optionally moves a linked cash asset's balance. Step (2) depends
 * on a QUERY of all the asset's trades — only the Admin SDK can run a query inside a transaction —
 * which is why writes are Admin-API-only. This module is the use case (the dividendUseCase.ts
 * precedent): route handlers do auth+validate+delegate, the money-math lives in the pure engine
 * (assetTransactionUtils.ts), and this glue holds the atomic write.
 *
 * The engine's `replayTransactions` doubles as pre-write validation: it throws LedgerValidationError
 * on any invalid history (over-sell, negative input, mis-ordered baseline), which the route forwards
 * as a 422. Editing/deleting a mid-history trade re-runs the whole replay, so a later over-sell is
 * caught even though the edited row itself looks fine.
 */

const ASSETS_COLLECTION = 'assets';
const EXPENSES_COLLECTION = 'expenses';

/**
 * A semantic failure that needs Firestore context (meta missing, wrong asset type, a future
 * date, baseline protection). Carries the HTTP status and an Italian, user-displayable message the
 * route forwards verbatim — mirrors the engine's LedgerValidationError for the pure-math failures.
 */
export class TradeUseCaseError extends Error {
  status: number;
  userMessage: string;

  constructor(status: number, userMessage: string) {
    super(userMessage);
    this.name = 'TradeUseCaseError';
    this.status = status;
    this.userMessage = userMessage;
    Object.setPrototypeOf(this, TradeUseCaseError.prototype);
  }
}

export interface TradeMutationResult {
  transactionId: string;
  derived: { quantity: number; averageCost: number | undefined; averageCostEur: number | undefined };
  /** Realized P&L of THIS operation (present only for sells) — lets the UI toast without refetch. */
  realizedPnlEur?: number;
}

export type MigrationResult =
  | { alreadyMigrated: true }
  | { alreadyMigrated?: false; migratedAssetCount: number; baselineDate: Date };

// ---------------------------------------------------------------------------
// Firestore <-> domain converters
// ---------------------------------------------------------------------------

/** Read a stored trade doc into the domain shape, normalizing Timestamp → Date at the boundary. */
function docToAssetTransaction(id: string, data: DocumentData): AssetTransaction {
  return {
    id,
    userId: data.userId,
    assetId: data.assetId,
    type: data.type,
    date: toDate(data.date),
    quantity: data.quantity,
    pricePerUnit: data.pricePerUnit,
    priceEur: data.priceEur,
    fees: data.fees,
    linkedCashAssetId: data.linkedCashAssetId,
    feeExpenseId: data.feeExpenseId,
    withheldTaxEur: data.withheldTaxEur,
    isBaseline: data.isBaseline,
    indexationCoefficient: data.indexationCoefficient,
    portfolioShares: data.portfolioShares,
    note: data.note,
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

/** Doc payload for a NEW trade (set). Optional undefined fields are stripped (no delete needed). */
function buildTradeSetDocData(t: AssetTransaction): Record<string, unknown> {
  return removeUndefinedDeep({
    userId: t.userId,
    assetId: t.assetId,
    type: t.type,
    date: t.date,
    quantity: t.quantity,
    pricePerUnit: t.pricePerUnit,
    priceEur: t.priceEur,
    fees: t.fees,
    linkedCashAssetId: t.linkedCashAssetId,
    feeExpenseId: t.feeExpenseId,
    withheldTaxEur: t.withheldTaxEur,
    isBaseline: t.isBaseline,
    indexationCoefficient: t.indexationCoefficient,
    portfolioShares: t.portfolioShares,
    note: t.note,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  });
}

/**
 * Doc payload for an EDIT (update). Optional fields that were cleared must be REMOVED, not left
 * stale: updateDoc leaves absent fields intact, so an undefined value would keep the old one (the
 * Firestore optional-field-deletion trap). userId/assetId/isBaseline/createdAt are immutable.
 */
function buildTradeUpdateDocData(t: AssetTransaction): Record<string, unknown> {
  return {
    type: t.type,
    date: t.date,
    quantity: t.quantity,
    pricePerUnit: t.pricePerUnit,
    priceEur: t.priceEur,
    fees: t.fees ?? FieldValue.delete(),
    linkedCashAssetId: t.linkedCashAssetId ?? FieldValue.delete(),
    feeExpenseId: t.feeExpenseId ?? FieldValue.delete(),
    withheldTaxEur: t.withheldTaxEur ?? FieldValue.delete(),
    indexationCoefficient: t.indexationCoefficient ?? FieldValue.delete(),
    portfolioShares: t.portfolioShares ?? FieldValue.delete(),
    note: t.note ?? FieldValue.delete(),
    updatedAt: t.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Semantic validation (needs Firestore data — kept out of zod)
// ---------------------------------------------------------------------------

async function assertLedgerInitialized(ownerId: string): Promise<void> {
  const snap = await adminDb.collection(ASSET_TRANSACTIONS_META_COLLECTION).doc(ownerId).get();
  if (!snap.exists) {
    // The UI triggers migration before showing any trade affordance, so this is a safety net.
    throw new TradeUseCaseError(409, 'Registro operazioni non ancora inizializzato.');
  }
}

async function getLedgerAssetCurrencyOrThrow(ownerId: string, assetId: string): Promise<string> {
  const snap = await adminDb.collection(ASSETS_COLLECTION).doc(assetId).get();
  const data = snap.exists ? snap.data() : undefined;
  if (!data || data.userId !== ownerId) {
    throw new TradeUseCaseError(404, 'Asset non trovato.');
  }
  if (!isLedgerAssetType(data.type as AssetType)) {
    throw new TradeUseCaseError(422, 'Questo tipo di asset non usa il registro operazioni.');
  }
  return (data.currency as string) ?? 'EUR';
}

async function getOwnedTradeOrThrow(ownerId: string, transactionId: string): Promise<AssetTransaction> {
  const snap = await adminDb.collection(ASSET_TRANSACTIONS_COLLECTION).doc(transactionId).get();
  if (!snap.exists || snap.data()?.userId !== ownerId) {
    throw new TradeUseCaseError(404, 'Operazione non trovata.');
  }
  return docToAssetTransaction(snap.id, snap.data() as DocumentData);
}

/**
 * Where a trade's fee row lands: the category chosen in Impostazioni › Cashflow for fees, or null
 * when none is set (or it was deleted since). Read with the Admin SDK — a route has no signed-in
 * client — like `resolveDividendIncomeCategory`. A null never blocks the trade: the fee still
 * leaves the account, it just has no cashflow row.
 */
async function resolveTradeFeeCategory(ownerId: string): Promise<ExpenseFeeCategory | null> {
  const settingsDoc = await adminDb.collection('assetAllocationTargets').doc(ownerId).get();
  const settings = settingsDoc.exists ? settingsDoc.data() : null;
  if (!settings?.transferFeeCategoryId) return null;
  const categoryDoc = await adminDb.collection('expenseCategories').doc(settings.transferFeeCategoryId).get();
  if (!categoryDoc.exists || categoryDoc.data()?.userId !== ownerId) return null;
  const category = { ...withNormalizedType(categoryDoc.data() as Omit<ExpenseCategory, 'id'>), id: categoryDoc.id } as ExpenseCategory;
  return resolveExpenseFeeCategory([{ ...category, subCategories: category.subCategories ?? [] }], settings);
}

/** What a mutation does to the trade's fee row (decided before the transaction, applied in it). */
interface FeeWrite {
  plan: Exclude<TradeFeePlan, { kind: 'none' }>;
  ref: DocumentReference;
  category: ExpenseFeeCategory | null;
  /** Only a plan with a row to read: it may have been deleted by hand since. */
  readsExisting: boolean;
}

async function prepareFeeWrite(
  ownerId: string,
  fees: number | undefined,
  existingFeeExpenseId: string | undefined
): Promise<FeeWrite | undefined> {
  const category = normalizeFeePresent(fees) ? await resolveTradeFeeCategory(ownerId) : null;
  const plan = planTradeFee(fees, !!existingFeeExpenseId, !!category);
  if (plan.kind === 'none') return undefined;
  const ref = existingFeeExpenseId
    ? adminDb.collection(EXPENSES_COLLECTION).doc(existingFeeExpenseId)
    : adminDb.collection(EXPENSES_COLLECTION).doc();
  return { plan, ref, category, readsExisting: !!existingFeeExpenseId };
}

function normalizeFeePresent(fees: number | undefined): boolean {
  return fees !== undefined && Number.isFinite(fees) && fees > 0;
}

async function assertCashSettlementAsset(ownerId: string, cashAssetId: string): Promise<void> {
  const snap = await adminDb.collection(ASSETS_COLLECTION).doc(cashAssetId).get();
  const data = snap.exists ? snap.data() : undefined;
  if (!data || data.userId !== ownerId || data.assetClass !== 'cash' || data.type !== 'cash') {
    throw new TradeUseCaseError(422, 'Il conto di regolamento selezionato non è valido.');
  }
}

/**
 * date <= end of today (Italy day bounds — never setHours on Vercel). The future is the ONLY
 * global bound: a trade may carry any past date, so a user records today the shares bought two
 * years ago with their real date (2026-09-13). The one floor left is per asset — a migrated
 * asset's baseline, enforced by the replay's `BASELINE_NOT_FIRST` — and the Rendimenti flows read
 * an instrument's first appearance as its entry (`portfolioFlows.ts` § THE ENTRY MONTH).
 */
function assertDateNotInFuture(date: Date): void {
  const { end } = getItalyDayBoundsUtc();
  if (date.getTime() > end.getTime()) {
    throw new TradeUseCaseError(422, 'La data non può essere nel futuro.');
  }
}

/** Baseline is the frozen opening position: only quantity/pricePerUnit/note may change. */
function assertBaselineEditableFields(updates: Partial<AssetTransactionFormData>): void {
  if (
    updates.type !== undefined ||
    updates.date !== undefined ||
    updates.fees !== undefined ||
    updates.linkedCashAssetId !== undefined ||
    updates.withheldTaxEur !== undefined
  ) {
    throw new TradeUseCaseError(
      400,
      'Della posizione iniziale puoi modificare solo quantità, prezzo e nota.'
    );
  }
}

// ---------------------------------------------------------------------------
// Prepared mutation (everything network-bound is resolved BEFORE the transaction)
// ---------------------------------------------------------------------------

interface PreparedMutation {
  ownerId: string;
  assetId: string;
  op: 'set' | 'update' | 'delete';
  tradeRef: DocumentReference;
  /** The new/edited trade (in-memory, with id) used in the replay sequence. Absent for delete. */
  newTransaction?: AssetTransaction;
  /** The Firestore payload for the trade write. Absent for delete. */
  tradeDocData?: Record<string, unknown>;
  /** Id of the trade replaced (edit) or removed (delete). Absent for create. */
  targetTransactionId?: string;
  /** Reversal of old + application of new, aggregated per cash-asset docId (self-edit nets). */
  cashDeltaByDocId: Map<string, number>;
  /** The fee row to create, move or remove with the trade. Absent when the trade has none. */
  feeWrite?: FeeWrite;
  /**
   * The opening position the owner asked to register together with the FIRST trade of an asset
   * that carries a tracked quantity but no operation. Its price is resolved before the
   * transaction (network); its quantity is read inside it, from the asset doc the guard reads.
   */
  opening?: { ref: DocumentReference; pricePerUnit: number; priceEur: number };
  /** The account's portfolios, when the trade was sent with a split: a sale is then checked against what each one holds. */
  portfolioIds?: ReadonlySet<string>;
  /** Trade type whose result drives the response (new type for create/edit, old type for delete). */
  affectedType: AssetTransactionType;
  invalidationReason: string;
}

function normalizeShares(shares: PortfolioShare[] | undefined): PortfolioShare[] | undefined {
  return shares && shares.length > 0 ? shares.map(({ portfolioId, percent }) => ({ portfolioId, percent })) : undefined;
}

/** The account's portfolio ids, or undefined when the trade names none; a name that is not there is refused. */
async function resolvePortfolioIds(ownerId: string, shares: PortfolioShare[] | undefined): Promise<ReadonlySet<string> | undefined> {
  if (!shares) return undefined;
  const ids = new Set((await getPortfoliosAdmin(ownerId)).portfolios.map((portfolio) => portfolio.id));
  if (shares.some((share) => !ids.has(share.portfolioId))) {
    throw new TradeUseCaseError(422, 'Uno dei portafogli scelti non esiste più: ricontrolla la divisione.');
  }
  return ids;
}

/** Add sign·computeCashDelta(t) to the per-docId map (sign −1 reverses an old version, +1 applies). */
function addCashDelta(map: Map<string, number>, t: AssetTransaction, sign: 1 | -1): void {
  if (!t.linkedCashAssetId) return;
  const delta = sign * computeCashDelta(t); // 0 for adjustments — nothing to settle
  if (delta === 0) return;
  map.set(t.linkedCashAssetId, (map.get(t.linkedCashAssetId) ?? 0) + delta);
}

/**
 * Resolve the price of the opening position `withOpening` registers: the asset's own PMC (else its
 * price), converted like the migration baseline. Same id as the migration's, `baseline-${assetId}`,
 * so a retry overwrites and never duplicates.
 */
async function prepareOpening(
  ownerId: string,
  assetId: string
): Promise<NonNullable<PreparedMutation['opening']>> {
  const snap = await adminDb.collection(ASSETS_COLLECTION).doc(assetId).get();
  const data = snap.data() as Asset | undefined;
  if (!snap.exists || !data || data.userId !== ownerId) {
    throw new TradeUseCaseError(404, 'Asset non trovato.');
  }
  const asset = { ...data, id: assetId } as Asset;
  return {
    ref: adminDb.collection(ASSET_TRANSACTIONS_COLLECTION).doc(`baseline-${assetId}`),
    pricePerUnit: asset.averageCost ?? asset.currentPrice,
    priceEur: await resolveBaselinePriceEur(asset),
  };
}

async function prepareCreate(
  ownerId: string,
  data: AssetTransactionFormData,
  options: CreateTradeOptions = {}
): Promise<PreparedMutation> {
  await assertLedgerInitialized(ownerId);
  const currency = await getLedgerAssetCurrencyOrThrow(ownerId, data.assetId);
  assertDateNotInFuture(data.date);
  if (data.linkedCashAssetId) await assertCashSettlementAsset(ownerId, data.linkedCashAssetId);

  // priceEur resolved here (network) — never inside the Firestore transaction.
  const priceEur = await resolveTradePriceEur(currency, data.pricePerUnit, data.date);

  const tradeRef = adminDb.collection(ASSET_TRANSACTIONS_COLLECTION).doc();
  const now = new Date();
  const newTransaction: AssetTransaction = {
    id: tradeRef.id,
    userId: ownerId,
    assetId: data.assetId,
    type: data.type,
    date: data.date,
    quantity: data.quantity,
    pricePerUnit: data.pricePerUnit,
    priceEur,
    fees: data.fees,
    linkedCashAssetId: data.linkedCashAssetId,
    withheldTaxEur: data.type === 'sell' ? data.withheldTaxEur : undefined,
    indexationCoefficient: data.indexationCoefficient,
    portfolioShares: normalizeShares(data.portfolioShares),
    note: data.note,
    createdAt: now,
    updatedAt: now,
  };

  const portfolioIds = await resolvePortfolioIds(ownerId, newTransaction.portfolioShares);
  const feeWrite = await prepareFeeWrite(ownerId, newTransaction.fees, undefined);
  if (feeWrite) newTransaction.feeExpenseId = feeWrite.ref.id;

  const cashDeltaByDocId = new Map<string, number>();
  addCashDelta(cashDeltaByDocId, newTransaction, 1);

  const opening = options.withOpening ? await prepareOpening(ownerId, data.assetId) : undefined;

  return {
    ownerId,
    assetId: data.assetId,
    feeWrite,
    portfolioIds,
    opening,
    op: 'set',
    tradeRef,
    newTransaction,
    tradeDocData: buildTradeSetDocData(newTransaction),
    cashDeltaByDocId,
    affectedType: newTransaction.type,
    invalidationReason: 'asset_transaction_created',
  };
}

async function prepareEdit(
  ownerId: string,
  transactionId: string,
  updates: Partial<AssetTransactionFormData>
): Promise<PreparedMutation> {
  const oldTrade = await getOwnedTradeOrThrow(ownerId, transactionId);
  await assertLedgerInitialized(ownerId);
  const currency = await getLedgerAssetCurrencyOrThrow(ownerId, oldTrade.assetId);

  if (oldTrade.isBaseline) assertBaselineEditableFields(updates);

  // Merge: an absent key means "keep the old value" (JSON cannot carry an explicit undefined).
  const mergedType = updates.type ?? oldTrade.type;
  const mergedDate = updates.date ?? oldTrade.date;
  const mergedQuantity = updates.quantity ?? oldTrade.quantity;
  const mergedPricePerUnit = updates.pricePerUnit ?? oldTrade.pricePerUnit;
  const isAdjustment = mergedType === 'adjustment';
  // An absolute reset carries neither fees nor a cash settlement — normalize on a type change.
  const mergedFees = isAdjustment ? undefined : updates.fees !== undefined ? updates.fees : oldTrade.fees;
  const mergedLinkedCash = isAdjustment
    ? undefined
    : updates.linkedCashAssetId !== undefined
      ? updates.linkedCashAssetId
      : oldTrade.linkedCashAssetId;
  // The withheld tax belongs to a sale: a trade that stops being one drops it. A typed 0 is a
  // value (a gain offset by past losses), not an absence — it must not fall back to the old one.
  const mergedWithheldTax =
    mergedType !== 'sell'
      ? undefined
      : updates.withheldTaxEur !== undefined
        ? updates.withheldTaxEur
        : oldTrade.withheldTaxEur;
  const mergedNote = updates.note !== undefined ? updates.note : oldTrade.note;
  // The coefficient travels with the price it scaled: a price update carries its own (or none).
  const mergedIndexationCoefficient =
    updates.pricePerUnit !== undefined ? updates.indexationCoefficient : oldTrade.indexationCoefficient;

  assertDateNotInFuture(mergedDate);
  if (updates.linkedCashAssetId !== undefined && mergedLinkedCash) {
    await assertCashSettlementAsset(ownerId, mergedLinkedCash);
  }

  // Re-resolve priceEur only when price or date changed (otherwise reuse — avoids a network call).
  const priceEur =
    updates.pricePerUnit !== undefined || updates.date !== undefined
      ? await resolveTradePriceEur(currency, mergedPricePerUnit, mergedDate)
      : oldTrade.priceEur;

  const newTransaction: AssetTransaction = {
    ...oldTrade,
    type: mergedType,
    date: mergedDate,
    quantity: mergedQuantity,
    pricePerUnit: mergedPricePerUnit,
    priceEur,
    fees: mergedFees,
    linkedCashAssetId: mergedLinkedCash,
    withheldTaxEur: mergedWithheldTax,
    indexationCoefficient: mergedIndexationCoefficient,
    portfolioShares: updates.portfolioShares !== undefined ? normalizeShares(updates.portfolioShares) : oldTrade.portfolioShares,
    note: mergedNote,
    updatedAt: new Date(),
  };

  // Only a split sent now is checked: one saved before its portfolio was deleted must not block a new note.
  const portfolioIds = updates.portfolioShares !== undefined ? await resolvePortfolioIds(ownerId, newTransaction.portfolioShares) : undefined;
  const feeWrite = await prepareFeeWrite(ownerId, mergedFees, oldTrade.feeExpenseId);
  newTransaction.feeExpenseId = feeWrite && feeWrite.plan.kind !== 'delete' ? feeWrite.ref.id : undefined;

  const cashDeltaByDocId = new Map<string, number>();
  addCashDelta(cashDeltaByDocId, oldTrade, -1); // reverse the previous settlement
  addCashDelta(cashDeltaByDocId, newTransaction, 1); // apply the new one (nets if unchanged)

  return {
    ownerId,
    assetId: oldTrade.assetId,
    feeWrite,
    portfolioIds,
    op: 'update',
    tradeRef: adminDb.collection(ASSET_TRANSACTIONS_COLLECTION).doc(transactionId),
    newTransaction,
    tradeDocData: buildTradeUpdateDocData(newTransaction),
    targetTransactionId: transactionId,
    cashDeltaByDocId,
    affectedType: newTransaction.type,
    invalidationReason: 'asset_transaction_updated',
  };
}

async function prepareDelete(ownerId: string, transactionId: string): Promise<PreparedMutation> {
  const oldTrade = await getOwnedTradeOrThrow(ownerId, transactionId);
  if (oldTrade.isBaseline) {
    throw new TradeUseCaseError(400, 'La posizione iniziale non può essere eliminata.');
  }

  const cashDeltaByDocId = new Map<string, number>();
  addCashDelta(cashDeltaByDocId, oldTrade, -1); // reverse its settlement

  return {
    ownerId,
    assetId: oldTrade.assetId,
    feeWrite: await prepareFeeWrite(ownerId, undefined, oldTrade.feeExpenseId),
    op: 'delete',
    tradeRef: adminDb.collection(ASSET_TRANSACTIONS_COLLECTION).doc(transactionId),
    targetTransactionId: transactionId,
    cashDeltaByDocId,
    affectedType: oldTrade.type,
    invalidationReason: 'asset_transaction_deleted',
  };
}

// ---------------------------------------------------------------------------
// Atomic commit (ALL reads before ANY writes — AGENTS.md runTransaction)
// ---------------------------------------------------------------------------

async function commitTradeMutation(
  plan: PreparedMutation
): Promise<{
  derived: { quantity: number; averageCost: number | undefined; averageCostEur: number | undefined };
  realizedDelta?: number;
}> {
  const feeRowDates: Date[] = [];
  let outcome:
    | {
        derived: { quantity: number; averageCost: number | undefined; averageCostEur: number | undefined };
        realizedDelta?: number;
      }
    | undefined;

  await adminDb.runTransaction(async (tx: Transaction) => {
    // ── READS ────────────────────────────────────────────────────────────────
    // r1: every existing trade of the asset (equality-only query — no composite index).
    const tradesQuery = adminDb
      .collection(ASSET_TRANSACTIONS_COLLECTION)
      .where('userId', '==', plan.ownerId)
      .where('assetId', '==', plan.assetId);
    const existingSnap = await tx.get(tradesQuery);

    // r2: the asset doc (locks it for the transaction; confirms it still exists).
    const assetRef = adminDb.collection(ASSETS_COLLECTION).doc(plan.assetId);
    const assetSnap = await tx.get(assetRef);

    // r3: every cash asset touched by the aggregated deltas.
    const cashReads: { ref: DocumentReference; snap: DocumentSnapshot }[] = [];
    for (const docId of plan.cashDeltaByDocId.keys()) {
      const ref = adminDb.collection(ASSETS_COLLECTION).doc(docId);
      cashReads.push({ ref, snap: await tx.get(ref) });
    }

    // r4: the fee row the trade already names, when there is one (it may be gone by hand).
    const feeSnap = plan.feeWrite?.readsExisting ? await tx.get(plan.feeWrite.ref) : undefined;

    // ── COMPUTE (pure) ─────────────────────────────────────────────────────────
    const existing = existingSnap.docs.map((d) => docToAssetTransaction(d.id, d.data()));

    // Guard against the "silent wipe" gap: an asset can carry a manually-tracked, non-zero
    // `quantity` while having ZERO trades (imported data, or a quantity set after this owner's
    // one-shot ledger migration already ran). The FIRST trade ever written for such an asset would
    // otherwise replay from empty and overwrite that quantity with just the new trade's — exactly
    // the bug that hit XEON on 2026-09-04. Only the very first trade (existing.length === 0) is at
    // risk; every later mutation replays against real history and is unaffected.
    //
    // The remedy is the opening position (`isBaseline`, a BUY that moves no money): the owner asks
    // for it with `withOpening`, and it is written in THIS transaction, dated the day of the first
    // trade (a baseline outranks the trades of its own day in the replay), so either both exist or
    // neither does. An adjustment cannot be the remedy: it is a `set` with no history too.
    let openingTrade: AssetTransaction | undefined;
    if (plan.op === 'set' && existing.length === 0 && assetSnap.exists) {
      const priorQuantity = (assetSnap.data()?.quantity as number) ?? 0;
      if (Math.abs(priorQuantity) > EPSILON) {
        if (!plan.opening || !plan.newTransaction) {
          throw new TradeUseCaseError(
            409,
            `Questo asset ha già una quantità tracciata (${Number(priorQuantity.toFixed(6))}) ma nessuna operazione nel registro: la prima operazione la sovrascriverebbe invece di sommarsi. Conferma di registrare anche la posizione iniziale con quella quantità, poi salva questa operazione.`
          );
        }
        const now = new Date();
        openingTrade = {
          id: plan.opening.ref.id,
          userId: plan.ownerId,
          assetId: plan.assetId,
          type: 'buy',
          isBaseline: true,
          date: plan.newTransaction.date,
          quantity: priorQuantity,
          pricePerUnit: plan.opening.pricePerUnit,
          priceEur: plan.opening.priceEur,
          note: 'Posizione iniziale (quantità già tracciata)',
          createdAt: now,
          updatedAt: now,
        };
      }
    }

    const newSequence = buildNewSequence(openingTrade ? [openingTrade] : existing, plan);

    // replayTransactions throws LedgerValidationError (→ 422) on any invalid history.
    const newState = replayTransactions(newSequence);
    const derived = buildDerivedAssetFields(newState);
    const written = plan.newTransaction;
    if (plan.portfolioIds && written?.type === 'sell' && portfolioQuantities(newSequence, plan.portfolioIds).oversoldTransactionIds.includes(written.id)) {
      throw new TradeUseCaseError(422, 'Un portafoglio venderebbe più quote di quelle che ha: cambia la divisione della vendita.');
    }

    // Realized P&L of THIS operation = cumulative(new) − cumulative(old). Best-effort: if the
    // pre-existing history is somehow invalid, skip the figure rather than fail the mutation.
    let realizedDelta: number | undefined;
    try {
      const oldState = replayTransactions(existing);
      realizedDelta = newState.realizedPnlEur - oldState.realizedPnlEur;
    } catch {
      realizedDelta = undefined;
    }

    if (!assetSnap.exists) {
      throw new TradeUseCaseError(404, 'Asset non trovato.');
    }

    // ── WRITES ───────────────────────────────────────────────────────────────
    // w0: the opening position, when one was asked for and needed.
    if (openingTrade && plan.opening) {
      tx.set(plan.opening.ref, buildTradeSetDocData(openingTrade));
    }
    // w1: the trade doc.
    if (plan.op === 'set') {
      tx.set(plan.tradeRef, plan.tradeDocData!);
    } else if (plan.op === 'update') {
      tx.update(plan.tradeRef, plan.tradeDocData!);
    } else {
      tx.delete(plan.tradeRef);
    }

    // w2: derived asset fields. NEVER deleteField() holdingStartDate — undefined means "leave
    // untouched"; removeUndefinedDeep drops the undefined key so the
    // stored value survives. Written directly, NOT via updateAsset (whose undefined→deleteField()
    // for averageCost is exactly the trap we avoid). Same "leave untouched at qty 0" posture for
    // averageCostEur as for averageCost — see buildDerivedAssetFields.
    tx.update(
      assetRef,
      removeUndefinedDeep({
        quantity: derived.quantity,
        averageCost: derived.averageCost,
        averageCostEur: derived.averageCostEur,
        updatedAt: new Date(),
        ...(derived.holdingStartDate !== undefined ? { holdingStartDate: derived.holdingStartDate } : {}),
      })
    );

    // w4: the fee row. A row deleted by hand since is born again by the next save of the trade.
    if (plan.feeWrite) {
      const { plan: feePlan, ref: feeRef, category } = plan.feeWrite;
      const rowExists = !!feeSnap?.exists;
      const trade = plan.newTransaction;
      // The fee row's dates before and after, for its monthly totals (doc/totali-mensili § 5.2).
      if (rowExists && feeSnap?.data()?.date) feeRowDates.push(toDate(feeSnap.data()!.date));
      if (trade && feePlan.kind !== 'delete') feeRowDates.push(trade.date);
      if (feePlan.kind === 'delete') {
        if (rowExists) tx.delete(feeRef);
      } else if (rowExists) {
        tx.update(feeRef, { amount: -feePlan.amount, date: trade!.date, updatedAt: new Date() });
      } else if (category && trade) {
        const assetData = assetSnap.data();
        tx.set(
          feeRef,
          buildTradeFeeExpenseDoc({
            userId: plan.ownerId,
            tradeId: trade.id,
            amount: feePlan.amount,
            date: trade.date,
            category,
            notes: describeTradeFeeNote(trade.type, (assetData?.ticker as string | undefined) || (assetData?.name as string | undefined)),
            now: new Date(),
          })
        );
      }
    }

    // w3: cash settlements (skip zero and missing accounts, like updateCashAssetBalancesAtomic).
    for (const { ref, snap } of cashReads) {
      const delta = plan.cashDeltaByDocId.get(ref.id) ?? 0;
      if (delta === 0) continue;
      if (!snap.exists) {
        console.warn('[assetTransactionUseCase] Skipping cash settlement: asset not found', { assetId: ref.id });
        continue;
      }
      const currentQuantity = (snap.data()?.quantity as number) ?? 0;
      tx.update(ref, { quantity: roundToCents(currentQuantity + delta), updatedAt: new Date() });
    }

    outcome = {
      derived: { quantity: derived.quantity, averageCost: derived.averageCost, averageCostEur: derived.averageCostEur },
      realizedDelta,
    };
  });

  if (!outcome) {
    throw new Error('Trade mutation transaction produced no result');
  }

  // After commit: the hero total and asset table both change when a settlement moves cash.
  await invalidateDashboardOverviewSummaryServer(plan.ownerId, plan.invalidationReason);
  await rebuildExpenseTotalsForDates(plan.ownerId, feeRowDates, plan.invalidationReason);
  return outcome;
}

/**
 * RQ7/RQ8 (doc/dividendi-quantita): once the ledger write is committed, the instrument's open
 * dividends and coupons follow the new position. OUTSIDE the transaction and never critical: the
 * trade is already written, so a failure is logged and the daily cron re-checks on the payment day.
 */
async function syncDividendsAfterTrade(ownerId: string, assetId: string): Promise<void> {
  try {
    await syncOpenPaymentsForAsset(ownerId, assetId);
  } catch (error) {
    console.error('[assetTransactionUseCase] syncOpenPaymentsForAsset failed (non-critical):', error);
  }
}

/** Splice the mutation into the existing trade list: append (create), replace (edit), drop (delete). */
function buildNewSequence(existing: AssetTransaction[], plan: PreparedMutation): AssetTransaction[] {
  if (plan.op === 'set') {
    return [...existing, plan.newTransaction!];
  }
  if (plan.op === 'update') {
    return existing.map((t) => (t.id === plan.targetTransactionId ? plan.newTransaction! : t));
  }
  return existing.filter((t) => t.id !== plan.targetTransactionId);
}

function buildResult(plan: PreparedMutation, commit: Awaited<ReturnType<typeof commitTradeMutation>>): TradeMutationResult {
  const includeRealized = plan.affectedType === 'sell' && commit.realizedDelta !== undefined;
  return {
    transactionId: plan.tradeRef.id,
    derived: commit.derived,
    ...(includeRealized ? { realizedPnlEur: commit.realizedDelta } : {}),
  };
}

// ---------------------------------------------------------------------------
// Public use-case API
// ---------------------------------------------------------------------------

export interface CreateTradeOptions {
  /** Also register the asset's already-tracked quantity as its opening position (first trade only). */
  withOpening?: boolean;
}

export async function createAssetTransaction(
  ownerId: string,
  data: AssetTransactionFormData,
  options: CreateTradeOptions = {}
): Promise<TradeMutationResult> {
  const plan = await prepareCreate(ownerId, data, options);
  const commit = await commitTradeMutation(plan);
  await syncDividendsAfterTrade(plan.ownerId, plan.assetId);
  return buildResult(plan, commit);
}

export async function updateAssetTransaction(
  ownerId: string,
  transactionId: string,
  updates: Partial<AssetTransactionFormData>
): Promise<TradeMutationResult> {
  const plan = await prepareEdit(ownerId, transactionId, updates);
  const commit = await commitTradeMutation(plan);
  await syncDividendsAfterTrade(plan.ownerId, plan.assetId);
  return buildResult(plan, commit);
}

export async function deleteAssetTransaction(
  ownerId: string,
  transactionId: string
): Promise<TradeMutationResult> {
  const plan = await prepareDelete(ownerId, transactionId);
  const commit = await commitTradeMutation(plan);
  await syncDividendsAfterTrade(plan.ownerId, plan.assetId);
  return buildResult(plan, commit);
}

/**
 * Give ONE split to many purchases already in the ledger. Position, prices and accounts do not move:
 * only `portfolioShares` is written, so there is nothing to replay. An empty split takes it away.
 * All or nothing: one trade that is not the owner's, or not a purchase, refuses the whole request.
 */
export async function assignPortfolioShares(ownerId: string, transactionIds: string[], shares: PortfolioShare[]): Promise<{ assigned: number }> {
  const portfolioShares = normalizeShares(shares);
  await resolvePortfolioIds(ownerId, portfolioShares);
  const refs = [...new Set(transactionIds)].map((id) => adminDb.collection(ASSET_TRANSACTIONS_COLLECTION).doc(id));
  await adminDb.runTransaction(async (tx: Transaction) => {
    const snaps = await Promise.all(refs.map((ref) => tx.get(ref)));
    for (const snap of snaps) {
      if (!snap.exists || snap.data()?.userId !== ownerId) throw new TradeUseCaseError(404, 'Operazione non trovata.');
      if (snap.data()?.type === 'sell') throw new TradeUseCaseError(422, 'Una vendita non si assegna insieme agli acquisti: si divide dalla sua scheda.');
    }
    const updatedAt = new Date();
    for (const ref of refs) tx.update(ref, { portfolioShares: portfolioShares ?? FieldValue.delete(), updatedAt });
  });
  await invalidateDashboardOverviewSummaryServer(ownerId, 'portfolio_shares_assigned');
  return { assigned: refs.length };
}

/**
 * Delete EVERY trade for one asset, no replay — the ledger-orphan fix for converting a ledger asset
 * (stock/etf/bond/crypto/commodity) to `pensionFund`. The asset is about to leave the ledger
 * for good: `pensionFund` is not a
 * LEDGER_ASSET_TYPE, so the caller's metadata write already stopped deriving quantity/PMC from these
 * trades. Left in place, they would still be summed by ledger consumers keyed on `assetId` alone
 * (e.g. Rendimenti "Capitale investito") even though the asset itself no longer looks like a ledger
 * position — a silent, hard-to-diagnose overcount. Batched delete, well under Firestore's 500-op cap
 * for a single asset's trade history.
 *
 * Not exposed for any other use case: a still-ledger asset must never lose its trades this way (use
 * `deleteAssetTransaction` for a single trade, which re-validates the replay).
 */
export async function deleteAllAssetTransactionsForAsset(
  ownerId: string,
  assetId: string
): Promise<number> {
  const snap = await adminDb
    .collection(ASSET_TRANSACTIONS_COLLECTION)
    .where('userId', '==', ownerId)
    .where('assetId', '==', assetId)
    .get();

  if (snap.empty) return 0;

  const batch = adminDb.batch();
  for (const doc of snap.docs) {
    batch.delete(doc.ref);
  }
  await batch.commit();
  await syncDividendsAfterTrade(ownerId, assetId);
  return snap.docs.length;
}

// ---------------------------------------------------------------------------
// Migration (idempotent, per-user, server-side)
// ---------------------------------------------------------------------------

/**
 * One-shot migration: every ledger asset with quantity > 0 gets ONE baseline BUY freezing the
 * position held at migration time. Idempotent — the meta doc's presence is the "done" signal, and
 * deterministic baseline ids (`baseline-${assetId}`) make a crashed re-run overwrite, not duplicate.
 * Does NOT touch the asset docs: quantity/PMC are identical by construction and holdingStartDate
 * must not move (invariant #4).
 */
export async function migrateAssetLedger(ownerId: string): Promise<MigrationResult> {
  const metaRef = adminDb.collection(ASSET_TRANSACTIONS_META_COLLECTION).doc(ownerId);
  const metaSnap = await metaRef.get();
  if (metaSnap.exists) {
    return { alreadyMigrated: true };
  }

  const assets = await getUserAssetsAdmin(ownerId);
  const ledgerAssets = assets.filter((a) => isLedgerAssetType(a.type) && a.quantity > 0);

  // Start-of-day Italy of migration day: the date of every baseline BUY (and, through the replay,
  // the floor of the migrated assets' trades only — an asset without a baseline accepts any past
  // date since 2026-09-13).
  const { start: baselineDate } = getItalyDayBoundsUtc();
  const now = new Date();

  // Batched writes, well under Firestore's 500-op cap (costCenterService precedent uses ≤400).
  let batch = adminDb.batch();
  let opsInBatch = 0;
  for (const asset of ledgerAssets) {
    const priceEur = await resolveBaselinePriceEur(asset);
    const baselineRef = adminDb.collection(ASSET_TRANSACTIONS_COLLECTION).doc(`baseline-${asset.id}`);
    batch.set(
      baselineRef,
      removeUndefinedDeep({
        userId: ownerId,
        assetId: asset.id,
        type: 'buy' as const,
        isBaseline: true,
        date: baselineDate,
        quantity: asset.quantity,
        // No PMC → the position starts at market; returns are then measured from today (user decision).
        pricePerUnit: asset.averageCost ?? asset.currentPrice,
        priceEur,
        note: 'Posizione iniziale (migrazione registro operazioni)',
        createdAt: now,
        updatedAt: now,
      })
    );
    opsInBatch++;
    if (opsInBatch >= 400) {
      await batch.commit();
      batch = adminDb.batch();
      opsInBatch = 0;
    }
  }
  if (opsInBatch > 0) await batch.commit();

  // Meta doc LAST — its presence marks the migration complete.
  await metaRef.set(
    removeUndefinedDeep({
      userId: ownerId,
      migratedAt: now,
      baselineDate,
      migratedAssetCount: ledgerAssets.length,
      createdAt: now,
      updatedAt: now,
    })
  );

  return { migratedAssetCount: ledgerAssets.length, baselineDate };
}

// ---------------------------------------------------------------------------
// averageCostEur backfill (idempotent, per-user, server-side)
// ---------------------------------------------------------------------------

export type AverageCostEurBackfillResult =
  | { alreadyBackfilled: true }
  | { alreadyBackfilled?: false; recomputedAssetCount: number; skippedAssetCount: number };

/**
 * One-shot backfill of `averageCostEur` onto ledger asset docs that predate the field. No new FX
 * lookups: every trade has carried a correct trade-date `priceEur` since the ledger shipped
 * (including the migration baseline — resolveBaselinePriceEur), so this is a pure re-projection of
 * data already in `assetTransactions` via buildDerivedAssetFields, exactly what every trade mutation
 * already writes going forward (commitTradeMutation). Writes ONLY `averageCostEur` — the field it
 * exists to add: quantity and the native PMC are already the replay's (every mutation rewrites
 * them), and a backfill that also rewrote them could move a figure the owner did not ask to move.
 * Never holdingStartDate (invariant #4).
 *
 * Idempotent — `averageCostEurBackfilledAt` on the ledger meta doc is the "done" signal. Requires the
 * meta doc to already exist (ledger migration must have run first, and the caller is expected to have
 * awaited migrateAssetLedger before this): with no meta doc yet there is nothing to backfill, and this
 * returns a no-op WITHOUT creating one, so it can never be mistaken by migrateAssetLedger for
 * "already migrated".
 *
 * One asset's failure (a ledger the replay rejects, a write that errors) is logged and counted in
 * `skippedAssetCount`, never fatal: the other assets get their field, the done-signal is still
 * written — that asset keeps whatever G/P it had, and its next trade mutation projects the field
 * the normal way. Re-running on every visit for a ledger that is broken anyway would cost a full
 * ledger read per page load and fix nothing.
 */
export async function backfillAverageCostEur(ownerId: string): Promise<AverageCostEurBackfillResult> {
  const metaRef = adminDb.collection(ASSET_TRANSACTIONS_META_COLLECTION).doc(ownerId);
  const metaSnap = await metaRef.get();
  if (!metaSnap.exists || metaSnap.data()?.averageCostEurBackfilledAt) {
    return { alreadyBackfilled: true };
  }

  const assets = await getUserAssetsAdmin(ownerId);
  const ledgerAssets = assets.filter((a) => isLedgerAssetType(a.type) && a.quantity > 0);

  let recomputedAssetCount = 0;
  let skippedAssetCount = 0;
  for (const asset of ledgerAssets) {
    try {
      const tradesSnap = await adminDb
        .collection(ASSET_TRANSACTIONS_COLLECTION)
        .where('userId', '==', ownerId)
        .where('assetId', '==', asset.id)
        .get();
      if (tradesSnap.empty) continue;

      const trades = tradesSnap.docs.map((d) => docToAssetTransaction(d.id, d.data() as DocumentData));
      const { averageCostEur } = buildDerivedAssetFields(replayTransactions(trades));
      if (averageCostEur === undefined) continue; // a closed position: nothing to stand a G/P on
      await adminDb.collection(ASSETS_COLLECTION).doc(asset.id).update({ averageCostEur, updatedAt: new Date() });
      recomputedAssetCount += 1;
    } catch (error) {
      skippedAssetCount += 1;
      console.error(`[backfillAverageCostEur] asset ${asset.id} skipped:`, error);
    }
  }

  await metaRef.update({ averageCostEurBackfilledAt: new Date(), updatedAt: new Date() });

  // Every G/P figure of the overview payload reads averageCostEur (dashboardOverviewService).
  if (recomputedAssetCount > 0) {
    await invalidateDashboardOverviewSummaryServer(ownerId, 'average_cost_eur_backfilled');
  }

  return { recomputedAssetCount, skippedAssetCount };
}
