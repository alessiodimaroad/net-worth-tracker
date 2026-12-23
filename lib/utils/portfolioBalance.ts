/**
 * One portfolio against its own target (doc/portafogli/README.md § Bilanciamento).
 *
 * Why not `compareAllocations`: there the sub-categories compensate INSIDE their class, so long bonds
 * at 14% and short ones at 26% read «obbligazioni in linea». In a Golden Butterfly each of the five
 * lines is a target of its own, so here every line is measured on the whole portfolio. The band, the
 * splits and the tax estimate are the app's own functions.
 *
 * LIQUIDITY. The switch only changes what the percentages are measured on. Orders come from ONE
 * canonical measure: without a liquidity target, the instruments alone; with one, instruments plus
 * liquidity. So flipping the switch never creates or removes an order.
 */

import type { Asset } from '@/types/assets';
import type { CashView, Portfolio, PortfolioTargetLine } from '@/types/portfolios';
import {
  ASSET_CLASS_LABELS,
  assetClassSequenceIndex,
  bandForTarget,
  buildHoldings,
  deriveAction,
  holdingLabel,
  partitionByAllocationRole,
  resolveRebalanceRule,
  splitFromSurplus,
  splitTowardTarget,
  type AllocatableHolding,
  type AllocationAction,
  type PlanNode,
} from '@/lib/utils/allocationUtils';
import { estimatePlanSaleTax, MIN_VISIBLE_AMOUNT, type SaleTaxEstimate } from '@/lib/utils/allocazioneSummary';
import { assetsForPortfolio, OUTSIDE, type PortfolioSplit } from '@/lib/utils/portfolioSlices';
import { lineKey, lineLabel, sameSubCategory } from '@/lib/utils/portfolioTargets';

const CASH_KEY = 'cash';

export interface BalanceLine {
  key: string;
  label: string;
  assetClass: string;
  /** A target line, wealth in a class the target does not name, or the liquidity with a target. */
  kind: 'target' | 'untargeted' | 'cash';
  value: number;
  /** Euro the target asks for, on the canonical measure. */
  targetValue: number;
  /** `value − targetValue`: positive = too much. */
  differenceValue: number;
  /** On the base the reader chose. */
  currentPct: number;
  targetPct: number;
  differencePp: number;
  /** From the canonical measure and the portfolio's band; `OK` while the orders are suspended. */
  action: AllocationAction;
  holdings: AllocatableHolding[];
}

export interface PortfolioBalance {
  instrumentsValue: number;
  cashValue: number;
  cashView: CashView;
  /** What the percentages are measured on. */
  baseValue: number;
  lines: BalanceLine[];
  /** Instruments whose sub-category is not a line of a class the target splits. Shown apart, never guessed. */
  unclassified: { value: number; holdings: AllocatableHolding[] };
  /** False while something is unclassified: an order computed without it would be wrong. */
  canOrder: boolean;
  offTarget: BalanceLine[];
  /** Whether an instrument carries leverage: the percentages here are on its value, not its exposure. */
  hasLeverage: boolean;
}

function findLine(holding: AllocatableHolding, lines: readonly PortfolioTargetLine[]): PortfolioTargetLine | 'untargeted' | 'unclassified' {
  const ofClass = lines.filter((line) => line.assetClass === holding.assetClass);
  if (ofClass.length === 0) return 'untargeted';
  return (
    ofClass.find((line) => !line.subCategory) ??
    ofClass.find((line) => sameSubCategory(line.subCategory, holding.subCategory)) ??
    'unclassified'
  );
}

const sumValue = (holdings: readonly AllocatableHolding[]): number => holdings.reduce((sum, holding) => sum + holding.value, 0);
const share = (value: number, base: number): number => (base > 0 ? (value / base) * 100 : 0);

