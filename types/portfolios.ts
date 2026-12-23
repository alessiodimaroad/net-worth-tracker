/**
 * Separate portfolios (doc/portafogli/README.md, D-PF1…): the owner's wealth split into two or more
 * strategies, each with its own target and rebalance rule. ONE document per account,
 * `portfolios/{ownerId}`, read and written by the server only (`app/api/portfolios/*`).
 *
 * No document, or an empty list = the app as it was: one target for everything.
 */

import type { AssetClass } from '@/types/assets';
import type { AssetSlice } from '@/lib/utils/assetSlice';
import type { RebalanceRule } from '@/lib/utils/allocationUtils';

export const PORTFOLIOS_COLLECTION = 'portfolios';

/** Where the liquidity goes in the percentages: beside them, or inside. */
export type CashView = 'separate' | 'included';

export type PortfolioHorizon = 'short' | 'medium' | 'long';

export type PortfolioModelId = 'golden-butterfly' | 'equity-gold-90-10' | 'sixty-forty' | 'permanent';

/**
 * One line of a target, in percent of the portfolio's INSTRUMENTS (liquidity left out); the lines
 * add up to 100. Without a `subCategory` the line is the whole class.
 */
export interface PortfolioTargetLine {
  assetClass: AssetClass;
  subCategory?: string;
  percent: number;
}

/** What a trade gave to each portfolio, in percent of the trade. The part up to 100 is outside. */
export interface PortfolioShare {
  portfolioId: string;
  percent: number;
}

export interface Portfolio {
  id: string;
  name: string;
  horizon?: PortfolioHorizon;
  /** The template the lines started from; the drift from it is shown, never enforced. */
  modelId?: PortfolioModelId;
  lines: PortfolioTargetLine[];
  /** Absent = the app's default rule (5/25, selling and buying). */
  rebalanceRule?: RebalanceRule;
  /** The last choice of the reader; absent = `separate`. */
  cashView?: CashView;
  /** The liquidity's own target, percent of instruments PLUS liquidity. Absent = it has none and never makes an order. */
  cashTargetPct?: number;
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

/** What the form sends; the server stamps the id and the dates. */
export type PortfolioInput = Omit<Portfolio, 'id' | 'createdAt' | 'updatedAt' | 'cashView'>;

/** A piece of an asset WITHOUT trades (an account, a property, a pension fund) given to a portfolio. */
export interface PortfolioAssignment {
  assetId: string;
  portfolioId: string;
  slice: AssetSlice;
}

export interface PortfoliosDocument {
  portfolios: Portfolio[];
  assignments: PortfolioAssignment[];
  /** «Tutto»'s own last choice; absent = `separate`. */
  totalCashView?: CashView;
}

export const MAX_PORTFOLIOS = 10;
export const MAX_PORTFOLIO_LINES = 20;

/** The portfolios as a written report says them (email, PDF, assistant): `lib/utils/portfolioReport.ts`. */
export interface PortfolioReport {
  rows: Array<{
    name: string;
    horizonLabel?: string;
    value: number;
    cashValue: number;
    /** «in linea», «2 voci fuori soglia», «1 strumento da classificare», «vuoto». */
    status: string;
    unclassifiedValue: number;
    /** Over the report's own period (`portfolioReturns.ts`), only when its writer measured it; null = not measurable. */
    returnPct?: number | null;
    gain?: number;
    lines: Array<{ label: string; currentPct: number; targetPct: number; differenceValue: number; offTarget: boolean }>;
  }>;
  outsideValue: number;
}
