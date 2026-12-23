'use client';

/**
 * EXTERNAL PORTFOLIO SERVICE (client) — the portfolios outside the wealth, through
 * /api/external-portfolios only. Every write answers with the whole picture; a failure carries the
 * server's own Italian sentence.
 */

import { authenticatedFetch } from '@/lib/utils/authFetch';
import { userFacingError } from '@/lib/utils/dialogNarrative';
import type {
  ExternalInstrumentInput,
  ExternalPortfolioInput,
  ExternalPortfoliosState,
  ExternalTradeInput,
  LinkableExpense,
} from '@/types/externalPortfolios';
import type { CashView } from '@/types/portfolios';

const BASE = '/api/external-portfolios';
const pathOf = (portfolioId: string, rest = ''): string => `${BASE}/${encodeURIComponent(portfolioId)}${rest}`;
const withOwner = (path: string, ownerId: string): string => `${path}?userId=${encodeURIComponent(ownerId)}`;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await authenticatedFetch(path, init);
  const body = (await response.json().catch(() => null)) as (T & { error?: unknown }) | null;
  if (!response.ok || !body) {
    throw userFacingError(typeof body?.error === 'string' && response.status !== 400 ? body.error : 'Il portafoglio non è stato salvato. Riprova.');
  }
  return body;
}

const send = <T = ExternalPortfoliosState>(method: 'POST' | 'PATCH', path: string, body: unknown): Promise<T> =>
  request<T>(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** The operations brought in step with the expenses, then the picture; `readOnly` (the demo) only reads. */
export async function loadExternalPortfolios(ownerId: string, readOnly: boolean): Promise<ExternalPortfoliosState> {
  const response = readOnly
    ? await authenticatedFetch(withOwner(BASE, ownerId))
    : await authenticatedFetch(`${BASE}/sync`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: ownerId }) });
  if (!response.ok) throw new Error(`Failed to read the external portfolios (${response.status})`);
  return response.json();
}

export const createExternalPortfolio = (ownerId: string, portfolio: ExternalPortfolioInput) =>
  send<{ id: string; state: ExternalPortfoliosState }>('POST', BASE, { userId: ownerId, portfolio });

export type ExternalPortfolioPatch =
  | { cashView: CashView }
  | { portfolio: ExternalPortfolioInput }
  | { instrument: ExternalInstrumentInput }
  | { removeInstrumentId: string };

export const patchExternalPortfolio = (ownerId: string, portfolioId: string, patch: ExternalPortfolioPatch) =>
  send('PATCH', pathOf(portfolioId), { userId: ownerId, patch });

export const deleteExternalPortfolio = (ownerId: string, portfolioId: string) =>
  request<ExternalPortfoliosState>(withOwner(pathOf(portfolioId), ownerId), { method: 'DELETE' });

export interface ExternalLinkBody {
  instrumentId: string | null;
  linkIds: string[];
  unlinkIds: string[];
  category: { categoryId: string; subCategoryId?: string };
}

export const linkExternalExpenses = (ownerId: string, portfolioId: string, link: ExternalLinkBody) =>
  send('POST', pathOf(portfolioId, '/expenses'), { userId: ownerId, link });

export async function getLinkableExpenses(ownerId: string, portfolioId: string, categoryId: string, subCategoryId?: string): Promise<LinkableExpense[]> {
  const sub = subCategoryId ? `&subCategoryId=${encodeURIComponent(subCategoryId)}` : '';
  const response = await authenticatedFetch(`${withOwner(pathOf(portfolioId, '/expenses'), ownerId)}&categoryId=${encodeURIComponent(categoryId)}${sub}`);
  if (!response.ok) throw new Error(`Failed to read the linkable expenses (${response.status})`);
  return ((await response.json()) as { expenses: LinkableExpense[] }).expenses;
}

/** `tradeId` null = a new operation. */
export const saveExternalTrade = (ownerId: string, portfolioId: string, tradeId: string | null, trade: ExternalTradeInput | Pick<ExternalTradeInput, 'quantity' | 'priceEur' | 'fees'>) =>
  tradeId
    ? send('PATCH', pathOf(portfolioId, `/trades/${encodeURIComponent(tradeId)}`), { userId: ownerId, trade })
    : send('POST', pathOf(portfolioId, '/trades'), { userId: ownerId, trade });

export const deleteExternalTrade = (ownerId: string, portfolioId: string, tradeId: string) =>
  request<ExternalPortfoliosState>(withOwner(pathOf(portfolioId, `/trades/${encodeURIComponent(tradeId)}`), ownerId), { method: 'DELETE' });

/** «Fa parte del mio patrimonio» on an empty portfolio. */
export const movePortfolio = (ownerId: string, portfolioId: string, inNetWorth: boolean) =>
  send<{ ok: true }>('POST', `/api/portfolios/${encodeURIComponent(portfolioId)}/move`, { userId: ownerId, inNetWorth });