/** @param assets the portfolio's own assets (`assetsForPortfolio`), already cut to its fraction */
export function buildPortfolioBalance(input: {
  assets: Asset[];
  portfolio: Pick<Portfolio, 'lines' | 'rebalanceRule' | 'cashTargetPct'>;
  cashView: CashView;
  valueOf: (asset: Asset) => number;
}): PortfolioBalance {
  const { portfolio, cashView } = input;
  const { tradable, frozen } = partitionByAllocationRole(input.assets);
  const allocated = [...tradable, ...frozen];
  const holdings = buildHoldings(allocated, input.valueOf, { includeDebts: true });
  const cash = holdings.filter((holding) => holding.assetClass === CASH_KEY);
  const instruments = holdings.filter((holding) => holding.assetClass !== CASH_KEY);
  const instrumentsValue = sumValue(instruments);
  const cashValue = sumValue(cash);

  const cashTarget = portfolio.cashTargetPct;
  const hasCashTarget = cashTarget !== undefined;
  const canonicalBase = hasCashTarget ? instrumentsValue + cashValue : instrumentsValue;
  const canonicalScale = hasCashTarget ? 1 - cashTarget / 100 : 1;
  const baseValue = cashView === 'included' ? instrumentsValue + cashValue : instrumentsValue;
  const { band } = resolveRebalanceRule(portfolio);

  const byLine = new Map<string, AllocatableHolding[]>(portfolio.lines.map((line) => [lineKey(line), []]));
  const untargeted = new Map<string, AllocatableHolding[]>();
  const unclassified: AllocatableHolding[] = [];
  for (const holding of instruments) {
    const line = findLine(holding, portfolio.lines);
    if (line === 'unclassified') unclassified.push(holding);
    else if (line === 'untargeted') untargeted.set(holding.assetClass, [...(untargeted.get(holding.assetClass) ?? []), holding]);
    else byLine.get(lineKey(line))!.push(holding);
  }
  const canOrder = Math.abs(sumValue(unclassified)) < MIN_VISIBLE_AMOUNT;

  // The target as printed on the chosen base: the typed percent when the base is the one it was
  // typed on, else the same euro said as a share of the other base.
  const printedTarget = (percent: number): number => {
    if (cashView === 'separate') return percent;
    return hasCashTarget ? percent * canonicalScale : (percent * share(instrumentsValue, baseValue)) / 100;
  };

  const measure = (line: Pick<BalanceLine, 'key' | 'label' | 'assetClass' | 'kind' | 'holdings'>, canonicalPct: number, targetPct: number): BalanceLine => {
    const value = sumValue(line.holdings);
    const targetValue = (canonicalPct / 100) * canonicalBase;
    // The liquidity's own share is always of instruments plus liquidity, whatever the view.
    const currentPct = share(value, line.kind === 'cash' ? canonicalBase : baseValue);
    // A line exactly on the band's edge is inside it: the float crumb must not push it out.
    const drift = Math.round((share(value, canonicalBase) - canonicalPct) * 1e6) / 1e6;
    return {
      ...line,
      value,
      targetValue,
      differenceValue: value - targetValue,
      currentPct,
      targetPct,
      differencePp: currentPct - targetPct,
      action: canOrder && canonicalBase > 0 ? deriveAction(drift, bandForTarget(band, canonicalPct)) : 'OK',
    };
  };

  const lines = portfolio.lines.map((line) =>
    measure(
      { key: lineKey(line), label: lineLabel(line), assetClass: line.assetClass, kind: 'target', holdings: byLine.get(lineKey(line))! },
      line.percent * canonicalScale,
      printedTarget(line.percent)
    )
  );
  const extra = [...untargeted.entries()]
    .sort(([a], [b]) => assetClassSequenceIndex(a) - assetClassSequenceIndex(b))
    .map(([assetClass, list]) =>
      measure({ key: `untargeted:${assetClass}`, label: ASSET_CLASS_LABELS[assetClass] ?? assetClass, assetClass, kind: 'untargeted', holdings: list }, 0, 0)
    );
  const cashLine = hasCashTarget
    ? [measure({ key: CASH_KEY, label: ASSET_CLASS_LABELS.cash, assetClass: CASH_KEY, kind: 'cash', holdings: cash }, cashTarget, cashTarget)]
    : [];

  const all = [...lines, ...extra, ...cashLine];
  return {
    instrumentsValue,
    cashValue,
    cashView,
    baseValue,
    lines: all,
    unclassified: { value: sumValue(unclassified), holdings: unclassified },
    canOrder,
    offTarget: all.filter((line) => line.action !== 'OK').sort((a, b) => Math.abs(b.differenceValue) - Math.abs(a.differenceValue)),
    hasLeverage: allocated.some((asset) => (asset.leverageRatio ?? 1) > 1),
  };
}

