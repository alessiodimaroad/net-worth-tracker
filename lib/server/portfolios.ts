import 'server-only';
import { adminDb } from '@/lib/firebase/admin';
import { invalidateDashboardOverviewSummaryServer } from '@/lib/services/dashboardOverviewInvalidation.server';
import { removeUndefinedDeep } from '@/lib/utils/firestoreData';
import {
  MAX_PORTFOLIOS,
  PORTFOLIOS_COLLECTION,
  type CashView,
  type Portfolio,
  type PortfolioAssignment,
  type PortfolioInput,
  type PortfolioShare,
  type PortfoliosDocument,
} from '@/types/portfolios';

/**
 * The separate portfolios, `portfolios/{ownerId}` (doc/portafogli/README.md). The Admin SDK is the
 * only door: the rules deny the client, so nothing has to be published for this to work. Every write
 * is a transaction on the one document, because two people can share the account.
 */

export class PortfolioError extends Error {
  constructor(public status: number, public userMessage: string) {
    super(userMessage);
    this.name = 'PortfolioError';
    Object.setPrototypeOf(this, PortfolioError.prototype);
  }
}

function toDocument(data: Record<string, unknown> | undefined): PortfoliosDocument {
  return {
    portfolios: (data?.portfolios ?? []) as Portfolio[],
    assignments: (data?.assignments ?? []) as PortfolioAssignment[],
    ...(data?.totalCashView === 'included' ? { totalCashView: 'included' as const } : {}),
  };
}

export async function getPortfoliosAdmin(ownerId: string): Promise<PortfoliosDocument> {
  const snap = await adminDb.collection(PORTFOLIOS_COLLECTION).doc(ownerId).get();
  return toDocument(snap.data());
}

/** Read, change and write the document in one transaction. `change` returns the next document or throws. */
async function mutate(ownerId: string, change: (current: PortfoliosDocument) => PortfoliosDocument): Promise<PortfoliosDocument> {
  const ref = adminDb.collection(PORTFOLIOS_COLLECTION).doc(ownerId);
  let next: PortfoliosDocument | undefined;
  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    next = removeUndefinedDeep(change(toDocument(snap.data()))) as PortfoliosDocument;
    tx.set(ref, { ...next, userId: ownerId, updatedAt: new Date() });
  });
  return next!;
}

function assertFreeName(portfolios: readonly Portfolio[], name: string, exceptId?: string): void {
  if (portfolios.some((portfolio) => portfolio.id !== exceptId && portfolio.name.trim().toLowerCase() === name.trim().toLowerCase())) {
    throw new PortfolioError(422, `Hai già un portafoglio «${name}»: scegli un altro nome.`);
  }
}

function indexOrThrow(portfolios: readonly Portfolio[], portfolioId: string): number {
  const index = portfolios.findIndex((portfolio) => portfolio.id === portfolioId);
  if (index < 0) throw new PortfolioError(404, 'Portafoglio non trovato.');
  return index;
}

export async function createPortfolio(ownerId: string, input: PortfolioInput): Promise<{ portfolio: Portfolio; document: PortfoliosDocument }> {
  const now = new Date().toISOString();
  const portfolio: Portfolio = { ...input, id: crypto.randomUUID(), createdAt: now, updatedAt: now };
  const document = await mutate(ownerId, (current) => {
    if (current.portfolios.length >= MAX_PORTFOLIOS) throw new PortfolioError(422, `Puoi avere al massimo ${MAX_PORTFOLIOS} portafogli.`);
    assertFreeName(current.portfolios, input.name);
    return { ...current, portfolios: [...current.portfolios, portfolio] };
  });
  await invalidateDashboardOverviewSummaryServer(ownerId, 'portfolio_created');
  return { portfolio, document };
}

/** The form's whole portfolio replaces the stored one; the id, the creation date and the liquidity view stay. */
export async function updatePortfolio(ownerId: string, portfolioId: string, input: PortfolioInput): Promise<PortfoliosDocument> {
  const document = await mutate(ownerId, (current) => {
    const index = indexOrThrow(current.portfolios, portfolioId);
    assertFreeName(current.portfolios, input.name, portfolioId);
    const { id, createdAt, cashView } = current.portfolios[index];
    const portfolios = [...current.portfolios];
    portfolios[index] = { ...input, id, createdAt, cashView, updatedAt: new Date().toISOString() };
    return { ...current, portfolios };
  });
  await invalidateDashboardOverviewSummaryServer(ownerId, 'portfolio_updated');
  return document;
}

