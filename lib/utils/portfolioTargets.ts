/**
 * A portfolio's target, line by line in percent of its instruments (doc/portafogli/README.md § Target).
 * Pure: the form, the server and the balance read the same rules.
 */

import type { Asset, AssetAllocationTarget, AssetClass } from '@/types/assets';
import { MAX_PORTFOLIO_LINES, type Portfolio, type PortfolioTargetLine } from '@/types/portfolios';
import { GOLD, PORTFOLIO_MODELS, PORTFOLIO_SUB_CATEGORIES, type PortfolioModel } from '@/lib/constants/portfolioModels';
import { ASSET_CLASS_LABELS, ASSET_CLASS_SEQUENCE } from '@/lib/utils/allocationUtils';
import { findDefaultGoldSubCategory } from '@/lib/utils/monteCarloMarket';

/** Two decimals: 33,33 + 33,33 + 33,34 is 100. */
export const LINES_SUM_TOLERANCE = 0.01;

const normalize = (name: string | undefined): string => (name ?? '').trim().toLowerCase();
const round2 = (value: number): number => Math.round(value * 100) / 100;

export function lineKey(line: Pick<PortfolioTargetLine, 'assetClass' | 'subCategory'>): string {
  return `${line.assetClass}:${normalize(line.subCategory)}`;
}

/** «Azioni · Large cap», «Azioni»; gold is said as the reader calls it, «Oro». */
export function lineLabel(line: Pick<PortfolioTargetLine, 'assetClass' | 'subCategory'>): string {
  const className = ASSET_CLASS_LABELS[line.assetClass] ?? line.assetClass;
  if (!line.subCategory) return className;
  if (line.assetClass === 'commodity' && findDefaultGoldSubCategory([line.subCategory])) return 'Oro';
  // «Obbligazioni · Obbligazioni lunghe» says the class twice.
  return normalize(line.subCategory).startsWith(normalize(className)) ? line.subCategory : `${className} · ${line.subCategory}`;
}

export function sameSubCategory(a: string | undefined, b: string | undefined): boolean {
  return normalize(a) === normalize(b);
}

export function findModel(id: string | undefined): PortfolioModel | undefined {
  return PORTFOLIO_MODELS.find((model) => model.id === id);
}

/** The names the account already gives its commodity sub-categories, to reuse «Oro» if that is what it says. */
export function accountGoldName(assets: readonly Asset[]): string {
  const names = assets.flatMap((asset) => [
    ...(asset.assetClass === 'commodity' && asset.subCategory ? [asset.subCategory] : []),
    ...(asset.composition ?? []).flatMap((leg) => (leg.assetClass === 'commodity' && leg.subCategory ? [leg.subCategory] : [])),
  ]);
  return findDefaultGoldSubCategory(names) ?? GOLD;
}

/** The template's lines, with gold under the name the account already uses. */
export function resolveModelLines(model: PortfolioModel, goldName: string = GOLD): PortfolioTargetLine[] {
  return model.lines.map((line) => (line.subCategory === GOLD ? { ...line, subCategory: goldName } : { ...line }));
}

export function sumLines(lines: readonly PortfolioTargetLine[]): number {
  return round2(lines.reduce((sum, line) => sum + (Number.isFinite(line.percent) ? line.percent : 0), 0));
}