// ─── Orders ───────────────────────────────────────────────────────────────────

export type PortfolioOrderMode = 'rebalance' | 'contribute' | 'withdraw';

export interface PortfolioOrder {
  key: string;
  label: string;
  action: 'COMPRA' | 'VENDI';
  amount: number;
  /** The instruments to trade; empty on a purchase in a line that holds nothing yet. */
  legs: Array<{ key: string; label: string; amount: number }>;
  /** Part of the sale sits in instruments that cannot be sold. */
  limited: boolean;
}

export interface PortfolioOrders {
  orders: PortfolioOrder[];
  /** What the sales pay in tax; null when nothing is sold. */
  saleTax: SaleTaxEstimate | null;
}

const movable = (line: BalanceLine): AllocatableHolding[] => line.holdings.filter((holding) => holding.tradable && holding.value > 0);

function buyOrder(line: BalanceLine, amount: number): PortfolioOrder {
  // One purchase, not one per instrument: the reader's largest one in that line.
  const target = [...movable(line)].sort((a, b) => b.value - a.value)[0];
  return {
    key: line.key,
    label: line.label,
    action: 'COMPRA',
    amount,
    legs: target ? [{ key: target.id, label: holdingLabel(target), amount }] : [],
    limited: false,
  };
}

function sellOrder(line: BalanceLine, wanted: number): PortfolioOrder {
  const holdings = movable(line);
  const capacity = sumValue(holdings);
  const amount = Math.min(wanted, capacity);
  return {
    key: line.key,
    label: line.label,
    action: 'VENDI',
    amount,
    legs: holdings.map((holding) => ({ key: holding.id, label: holdingLabel(holding), amount: capacity > 0 ? (amount * holding.value) / capacity : 0 })),
    limited: amount < wanted - MIN_VISIBLE_AMOUNT,
  };
}

/**
 * What to trade. `rebalance` moves every line outside the band to its target; `contribute` and
 * `withdraw` split a sum with the app's own splits, toward the target. The liquidity is never an
 * order: with a target, it is simply part of where the money goes.
 */
export function buildPortfolioOrders(balance: PortfolioBalance, mode: PortfolioOrderMode, amount = 0): PortfolioOrders {
  if (!balance.canOrder) return { orders: [], saleTax: null };
  let orders: PortfolioOrder[];
  const byKey = new Map(balance.lines.map((line) => [line.key, line]));

  if (mode === 'rebalance') {
    orders = balance.offTarget
      .filter((line) => line.kind !== 'cash')
      .map((line) => (line.action === 'COMPRA' ? buyOrder(line, -line.differenceValue) : sellOrder(line, line.differenceValue)));
  } else {
    const hasCashTarget = balance.lines.some((line) => line.kind === 'cash');
    const base = balance.instrumentsValue + (hasCashTarget ? balance.cashValue : 0);
    const percentOf = (line: BalanceLine): number => share(line.targetValue, base);
    // A portfolio still empty has no euro to read the weights from: the printed ones are the typed ones.
    const items = balance.lines.map((line) => ({
      key: line.key,
      currentValue: line.value,
      targetPercentage: base > 0 ? percentOf(line) : line.targetPct,
      capacity: line.kind === 'cash' ? Math.max(0, line.value) : sumValue(movable(line)),
    }));
    const split = mode === 'contribute' ? splitTowardTarget(items, amount, base + amount) : splitFromSurplus(items, amount, Math.max(0, base - amount));
    orders = Object.entries(split)
      .map(([key, value]) => ({ line: byKey.get(key)!, value }))
      .filter(({ line }) => line.kind !== 'cash')
      .map(({ line, value }) => (mode === 'contribute' ? buyOrder(line, value) : sellOrder(line, value)));
  }

  orders = orders.filter((order) => order.amount >= MIN_VISIBLE_AMOUNT || order.limited).sort((a, b) => b.amount - a.amount);
  const sales = orders.filter((order) => order.action === 'VENDI');
  const holdings = balance.lines.flatMap((line) => line.holdings);
  return { orders, saleTax: estimatePlanSaleTax(sales.flatMap((order) => order.legs.map(toPlanLeaf)), holdings) };
}