export async function setPortfolioCashView(ownerId: string, portfolioId: string, cashView: CashView): Promise<PortfoliosDocument> {
  return mutate(ownerId, (current) => {
    const index = indexOrThrow(current.portfolios, portfolioId);
    const portfolios = [...current.portfolios];
    portfolios[index] = { ...portfolios[index], cashView };
    return { ...current, portfolios };
  });
}

/**
 * The portfolio and its direct assignments go. The trades keep the id in their split, and every
 * reader ignores an id it does not know: those units are outside again, with nothing rewritten.
 * An open accumulation plan that gives it a part stops the delete, as it stops an instrument's.
 */
export async function deletePortfolio(ownerId: string, portfolioId: string): Promise<PortfoliosDocument> {
  const plans = await adminDb.collection('accumulationPlans').where('userId', '==', ownerId).get();
  const inOpenPlan = plans.docs.some((doc) => {
    const plan = doc.data() as { status?: string; split?: PortfolioShare[] };
    return (plan.status === 'draft' || plan.status === 'active') && (plan.split ?? []).some((share) => share.portfolioId === portfolioId);
  });
  if (inOpenPlan) throw new PortfolioError(409, 'Il piano di accumulo gli dà una parte della rata: toglilo dal piano con «Rivedi il piano», poi eliminalo.');
  const document = await mutate(ownerId, (current) => {
    indexOrThrow(current.portfolios, portfolioId);
    return {
      ...current,
      portfolios: current.portfolios.filter((portfolio) => portfolio.id !== portfolioId),
      assignments: current.assignments.filter((assignment) => assignment.portfolioId !== portfolioId),
    };
  });
  await invalidateDashboardOverviewSummaryServer(ownerId, 'portfolio_deleted');
  return document;
}

export interface PortfoliosPatch {
  totalCashView?: CashView;
  assignments?: Array<{ assetId: string; slices: Array<Pick<PortfolioAssignment, 'portfolioId' | 'slice'>> }>;
}

export async function patchPortfolios(ownerId: string, patch: PortfoliosPatch): Promise<PortfoliosDocument> {
  const named = patch.assignments ?? [];
  const snaps = await Promise.all(named.map(({ assetId }) => adminDb.collection('assets').doc(assetId).get()));
  if (snaps.some((snap) => !snap.exists || snap.data()?.userId !== ownerId)) throw new PortfolioError(404, 'Asset non trovato.');

  const document = await mutate(ownerId, (current) => {
    const ids = new Set(current.portfolios.map((portfolio) => portfolio.id));
    if (named.some(({ slices }) => slices.some((slice) => !ids.has(slice.portfolioId)))) {
      throw new PortfolioError(422, 'Uno dei portafogli scelti non esiste più: ricontrolla la divisione.');
    }
    const touched = new Set(named.map(({ assetId }) => assetId));
    return {
      ...current,
      ...(patch.totalCashView ? { totalCashView: patch.totalCashView } : {}),
      assignments: [
        ...current.assignments.filter((assignment) => !touched.has(assignment.assetId)),
        ...named.flatMap(({ assetId, slices }) => slices.map((slice) => ({ assetId, ...slice }))),
      ],
    };
  });
  if (named.length > 0) await invalidateDashboardOverviewSummaryServer(ownerId, 'portfolio_assignments');
  return document;
}

/** An asset is being deleted: its direct assignments go with it. */
export async function removeAssetFromPortfolios(ownerId: string, assetId: string): Promise<boolean> {
  const current = await getPortfoliosAdmin(ownerId);
  if (!current.assignments.some((assignment) => assignment.assetId === assetId)) return false;
  await mutate(ownerId, (fresh) => ({ ...fresh, assignments: fresh.assignments.filter((assignment) => assignment.assetId !== assetId) }));
  return true;
}
