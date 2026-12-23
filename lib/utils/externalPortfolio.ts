/**
 * The figures of a portfolio outside the wealth (doc/portafogli/README.md § Fase 2). Pure: the server
 * plans with it, the page draws with it.
 *
 * MONEY. What a linked expense paid in is `contributed`; it buys at the price of its day, and what the
 * purchase does not use stays in the portfolio's own liquidity. A purchase typed by hand spends that
 * liquidity first, and only what is missing counts as money added.
 */

import type { Asset } from '@/types/assets';
import type { Expense } from '@/types/expenses';
import type {
  ExternalHistoryPoint,
  ExternalPortfolio,
  ExternalPrice,
  ExternalTrade,
  ExternalTradePending,
} from '@/types/externalPortfolios';
import { buildPortfolioBalance, type PortfolioRow } from '@/lib/utils/portfolioBalance';
import { cashAmountOf } from '@/lib/utils/provisions';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';

const CENT = 0.01;
const UNIT = 1e-6;
/** How long after a payment a first price is still «the first one after»: past it the ticker is new or wrong. */
export const MAX_PRICE_WAIT_DAYS = 10;
const DEFAULT_TAX_RATE = 26;

/** Every figure here is already in euro. */
const valueOf = (asset: Asset): number => asset.quantity * asset.currentPrice;

export const tradeIdOf = (expenseId: string): string => `expense_${expenseId}`;

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

// ─── Prices ───────────────────────────────────────────────────────────────────

/** Closes in euro, oldest first. */
export interface DailyClose {
  day: string;
  eur: number;
}

export type DayPrice = { eur: number; day: string; provisional: boolean } | { pending: ExternalTradePending };

/**
 * The price a payment made on `day` bought at: that day's close, or the first one after it when the
 * exchange was shut. Today's figure is not a close yet, so it is provisional. `closes` null = the
 * market was not read at all.
 */
export function priceForDay(closes: readonly DailyClose[] | null, day: string, today: string): DayPrice {
  if (!closes || closes.length === 0) return { pending: 'missing' };
  const first = closes.find((close) => close.day >= day);
  if (!first) return { pending: daysBetween(day, today) <= MAX_PRICE_WAIT_DAYS ? 'waiting' : 'missing' };
  if (daysBetween(day, first.day) > MAX_PRICE_WAIT_DAYS) return { pending: 'missing' };
  return { eur: first.eur, day: first.day, provisional: first.day >= today };
}

/** Units bought with a sum, to the sixth decimal: 150 € at 125 € are 1,2. */
export function unitsFor(amount: number, priceEur: number): number {
  return Math.round((amount / priceEur) * 1e6) / 1e6;
}

// ─── From expenses to operations ──────────────────────────────────────────────

type LinkedRow = Pick<Expense, 'id' | 'type' | 'amount' | 'cashAmount' | 'provision' | 'date' | 'externalPortfolioId' | 'externalInstrumentId'>;

/** Whether an expense can feed a portfolio: a spending row whose money left, not something only set aside. */
export function canFeedPortfolio(row: Pick<Expense, 'type' | 'amount' | 'cashAmount' | 'provision'>): boolean {
  return row.type === 'variable' && row.provision !== 'accrual' && cashAmountOf(row) < 0;
}

export interface TradeToPrice {
  trade: ExternalTrade;
  /** False when only the amount or the day of a hand-corrected operation moved. */
  reprice: boolean;
}

export interface TradePlan {
  write: TradeToPrice[];
  removeIds: string[];
}

/**
 * What must change for the operations to say what the expenses say today: created, updated and
 * removed. Run twice on the same data the second plan is empty; it does not matter which writer
 * touched the expense, nor when.
 */
export function planTradesFromExpenses(input: {
  portfolios: readonly ExternalPortfolio[];
  expenses: readonly LinkedRow[];
  trades: readonly ExternalTrade[];
  today: string;
  now: string;
}): TradePlan {
  const byId = new Map(input.portfolios.map((portfolio) => [portfolio.id, portfolio]));
  const stored = new Map(input.trades.map((trade) => [trade.id, trade]));
  const kept = new Set<string>();
  const write: TradeToPrice[] = [];

  for (const expense of input.expenses) {
    const portfolio = expense.externalPortfolioId ? byId.get(expense.externalPortfolioId) : undefined;
    const day = getItalyDateIso(expense.date);
    if (!portfolio || day > input.today || !canFeedPortfolio(expense)) continue;
    const id = tradeIdOf(expense.id);
    kept.add(id);
    const instrumentId = portfolio.instruments.some((instrument) => instrument.id === expense.externalInstrumentId) ? expense.externalInstrumentId! : null;
    const contributedEur = Math.round(-cashAmountOf(expense) * 100) / 100;
    const current = stored.get(id);
    const sameTarget = !!current && current.portfolioId === portfolio.id && current.instrumentId === instrumentId;
    const sameFacts = sameTarget && current.day === day && Math.abs((current.contributedEur ?? 0) - contributedEur) < CENT / 2;

    if (current?.manuallyEdited && sameTarget) {
      if (!sameFacts) write.push({ trade: { ...current, day, contributedEur }, reprice: false });
      continue;
    }
    const settled = !current?.pending && !(current?.provisional && (current.priceDay ?? current.day) < input.today);
    if (sameFacts && settled) continue;
    write.push({
      trade: { id, portfolioId: portfolio.id, instrumentId, type: 'buy', day, quantity: 0, priceEur: 0, fees: 0, expenseId: expense.id, contributedEur, createdAt: current?.createdAt ?? input.now },
      reprice: true,
    });
  }

  return { write, removeIds: input.trades.filter((trade) => !byId.has(trade.portfolioId) || (trade.expenseId !== undefined && !kept.has(trade.id))).map((trade) => trade.id) };
}