/** Why a target cannot be saved, in the reader's words; null when it can. */
export function findLinesProblem(lines: readonly PortfolioTargetLine[]): string | null {
  if (lines.length === 0) return 'Serve almeno una voce nel target.';
  if (lines.length > MAX_PORTFOLIO_LINES) return `Il target può avere al massimo ${MAX_PORTFOLIO_LINES} voci.`;
  if (lines.some((line) => !Number.isFinite(line.percent) || line.percent < 0 || line.percent > 100)) {
    return 'Ogni percentuale deve stare tra 0 e 100.';
  }
  if (lines.some((line) => line.assetClass === 'cash')) return 'La liquidità ha un target a parte: non è una voce del target.';
  const keys = lines.map(lineKey);
  if (new Set(keys).size !== keys.length) return 'La stessa voce compare due volte.';
  for (const assetClass of new Set(lines.map((line) => line.assetClass))) {
    const ofClass = lines.filter((line) => line.assetClass === assetClass);
    if (ofClass.length > 1 && ofClass.some((line) => !line.subCategory)) {
      return `${ASSET_CLASS_LABELS[assetClass] ?? assetClass} compare sia intera sia divisa: scegli una delle due.`;
    }
  }
  const sum = sumLines(lines);
  if (Math.abs(sum - 100) > LINES_SUM_TOLERANCE) {
    const gap = round2(Math.abs(100 - sum)).toLocaleString('it-IT', { useGrouping: 'always', maximumFractionDigits: 2 });
    return sum < 100 ? `Manca il ${gap}% per arrivare a 100%.` : `C’è il ${gap}% di troppo: il totale deve fare 100%.`;
  }
  return null;
}

/** How far each line is from its template, in points; lines the template does not have count from zero. */
export function modelDrift(line: PortfolioTargetLine, modelLines: readonly PortfolioTargetLine[]): number {
  const base = modelLines.find((candidate) => lineKey(candidate) === lineKey(line));
  return round2(line.percent - (base?.percent ?? 0));
}

/** Scale a set of weights to 100 on two decimals, the crumb on the largest. */
export function scaleTo100(lines: readonly PortfolioTargetLine[]): PortfolioTargetLine[] {
  const total = lines.reduce((sum, line) => sum + line.percent, 0);
  if (total <= 0) return [];
  const scaled = lines.map((line) => ({ ...line, percent: round2((line.percent / total) * 100) }));
  const largest = scaled.reduce((best, line, index) => (line.percent > scaled[best].percent ? index : best), 0);
  scaled[largest].percent = round2(scaled[largest].percent + 100 - sumLines(scaled));
  return scaled;
}

/**
 * «Copia il target di oggi»: the account's one target as lines. The liquidity becomes the
 * portfolio's own liquidity target; a fixed euro amount has no percentage and is left out. A
 * leveraged target (above 100) is scaled back to 100.
 */
export function linesFromTargets(targets: AssetAllocationTarget): { lines: PortfolioTargetLine[]; cashTargetPct?: number } {
  const raw: PortfolioTargetLine[] = [];
  for (const assetClass of ASSET_CLASS_SEQUENCE) {
    const target = targets[assetClass];
    if (!target || assetClass === 'cash' || !(target.targetPercentage > 0)) continue;
    const subs = target.subCategoryConfig?.enabled
      ? Object.entries(target.subTargets ?? {})
          .map(([name, value]) => ({ name, percent: typeof value === 'number' ? value : value.targetPercentage }))
          .filter((sub) => sub.percent > 0)
      : [];
    const subTotal = subs.reduce((sum, sub) => sum + sub.percent, 0);
    if (subs.length === 0 || Math.abs(subTotal - 100) > LINES_SUM_TOLERANCE) {
      raw.push({ assetClass, percent: target.targetPercentage });
    } else {
      for (const sub of subs) raw.push({ assetClass, subCategory: sub.name, percent: (target.targetPercentage * sub.percent) / 100 });
    }
  }
  const cash = targets.cash;
  const cashPct = cash && !cash.useFixedAmount && cash.targetPercentage > 0 && cash.targetPercentage < 100 ? round2(cash.targetPercentage) : undefined;
  return { lines: scaleTo100(raw), ...(cashPct !== undefined ? { cashTargetPct: cashPct } : {}) };
}