function toPlanLeaf(leg: { key: string; label: string; amount: number }): PlanNode {
  return { ...leg, currentValue: 0, newValue: 0, newPercentage: 0, targetPercentage: 0, children: [], isInstrument: true };
}

// ─── All the portfolios at once ───────────────────────────────────────────────

export interface PortfolioRow {
  portfolio: Portfolio;
  assets: Asset[];
  value: number;
  balance: PortfolioBalance;
}

export interface PortfoliosSummary {
  rows: PortfolioRow[];
  outside: { assets: Asset[]; value: number };
}

/** Every portfolio measured on its own part, and what nobody claims. The page, the emails, the PDF and the assistant read this one. */
export function summarizePortfolios(portfolios: readonly Portfolio[], assets: Asset[], split: PortfolioSplit, valueOf: (asset: Asset) => number): PortfoliosSummary {
  const allocatedValue = (own: Asset[]): number => {
    const { instrumentsValue, cashValue } = buildDistribution(own, 'included', valueOf);
    return instrumentsValue + cashValue;
  };
  const outside = assetsForPortfolio(assets, split, OUTSIDE);
  return {
    rows: portfolios.map((portfolio) => {
      const own = assetsForPortfolio(assets, split, portfolio.id);
      const balance = buildPortfolioBalance({ assets: own, portfolio, cashView: portfolio.cashView ?? 'separate', valueOf });
      return { portfolio, assets: own, balance, value: balance.instrumentsValue + balance.cashValue };
    }),
    outside: { assets: outside, value: allocatedValue(outside) },
  };
}

// ─── «Tutto» ──────────────────────────────────────────────────────────────────

export interface WealthDistribution {
  instrumentsValue: number;
  cashValue: number;
  baseValue: number;
  classes: Array<{ assetClass: string; label: string; value: number; pct: number }>;
}

/** How the whole is spread by class. No target, no judgement: with portfolios the total has none. */
export function buildDistribution(assets: Asset[], cashView: CashView, valueOf: (asset: Asset) => number): WealthDistribution {
  const { tradable, frozen } = partitionByAllocationRole(assets);
  const totals = new Map<string, number>();
  for (const holding of buildHoldings([...tradable, ...frozen], valueOf, { includeDebts: true })) {
    totals.set(holding.assetClass, (totals.get(holding.assetClass) ?? 0) + holding.value);
  }
  const cashValue = totals.get(CASH_KEY) ?? 0;
  const instrumentsValue = [...totals.entries()].reduce((sum, [key, value]) => (key === CASH_KEY ? sum : sum + value), 0);
  const baseValue = cashView === 'included' ? instrumentsValue + cashValue : instrumentsValue;
  const classes = [...totals.entries()]
    .filter(([key]) => cashView === 'included' || key !== CASH_KEY)
    .map(([assetClass, value]) => ({ assetClass, label: ASSET_CLASS_LABELS[assetClass] ?? assetClass, value, pct: share(value, baseValue) }))
    .sort((a, b) => b.value - a.value);
  return { instrumentsValue, cashValue, baseValue, classes };
}