/** A planned operation with its quantity, or with the reason it has none. */
export function priceTrade(trade: ExternalTrade, closes: readonly DailyClose[] | null, today: string): ExternalTrade {
  if (trade.instrumentId === null) return trade;
  const price = priceForDay(closes, trade.day, today);
  if ('pending' in price) return { ...trade, pending: price.pending };
  return {
    ...trade,
    quantity: unitsFor(trade.contributedEur ?? 0, price.eur),
    priceEur: price.eur,
    ...(price.day !== trade.day ? { priceDay: price.day } : {}),
    ...(price.provisional ? { provisional: true as const } : {}),
  };
}

// ─── What the portfolio holds ─────────────────────────────────────────────────

export interface ExternalHolding {
  units: number;
  /** Paid for the units still held, fees included. */
  costEur: number;
}

export interface ExternalReplay {
  holdings: Record<string, ExternalHolding>;
  cash: number;
  /** All the money put in, with or without an expense behind it. */
  contributed: number;
  /** The part no expense explains: a purchase typed by hand beyond the liquidity. */
  contributedByHand: number;
  /** The first sale of more units than were held; null = none. */
  oversold: { tradeId: string; instrumentId: string; held: number } | null;
}

/** Ledger order: by day, what comes in before what goes out, then as registered. */
export function sortExternalTrades(trades: readonly ExternalTrade[]): ExternalTrade[] {
  const rank = (trade: ExternalTrade): number => (trade.type === 'sell' ? 1 : trade.expenseId ? 0 : 2);
  return [...trades].sort((a, b) => a.day.localeCompare(b.day) || rank(a) - rank(b) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

function emptyReplay(): ExternalReplay {
  return { holdings: {}, cash: 0, contributed: 0, contributedByHand: 0, oversold: null };
}

function applyTrade(state: ExternalReplay, trade: ExternalTrade): void {
  state.contributed += trade.contributedEur ?? 0;
  state.cash += trade.contributedEur ?? 0;
  if (trade.instrumentId !== null && trade.quantity > 0) {
    const holding = (state.holdings[trade.instrumentId] ??= { units: 0, costEur: 0 });
    if (trade.type === 'buy') {
      const cost = trade.quantity * trade.priceEur + trade.fees;
      const short = cost - state.cash;
      if (short >= CENT) {
        state.contributed += short;
        state.contributedByHand += short;
        state.cash += short;
      }
      state.cash -= cost;
      holding.units += trade.quantity;
      holding.costEur += cost;
    } else {
      if (trade.quantity > holding.units + UNIT) state.oversold ??= { tradeId: trade.id, instrumentId: trade.instrumentId, held: holding.units };
      const sold = Math.min(trade.quantity, holding.units);
      holding.costEur -= holding.units > 0 ? (holding.costEur * sold) / holding.units : 0;
      holding.units -= sold;
      if (holding.units < UNIT) Object.assign(holding, { units: 0, costEur: 0 });
      state.cash += sold * trade.priceEur - trade.fees;
    }
  }
  // The sixth decimal of a quantity leaves crumbs of a cent that are not money.
  if (Math.abs(state.cash) < CENT) state.cash = 0;
}

export function replayExternalTrades(trades: readonly ExternalTrade[]): ExternalReplay {
  const state = emptyReplay();
  for (const trade of sortExternalTrades(trades)) applyTrade(state, trade);
  return state;
}

/** Today's price of an instrument: the market's last close, else the one typed, else its last operation. */
export function resolveExternalPrice(instrument: ExternalPortfolio['instruments'][number], closes: readonly DailyClose[] | null, trades: readonly ExternalTrade[]): ExternalPrice | null {
  const last = closes?.at(-1);
  if (last) return { ...last, source: 'market' };
  const traded = sortExternalTrades(trades).findLast((trade) => trade.instrumentId === instrument.id && trade.priceEur > 0);
  const { manualPrice } = instrument;
  if (manualPrice && (!traded || manualPrice.day >= traded.day)) return { ...manualPrice, source: 'manual' };
  return traded ? { eur: traded.priceEur, day: traded.day, source: 'trade' } : null;
}

export interface ExternalSummary extends ExternalReplay {
  portfolio: ExternalPortfolio;
  /** For the target and the orders: the same shape as a portfolio inside the wealth. */
  row: PortfolioRow;
  value: number;
  gain: number;
  /** On what was put in; null when nothing was. */
  gainPct: number | null;
  /** Payments with no quantity yet: their money is in `cash`. */
  pending: ExternalTrade[];
}

/** One portfolio's whole reading. `trades` may hold other portfolios' too. */
export function summarizeExternalPortfolio(portfolio: ExternalPortfolio, trades: readonly ExternalTrade[], prices: Record<string, ExternalPrice>): ExternalSummary {
  const own = trades.filter((trade) => trade.portfolioId === portfolio.id);
  const replay = replayExternalTrades(own);
  const base = { userId: '', currency: 'EUR', createdAt: new Date(0), updatedAt: new Date(0), lastPriceUpdate: new Date(0) };
  const assets: Asset[] = portfolio.instruments.flatMap((instrument): Asset[] => {
    const holding = replay.holdings[instrument.id];
    if (!holding || holding.units <= 0) return [];
    const averageCost = holding.costEur / holding.units;
    return [{
      ...base,
      id: instrument.id,
      name: instrument.name,
      ticker: instrument.ticker ?? '',
      type: 'etf',
      assetClass: instrument.assetClass,
      ...(instrument.subCategory ? { subCategory: instrument.subCategory } : {}),
      quantity: holding.units,
      currentPrice: prices[instrument.id]?.eur ?? averageCost,
      averageCost,
      averageCostEur: averageCost,
      taxRate: DEFAULT_TAX_RATE,
    }];
  });
  if (replay.cash > 0) {
    assets.push({ ...base, id: `${portfolio.id}-cash`, name: 'Liquidità', ticker: '', type: 'cash', assetClass: 'cash', quantity: replay.cash, currentPrice: 1 });
  }
  const balance = buildPortfolioBalance({ assets, portfolio, cashView: portfolio.cashView ?? 'separate', valueOf });
  const value = assets.reduce((sum, asset) => sum + valueOf(asset), 0);
  const gain = value - replay.contributed;
  return {
    ...replay,
    portfolio,
    row: { portfolio, assets, value, balance },
    value,
    gain,
    gainPct: replay.contributed > 0 ? (gain / replay.contributed) * 100 : null,
    pending: own.filter((trade) => trade.pending !== undefined),
  };
}

// ─── Over time ────────────────────────────────────────────────────────────────

const MAX_HISTORY_POINTS = 60;

/** Value and money put in, at evenly spaced days from the first operation to today. */
export function buildExternalHistory(trades: readonly ExternalTrade[], closesOf: (instrumentId: string) => readonly DailyClose[] | null, today: string): ExternalHistoryPoint[] {
  const ordered = sortExternalTrades(trades).filter((trade) => trade.day <= today);
  if (ordered.length === 0) return [];
  const span = daysBetween(ordered[0].day, today);
  if (span < 1) return [];
  const count = Math.min(MAX_HISTORY_POINTS, span + 1);
  const start = Date.parse(`${ordered[0].day}T12:00:00Z`);

  const state = emptyReplay();
  const lastPrice: Record<string, number> = {};
  const cursor: Record<string, number> = {};
  const points: ExternalHistoryPoint[] = [];
  let next = 0;
  for (let index = 0; index < count; index++) {
    const day = new Date(start + Math.round((span * index) / (count - 1)) * 86_400_000).toISOString().slice(0, 10);
    for (; next < ordered.length && ordered[next].day <= day; next++) {
      const trade = ordered[next];
      applyTrade(state, trade);
      if (trade.instrumentId !== null && trade.priceEur > 0) lastPrice[trade.instrumentId] = trade.priceEur;
    }
    let value = state.cash;
    for (const [instrumentId, holding] of Object.entries(state.holdings)) {
      const closes = closesOf(instrumentId) ?? [];
      let at = cursor[instrumentId] ?? -1;
      while (at + 1 < closes.length && closes[at + 1].day <= day) at++;
      cursor[instrumentId] = at;
      value += holding.units * (closes[at]?.eur ?? lastPrice[instrumentId] ?? 0);
    }
    points.push({ day, value: Math.round(value * 100) / 100, contributed: Math.round(state.contributed * 100) / 100 });
  }
  return points;
}

/** Under Allocazione, so the menu keeps it as the open page. */
export const externalPortfolioHref = (portfolioId: string): string => `/dashboard/allocation/external/${encodeURIComponent(portfolioId)}`;