/** The sub-categories a class can pick in a line or on an instrument: the fixed ones, the portfolios', then `extra`. */
export function subCategoryOptions(
  assetClass: AssetClass,
  portfolios: readonly Pick<Portfolio, 'lines'>[],
  extra: readonly string[] = []
): string[] {
  const options: string[] = [];
  const push = (name: string | undefined) => {
    if (name && !options.some((option) => sameSubCategory(option, name))) options.push(name);
  };
  for (const portfolio of portfolios) {
    for (const line of portfolio.lines) if (line.assetClass === assetClass) push(line.subCategory);
  }
  extra.forEach(push);
  for (const name of PORTFOLIO_SUB_CATEGORIES[assetClass] ?? []) {
    // One gold only: «Oro» in the account and «Gold» in the constant are the same thing.
    if (assetClass === 'commodity' && findDefaultGoldSubCategory(options) && findDefaultGoldSubCategory([name])) continue;
    push(name);
  }
  return options;
}

/**
 * A sub-category an instrument's own name suggests, among the ones on offer. Shown, never saved by
 * itself: a name is a hint, and «Bond» says nothing about how long it lasts.
 */
export function suggestSubCategory(assetClass: AssetClass, name: string, options: readonly string[]): string | null {
  const text = name.toLowerCase();
  const pick = (test: RegExp): string | null => options.find((option) => test.test(option.toLowerCase())) ?? null;
  if (assetClass === 'commodity' && /\b(gold|oro)\b/.test(text)) return pick(/^(gold|oro)$/);
  if (assetClass === 'equity') {
    if (/small.*value|value.*small/.test(text)) return pick(/small.*value/);
    if (/large.?cap|s&p ?500|msci (usa|world)\b(?!.*small)/.test(text)) return pick(/large/);
  }
  if (assetClass === 'bonds') {
    if (/\b(15|20|25)\+|\b(15|20|25)-30|long.?(term|dated)/.test(text)) return pick(/lungh/);
    if (/\b0-[13]\b|\b1-3\b|short.?term|ultra.?short/.test(text)) return pick(/brev/);
  }
  return null;
}

/** One piece to classify: the asset, or one leg of a composite one. */
export interface ClassifiablePiece {
  asset: Asset;
  legIndex: number | null;
  assetClass: AssetClass;
  subCategory: string | undefined;
}

/** The pieces a target needs a sub-category for: the classes it splits, never the ones it takes whole. */
export function piecesToClassify(assets: readonly Asset[], portfolios: readonly Pick<Portfolio, 'lines'>[]): ClassifiablePiece[] {
  const split = new Set(portfolios.flatMap((portfolio) => portfolio.lines.filter((line) => line.subCategory).map((line) => line.assetClass)));
  return assets.flatMap((asset): ClassifiablePiece[] =>
    asset.composition && asset.composition.length > 0
      ? asset.composition.map((leg, legIndex) => ({ asset, legIndex, assetClass: leg.assetClass, subCategory: leg.subCategory }))
      : [{ asset, legIndex: null, assetClass: asset.assetClass, subCategory: asset.subCategory }]
  ).filter((piece) => split.has(piece.assetClass));
}

/**
 * The settings' targets as the asset form reads them, with the sub-categories the portfolios use
 * switched on: that is how «Large cap» appears on an ETF without touching the saved settings.
 * Only the form reads this; no comparison ever does.
 */
export function withPortfolioSubCategories(
  targets: AssetAllocationTarget | null,
  portfolios: readonly Pick<Portfolio, 'lines'>[]
): AssetAllocationTarget | null {
  const classes = new Set(portfolios.flatMap((portfolio) => portfolio.lines.filter((line) => line.subCategory).map((line) => line.assetClass)));
  if (classes.size === 0) return targets;
  const merged: AssetAllocationTarget = { ...(targets ?? {}) };
  for (const assetClass of classes) {
    const current = merged[assetClass];
    merged[assetClass] = {
      ...current,
      targetPercentage: current?.targetPercentage ?? 0,
      subCategoryConfig: {
        enabled: true,
        categories: subCategoryOptions(assetClass, portfolios, current?.subCategoryConfig?.categories ?? []),
      },
    };
  }
  return merged;
}
