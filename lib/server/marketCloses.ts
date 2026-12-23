import 'server-only';
import YahooFinance from 'yahoo-finance2';
import { adminDb } from '@/lib/firebase/admin';
import { daysBetween, type DailyClose } from '@/lib/utils/externalPortfolio';
import { getItalyDateIso } from '@/lib/utils/dateHelpers';

/**
 * Daily closes of an instrument in EURO, each at the exchange rate of its own day: what a payment made
 * on a past day bought at (doc/portafogli/README.md § Fase 2). Cached in `market-closes/{ticker}`, shared
 * by every account; one JSON string, because Firestore would index each of a thousand entries.
 */

export const MARKET_CLOSES_COLLECTION = 'market-closes';
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
/** A few days earlier than asked: the first day of a currency series can be a holiday. */
const MARGIN_DAYS = 10;

const yahooFinance = new YahooFinance();
const shiftDay = (day: string, days: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The euro value of one unit of `currency`, day by day (ECB fixings through Frankfurter). */
async function readRates(currency: string, from: string): Promise<DailyClose[]> {
  const response = await fetch(`https://api.frankfurter.dev/v1/${from}..?base=${encodeURIComponent(currency)}&symbols=EUR`);
  if (!response.ok) throw new Error(`Frankfurter answered ${response.status} for ${currency}`);
  const { rates } = (await response.json()) as { rates?: Record<string, { EUR?: number }> };
  const days = Object.entries(rates ?? {}).flatMap(([day, rate]) => (rate.EUR && rate.EUR > 0 ? [{ day, eur: rate.EUR }] : []));
  if (days.length === 0) throw new Error(`No EUR rate for ${currency}`);
  return days.sort((a, b) => a.day.localeCompare(b.day));
}

/** Prices in the instrument's currency times the last rate known on that day. Before the first rate: left out. */
export function toEuroCloses(prices: ReadonlyArray<{ day: string; price: number }>, rates: readonly DailyClose[] | null, divisor = 1): DailyClose[] {
  let at = -1;
  return prices.flatMap(({ day, price }) => {
    if (!rates) return [{ day, eur: price / divisor }];
    while (at + 1 < rates.length && rates[at + 1].day <= day) at++;
    return at < 0 ? [] : [{ day, eur: (price / divisor) * rates[at].eur }];
  });
}

async function readFromYahoo(ticker: string, from: string): Promise<DailyClose[]> {
  const { quotes, meta } = await yahooFinance.chart(ticker, { period1: from, interval: '1d' });
  // A quote's instant is the opening of its session: the exchange's own offset gives the right day.
  const offset = (meta.gmtoffset ?? 0) * 1000;
  const byDay = new Map<string, number>();
  for (const { date, close } of quotes) if (close && close > 0) byDay.set(new Date(date.getTime() + offset).toISOString().slice(0, 10), close);
  const prices = [...byDay].map(([day, price]) => ({ day, price })).sort((a, b) => a.day.localeCompare(b.day));
  if (prices.length === 0) return [];
  const pence = meta.currency === 'GBp' || meta.currency === 'GBX';
  const currency = pence ? 'GBP' : (meta.currency ?? 'EUR');
  return toEuroCloses(prices, currency === 'EUR' ? null : await readRates(currency, from), pence ? 100 : 1);
}

/**
 * The closes from `from` on; null when the market gives nothing and nothing was saved. `fresh` asks the
 * market again even if the saved ones are recent (the evening run). A failed read never loses what is saved.
 */
export async function getDailyCloses(ticker: string, from: string, options: { fresh?: boolean } = {}): Promise<DailyClose[] | null> {
  const ref = adminDb.collection(MARKET_CLOSES_COLLECTION).doc(encodeURIComponent(ticker));
  const cached = (await ref.get()).data() as { from: string; fetchedAt: string; closes: string } | undefined;
  const saved = cached ? (JSON.parse(cached.closes) as DailyClose[]) : null;
  const reaches = !!cached && daysBetween(cached.from, from) >= 0;
  if (reaches && !options.fresh && Date.now() - Date.parse(cached.fetchedAt) < MAX_AGE_MS) return saved;

  const start = shiftDay(reaches ? cached.from : from, reaches ? 0 : -MARGIN_DAYS);
  const closes = await readFromYahoo(ticker, start).catch((error: unknown) => {
    console.error(`[marketCloses] ${ticker} not read:`, error);
    return null;
  });
  if (!closes || closes.length === 0) return saved;
  await ref.set({ ticker, from: start, fetchedAt: new Date().toISOString(), lastDay: closes.at(-1)!.day, closes: JSON.stringify(closes) });
  return closes;
}

export const todayInItaly = (): string => getItalyDateIso(new Date());
