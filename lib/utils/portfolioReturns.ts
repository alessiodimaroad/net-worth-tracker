/**
 * How each separate portfolio is doing (doc/portafogli/README.md § Fase 5): its return and its gain,
 * rebuilt from the trades and from the month-end prices the snapshots already hold, so the past is
 * measured too.
 *
 * WHAT IS MEASURED: the instruments with trades. A portfolio's units at a date come from the ledger
 * (`portfolioQuantities`), the price from the snapshot (`totalValue / quantity`, euro). An account or
 * a property assigned directly has no history of its share, so it stays out and the page says it.
 *
 * WHAT IS A FLOW: a purchase with its fee and a sale net of its fee. A dividend leaves the
 * instruments and is return, so it counts as money taken out. An opening position with no purchase
 * behind it (the ledger's baseline, a first correction) enters at the closing price: neutral, since
 * nobody knows what it did before. A later correction or a split moves no money.
 *
 * ONE PERIOD between two priced months, a gap included:  r = (V1 − V0 − F) / W, chained.
 *   V0 > 0 → W = V0 + max(0, F) / 2 — money in works half the period, as everywhere in Rendimenti
 *            (`subPeriodReturn`); money out counts at the end, or closing a portfolio would halve
 *            the capital it is measured on and double its return.
 *   V0 = 0 → W = the money that came in: the period opens with it.
 * A month where one held instrument has no price is not measured: it joins the next one that is.
 *
 * Pure and SDK-free: the page and the periodic email read this same function.
 */

import type { MonthlySnapshot } from '@/types/assets';
import type { AssetTransaction } from '@/types/assetTransactions';
import { getItalyDayBoundsUtc, getItalyMonthYear, endOfMonthBound } from '@/lib/utils/dateHelpers';
import type { DividendReceipt } from '@/lib/utils/performanceAttribution';
import { OUTSIDE, portfolioQuantities } from '@/lib/utils/portfolioSlices';
import { snapshotCapturedAt } from '@/lib/utils/snapshotDocument';

const EPSILON = 1e-9;

export interface PortfolioReturnMonth {
  year: number;
  month: number;
}

export interface PortfolioReturn {
  /** A portfolio's id, or `OUTSIDE`. */
  portfolioId: string;
  /** The chained return of the measured months, in percent; null when no month could be measured. */
  returnPct: number | null;
  /** Euro gained over the same months, dividends included. */
  gain: number;
  /** First and last month measured. */
  from: PortfolioReturnMonth;
  to: PortfolioReturnMonth;
  /** The first month measured comes after the one asked: before it a price was missing. */
  startsLate: boolean;
  /** The last month measured comes before the last snapshot: a price is missing there. */
  endsEarly: boolean;
  /** Months without prices, measured together with the next one that has them. */
  joinedMonths: number;
  /** The index, 100 at the start, one point per measured month. */
  series: Array<PortfolioReturnMonth & { index: number }>;
}

export interface PortfolioReturnsInput {
  portfolioIds: readonly string[];
  /** The account's instruments today: a deleted one leaves at its last price. */
  assetIds: ReadonlySet<string>;
  /** The snapshots as saved (never the base projected for Rendimenti: it drops instruments). */
  snapshots: readonly MonthlySnapshot[];
  transactions: readonly AssetTransaction[];
  dividends: readonly DividendReceipt[];
  /** First and last month of the period, both included. */
  from: PortfolioReturnMonth;
  to: PortfolioReturnMonth;
  now?: Date;
}

interface PricedMonth extends PortfolioReturnMonth {
  index: number;
  /** The last instant whose trades count: the month's end, or the capture day in the running month. */
  end: number;
  prices: Map<string, number>;
}

interface Flow {
  at: number;
  /** Euro in (positive) or out. */
  amount: number;
  /** A position that opens with no purchase: `units` of `assetId`, valued at the closing price. */
  opening?: { assetId: string; units: number };
}

interface Holding {
  assetId: string;
  /** Units per portfolio after each trade, in date order. */
  states: Array<{ at: number; units: Record<string, number> }>;
}

const monthIndex = ({ year, month }: PortfolioReturnMonth) => year * 12 + month - 1;
const monthOf = (index: number): PortfolioReturnMonth => ({ year: Math.floor(index / 12), month: (index % 12) + 1 });

