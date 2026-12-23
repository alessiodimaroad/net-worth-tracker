/**
 * Portfolios OUTSIDE the owner's wealth (doc/portafogli/README.md § Fase 2): a plan followed for
 * somebody else, fed by expenses. Kept in collections of their own — never in `assets`,
 * `assetTransactions` or `portfolios`, which net worth, returns, FIRE and the emails read — so no
 * reader can count them by forgetting a filter (`__tests__/externalPortfolioIsolation.test.ts`).
 *
 * `externalPortfolios/{ownerId}` is one document, `externalTrades/{id}` one per operation. Both are
 * read and written by the server only (`app/api/external-portfolios/*`).
 */

import type { AssetClass } from '@/types/assets';
import type { Portfolio, PortfolioInput } from '@/types/portfolios';

export const EXTERNAL_PORTFOLIOS_COLLECTION = 'externalPortfolios';
export const EXTERNAL_TRADES_COLLECTION = 'externalTrades';
export const MAX_EXTERNAL_INSTRUMENTS = 20;

export interface ExternalInstrument {
  id: string;
  name: string;
  /** As Yahoo writes it. Absent = no automatic price: every price is typed by hand. */
  ticker?: string;
  assetClass: AssetClass;
  subCategory?: string;
  /** Today's price typed by hand, in euro; read only while the market gives none. */
  manualPrice?: { eur: number; day: string };
}

export type ExternalInstrumentInput = Omit<ExternalInstrument, 'id' | 'manualPrice'> & { id?: string; manualPriceEur?: number };

export interface ExternalPortfolio extends Portfolio {
  instruments: ExternalInstrument[];
  /** Where its payments are filed: a new expense there proposes itself as a payment. */
  link?: { categoryId: string; subCategoryId?: string; instrumentId: string | null };
}

export type ExternalPortfolioInput = PortfolioInput;

/** Why an operation has no quantity yet: the market has not priced its day, or never will by itself. */
export type ExternalTradePending = 'waiting' | 'missing';

export interface ExternalTrade {
  id: string;
  portfolioId: string;
  /** `null` = a payment that stays in liquidity. */
  instrumentId: string | null;
  type: 'buy' | 'sell';
  /** Italian day, YYYY-MM-DD. */
  day: string;
  /** 0 while the price is pending. */
  quantity: number;
  priceEur: number;
  /** Commissions, and on a sale the tax withheld. */
  fees: number;
  /** The expense it was born from; its id is `expense_{expenseId}`, so it can never be made twice. */
  expenseId?: string;
  /** What that expense paid in. */
  contributedEur?: number;
  /** The day of the close used, when the exchange was shut on `day`. */
  priceDay?: string;
  /** Priced before the day's close: the next evening prices it again. */
  provisional?: true;
  pending?: ExternalTradePending;
  /** Quantity or price corrected by hand: never recomputed. */
  manuallyEdited?: true;
  createdAt: string; // ISO
}

/** An operation typed in the portfolio's page: no expense behind it. */
export interface ExternalTradeInput {
  instrumentId: string;
  type: 'buy' | 'sell';
  day: string;
  quantity: number;
  priceEur: number;
  fees: number;
}

export interface ExternalPrice {
  eur: number;
  day: string;
  source: 'market' | 'manual' | 'trade';
}

export interface ExternalHistoryPoint {
  day: string;
  value: number;
  contributed: number;
}

/** What the server answers to every call: the whole picture, so a write never needs a second read. */
export interface ExternalPortfoliosState {
  portfolios: ExternalPortfolio[];
  trades: ExternalTrade[];
  /** By instrument id. */
  prices: Record<string, ExternalPrice>;
  /** By portfolio id; empty when there is too little to draw. */
  history: Record<string, ExternalHistoryPoint[]>;
}

/** One past expense that can be linked. */
export interface LinkableExpense {
  id: string;
  day: string;
  /** Positive euro. */
  amount: number;
  label: string;
  categoryLabel: string;
  linked: boolean;
  /** What it buys, when it is linked. */
  instrumentId: string | null;
  /** It repeats, or is an instalment of a plan. */
  isSeries: boolean;
}
