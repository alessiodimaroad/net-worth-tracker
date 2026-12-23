/**
 * The target templates a portfolio can start from. The weights of the ones Rendimenti also offers as
 * a benchmark are held to `lib/constants/benchmarks.ts` by `__tests__/portfolioTargets.test.ts`.
 *
 * The sub-category names are the ones written on the instruments, so they stay stable: renaming one
 * here would orphan every asset classified with it.
 */

import type { AssetClass } from '@/types/assets';
import type { PortfolioModelId, PortfolioTargetLine } from '@/types/portfolios';

export const LARGE_CAP = 'Large cap';
export const SMALL_CAP_VALUE = 'Small cap value';
export const LONG_BONDS = 'Obbligazioni lunghe';
export const SHORT_BONDS = 'Obbligazioni brevi';
/** `DEFAULT_SUB_CATEGORIES.commodity`'s own name; an account that calls it «Oro» keeps its name (`resolveModelLines`). */
export const GOLD = 'Gold';

export interface PortfolioModel {
  id: PortfolioModelId;
  name: string;
  description: string;
  lines: readonly PortfolioTargetLine[];
}

const line = (assetClass: AssetClass, percent: number, subCategory?: string): PortfolioTargetLine =>
  subCategory ? { assetClass, subCategory, percent } : { assetClass, percent };

export const PORTFOLIO_MODELS: readonly PortfolioModel[] = [
  {
    id: 'golden-butterfly',
    name: 'Golden Butterfly',
    description: 'Cinque voci al 20%: large cap, small cap value, obbligazioni lunghe, brevi e oro.',
    lines: [
      line('equity', 20, LARGE_CAP),
      line('equity', 20, SMALL_CAP_VALUE),
      line('bonds', 20, LONG_BONDS),
      line('bonds', 20, SHORT_BONDS),
      line('commodity', 20, GOLD),
    ],
  },
  {
    id: 'equity-gold-90-10',
    name: '90/10 azioni e oro',
    description: 'Azioni al 90%, senza distinguere large e small cap, e oro al 10%.',
    lines: [line('equity', 90), line('commodity', 10, GOLD)],
  },
  {
    id: 'sixty-forty',
    name: '60/40',
    description: 'Azioni al 60% e obbligazioni al 40%.',
    lines: [line('equity', 60), line('bonds', 40)],
  },
  {
    id: 'permanent',
    name: 'Permanent Portfolio',
    description: 'Azioni, obbligazioni lunghe, obbligazioni brevi e oro al 25% ciascuna.',
    lines: [line('equity', 25), line('bonds', 25, LONG_BONDS), line('bonds', 25, SHORT_BONDS), line('commodity', 25, GOLD)],
  },
];

/** The sub-categories a line can always pick, whatever the account already uses. */
export const PORTFOLIO_SUB_CATEGORIES: Partial<Record<AssetClass, readonly string[]>> = {
  equity: [LARGE_CAP, SMALL_CAP_VALUE],
  bonds: [LONG_BONDS, SHORT_BONDS],
  commodity: [GOLD],
};

/** What no portfolio claims, by its one name. */
export const OUTSIDE_LABEL = 'Fuori dai portafogli';