function pricedMonths(snapshots: readonly MonthlySnapshot[], last: number, now: Date): PricedMonth[] {
  const running = monthIndex(getItalyMonthYear(now));
  return snapshots
    .filter((snapshot) => !snapshot.isDummy && (snapshot.byAsset?.length ?? 0) > 0 && monthIndex(snapshot) <= last)
    .map((snapshot) => {
      const index = monthIndex(snapshot);
      const end = index === running ? getItalyDayBoundsUtc(snapshotCapturedAt(snapshot) ?? now).end : endOfMonthBound(snapshot.year, snapshot.month);
      return {
        ...monthOf(index),
        index,
        end: end.getTime(),
        prices: new Map(snapshot.byAsset.filter((row) => row.quantity > 0).map((row) => [row.assetId, row.totalValue / row.quantity])),
      };
    })
    .sort((a, b) => a.index - b.index);
}

function unitsAt(holding: Holding, at: number): Record<string, number> | null {
  let found: Record<string, number> | null = null;
  for (const state of holding.states) {
    if (state.at > at) break;
    found = state.units;
  }
  return found;
}

/** Replay the ledger once: who held what after each trade, and the money each trade moved for whom. */
function readLedger(input: PortfolioReturnsInput, months: readonly PricedMonth[]): { holdings: Holding[]; flows: Map<string, Flow[]> } {
  const ids = new Set(input.portfolioIds);
  const flows = new Map<string, Flow[]>([...ids, OUTSIDE].map((id) => [id, []]));
  const byAsset = new Map<string, AssetTransaction[]>();
  for (const trade of input.transactions) {
    const list = byAsset.get(trade.assetId);
    if (list) list.push(trade);
    else byAsset.set(trade.assetId, [trade]);
  }

  const holdings: Holding[] = [];
  for (const [assetId, trades] of byAsset) {
    const holding: Holding = { assetId, states: [] };
    const lastPriced = months.findLast((month) => month.prices.has(assetId));
    const isDeleted = !input.assetIds.has(assetId);
    // Deleted and never photographed: there is no price to measure it with, now or ever.
    if (isDeleted && !lastPriced) continue;

    portfolioQuantities(trades, ids, (trade, before, after) => {
      const at = trade.date.getTime();
      holding.states.push({ at, units: after });
      const wasEmpty = Object.values(before).every((units) => units <= EPSILON);
      const isOpening = trade.isBaseline === true || (trade.type === 'adjustment' && wasEmpty);
      if (trade.type === 'adjustment' && !isOpening) return;
      const feePerUnit = trade.quantity > 0 ? (trade.fees ?? 0) / trade.quantity : 0;
      for (const id of flows.keys()) {
        const units = (after[id] ?? 0) - (before[id] ?? 0);
        if (Math.abs(units) <= EPSILON) continue;
        flows.get(id)!.push(
          isOpening
            ? { at, amount: units * trade.priceEur, opening: { assetId, units } }
            : { at, amount: units * (trade.type === 'sell' ? trade.priceEur - feePerUnit : trade.priceEur + feePerUnit) }
        );
      }
    });

    if (isDeleted && lastPriced) {
      const at = lastPriced.end + 1;
      const left = unitsAt(holding, at) ?? {};
      const price = lastPriced.prices.get(assetId)!;
      for (const [id, units] of Object.entries(left)) if (units > EPSILON) flows.get(id)?.push({ at, amount: -units * price });
      holding.states = [...holding.states.filter((state) => state.at <= at), { at, units: {} }];
    }
    holdings.push(holding);
  }

  const holdingByAsset = new Map(holdings.map((holding) => [holding.assetId, holding]));
  for (const dividend of input.dividends) {
    const holding = holdingByAsset.get(dividend.assetId);
    if (!holding) continue;
    // Who was entitled: whoever held it at the close of the day before the ex-date.
    const entitledAt = dividend.exDate ? getItalyDayBoundsUtc(dividend.exDate).start.getTime() - 1 : dividend.paymentDate.getTime();
    const units = unitsAt(holding, entitledAt) ?? unitsAt(holding, dividend.paymentDate.getTime());
    const total = units ? Object.values(units).reduce((sum, value) => sum + value, 0) : 0;
    if (!units || total <= EPSILON) continue;
    const gross = dividend.grossAmountEur ?? dividend.grossAmount ?? dividend.netAmountEur ?? dividend.netAmount;
    for (const [id, held] of Object.entries(units)) {
      if (held > EPSILON) flows.get(id)?.push({ at: dividend.paymentDate.getTime(), amount: -(gross * held) / total });
    }
  }
  return { holdings, flows };
}

