'use client';

/**
 * PORTFOLIO SERVICE (client) — the separate portfolios, through /api/portfolios only (the rules deny
 * the collection to the client). Failures carry the server's own Italian sentence.
 */

import { doc, writeBatch } from 'firebase/firestore';
import { db } from '@/lib/firebase/config';
import { authenticatedFetch } from '@/lib/utils/authFetch';
import { userFacingError } from '@/lib/utils/dialogNarrative';
import { invalidateDashboardOverviewSummary } from '@/lib/services/dashboardOverviewInvalidation';
import type { Asset } from '@/types/assets';
import type { CashView, Portfolio, PortfolioAssignment, PortfolioInput, PortfoliosDocument } from '@/types/portfolios';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await authenticatedFetch(path, init);
  const body = (await response.json().catch(() => null)) as (T & { error?: unknown }) | null;
  if (!response.ok || !body) {
    throw userFacingError(typeof body?.error === 'string' && response.status !== 400 ? body.error : 'I portafogli non sono stati salvati. Riprova.');
  }
  return body;
}

const send = <T>(method: 'POST' | 'PATCH', path: string, body: unknown): Promise<T> =>
  request<T>(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export async function getPortfolios(ownerId: string): Promise<PortfoliosDocument> {
  const response = await authenticatedFetch(`/api/portfolios?userId=${encodeURIComponent(ownerId)}`);
  if (!response.ok) throw new Error(`Failed to read portfolios (${response.status})`);
  return response.json();
}

export function createPortfolio(ownerId: string, portfolio: PortfolioInput): Promise<{ portfolio: Portfolio; document: PortfoliosDocument }> {
  return send('POST', '/api/portfolios', { userId: ownerId, portfolio });
}

export function updatePortfolio(ownerId: string, portfolioId: string, portfolio: PortfolioInput): Promise<PortfoliosDocument> {
  return send('PATCH', `/api/portfolios/${encodeURIComponent(portfolioId)}`, { userId: ownerId, patch: { portfolio } });
}

export function deletePortfolio(ownerId: string, portfolioId: string): Promise<PortfoliosDocument> {
  return request(`/api/portfolios/${encodeURIComponent(portfolioId)}?userId=${encodeURIComponent(ownerId)}`, { method: 'DELETE' });
}

/** The liquidity view of one portfolio, or of «Tutto» with `portfolioId` null. */
export function saveCashView(ownerId: string, portfolioId: string | null, cashView: CashView): Promise<PortfoliosDocument> {
  return portfolioId
    ? send('PATCH', `/api/portfolios/${encodeURIComponent(portfolioId)}`, { userId: ownerId, patch: { cashView } })
    : send('PATCH', '/api/portfolios', { userId: ownerId, patch: { totalCashView: cashView } });
}

export function saveAssignments(
  ownerId: string,
  assignments: Array<{ assetId: string; slices: Array<Pick<PortfolioAssignment, 'portfolioId' | 'slice'>> }>
): Promise<PortfoliosDocument> {
  return send('PATCH', '/api/portfolios', { userId: ownerId, patch: { assignments } });
}

/** One classified piece: the asset, and which leg of it when it is a composite one. */
export interface SubCategoryChange {
  asset: Asset;
  legIndex: number | null;
  subCategory: string;
}

/**
 * «Classifica i tuoi strumenti»: write the sub-category alone, on every asset at once. Not through
 * `updateAsset`, which clears the cost, the tax rate and the alias a partial caller does not send.
 */
export async function saveSubCategories(ownerId: string, changes: SubCategoryChange[]): Promise<void> {
  const batch = writeBatch(db);
  const updatedAt = new Date();
  for (const asset of new Set(changes.map((change) => change.asset))) {
    const own = changes.filter((change) => change.asset === asset);
    const whole = own.find((change) => change.legIndex === null);
    const composition = asset.composition?.map((leg, index) => {
      const change = own.find((candidate) => candidate.legIndex === index);
      return change ? { ...leg, subCategory: change.subCategory } : leg;
    });
    batch.update(doc(db, 'assets', asset.id), {
      ...(whole ? { subCategory: whole.subCategory } : {}),
      ...(own.some((change) => change.legIndex !== null) && composition ? { composition } : {}),
      updatedAt,
    });
  }
  await batch.commit();
  await invalidateDashboardOverviewSummary(ownerId, 'asset_updated');
}