interface MeasuredPoint {
  index: number;
  end: number;
  value: number;
  prices: Map<string, number>;
}

/** The value of one portfolio in each month where every instrument it holds has a price. */
function valuePoints(portfolioId: string, holdings: readonly Holding[], months: readonly PricedMonth[]): MeasuredPoint[] {
  return months.flatMap(({ index, end, prices }) => {
    let value = 0;
    for (const holding of holdings) {
      const units = unitsAt(holding, end)?.[portfolioId] ?? 0;
      if (units <= EPSILON) continue;
      const price = prices.get(holding.assetId);
      if (price === undefined) return [];
      value += units * price;
    }
    return [{ index, end, value, prices }];
  });
}

function measureOne(portfolioId: string, holdings: readonly Holding[], flows: readonly Flow[], months: readonly PricedMonth[], first: number): PortfolioReturn | null {
  const points = valuePoints(portfolioId, holdings, months);
  const { year, month } = monthOf(first);
  const startsAt = new Date(year, month - 1, 1).getTime();
  const heldAtStart = holdings.some((holding) => (unitsAt(holding, startsAt - 1)?.[portfolioId] ?? 0) > EPSILON);

  // The value to start from: the month before, zero when it held nothing yet, else the first month that has every price.
  let base = points.find((point) => point.index === first - 1);
  if (!base && !heldAtStart) base = { index: first - 1, end: startsAt - 1, value: 0, prices: new Map() };
  if (!base) base = points.find((point) => point.index >= first);
  if (!base) return null;

  let previous = base;
  let growth: number | null = 1;
  let gain = 0;
  let joinedMonths = 0;
  let measured = 0;
  let from: number | null = null;
  const series: PortfolioReturn['series'] = [];

  for (const point of points) {
    if (point.index <= base.index) continue;
    const start = previous;
    const moved = flows.filter((flow) => flow.at > start.end && flow.at <= point.end);
    const isIdle = start.value <= EPSILON && point.value <= EPSILON && moved.length === 0;
    previous = point;
    if (isIdle) continue;

    let entered = 0;
    let purchases = 0;
    let net = 0;
    for (const flow of moved) {
      const price = flow.opening && point.prices.get(flow.opening.assetId);
      if (flow.opening) {
        entered += price !== undefined ? flow.opening.units * price : flow.amount;
        continue;
      }
      net += flow.amount;
      if (flow.amount > 0) purchases += flow.amount;
    }
    const earned = point.value - start.value - net - entered;
    const weighted = start.value > EPSILON ? start.value + Math.max(0, net) / 2 : entered + purchases;
    gain += earned;
    const opensAt = start.value > EPSILON ? start.index + 1 : Math.min(point.index, ...moved.map((flow) => monthIndex(getItalyMonthYear(new Date(flow.at)))));
    joinedMonths += point.index - opensAt;
    if (from === null) {
      from = opensAt;
      series.push({ ...monthOf(opensAt - 1), index: 100 });
    }
    if (weighted > EPSILON) {
      const r = earned / weighted;
      growth = growth !== null && 1 + r > 0 ? growth * (1 + r) : null;
      measured += 1;
    }
    if (growth !== null) series.push({ ...monthOf(point.index), index: growth * 100 });
  }

  if (from === null) return null;
  const lastMonth = months[months.length - 1].index;
  return {
    portfolioId,
    returnPct: growth !== null && measured > 0 ? (growth - 1) * 100 : null,
    gain,
    from: monthOf(from),
    to: monthOf(previous.index),
    startsLate: base.index >= first,
    endsEarly: previous.index < lastMonth,
    joinedMonths,
    series,
  };
}

/** One row per portfolio that held an instrument in the period, in the given order, `OUTSIDE` last. */
export function measurePortfolioReturns(input: PortfolioReturnsInput): PortfolioReturn[] {
  const months = pricedMonths(input.snapshots, monthIndex(input.to), input.now ?? new Date());
  if (months.length === 0 || input.transactions.length === 0) return [];
  const { holdings, flows } = readLedger(input, months);
  return [...input.portfolioIds, OUTSIDE].flatMap((id) => measureOne(id, holdings, flows.get(id) ?? [], months, monthIndex(input.from)) ?? []);
}
