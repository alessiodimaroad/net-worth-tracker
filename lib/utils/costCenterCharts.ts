/**
 * The charts a reader adds to a cost center (owner, 2026-12-24): a list of KINDS saved on the center
 * (`costCenters/{id}.charts`), each a figure this module computes from the center's own rows. Adding a kind here is
 * all a new standard chart needs: its label, its question, and a branch in `components/cashflow/cost-centers/tiles/
 * AnalisiCentroTile.tsx`.
 *
 * The rule of the page holds (costCenterSummary.ts): only what is booked up to today, over the center's whole life.
 */

import type { CostCenterChartKind } from '@/types/costCenters';
import type { Expense } from '@/types/expenses';
import { cachedFormatCurrencyEUR, formatEuroMinus } from '@/lib/utils/formatters';
import type { Narrative } from '@/lib/utils/narrative';
import { isItalyDayAfter, toDate } from '@/lib/utils/dateHelpers';
import { buildCategoryComposition, buildSubCategoryComposition } from '@/lib/utils/costCenterUtils';

export const COST_CENTER_CHARTS: readonly { kind: CostCenterChartKind; label: string; hint: string }[] = [
  { kind: 'income-expenses', label: 'Entrate e uscite', hint: 'quanto è entrato, quanto è uscito, la differenza' },
  { kind: 'expense-categories', label: 'Uscite per categoria', hint: 'una torta, con il totale' },
  { kind: 'expense-subcategories', label: 'Uscite per sottocategoria', hint: 'una torta, con il totale' },
  { kind: 'income-categories', label: 'Entrate per categoria', hint: 'una torta, con il totale' },
];

/** What a center's document says, read back: known kinds only, once each, in the order they were added. */
export function parseCostCenterCharts(raw: unknown): CostCenterChartKind[] {
  if (!Array.isArray(raw)) return [];
  const known = COST_CENTER_CHARTS.map((chart) => chart.kind);
  return [...new Set(raw)].filter((kind): kind is CostCenterChartKind => known.includes(kind as CostCenterChartKind));
}

/** Adds a kind at the end, or takes it out. */
export function toggleCostCenterChart(charts: readonly CostCenterChartKind[], kind: CostCenterChartKind): CostCenterChartKind[] {
  return charts.includes(kind) ? charts.filter((k) => k !== kind) : [...charts, kind];
}

const booked = (rows: readonly Expense[], now: Date) => rows.filter((row) => !isItalyDayAfter(toDate(row.date), now));
const total = (rows: readonly Expense[]) => rows.reduce((sum, row) => sum + Math.abs(row.amount), 0);

export interface IncomeExpensesFigures {
  income: number;
  expenses: number;
  /** income − expenses. */
  difference: number;
  /** Dated after today, in neither figure. */
  scheduled: number;
}

export function buildIncomeExpenses(spending: readonly Expense[], income: readonly Expense[], now: Date): IncomeExpensesFigures {
  const inTotal = total(booked(income, now));
  const outTotal = total(booked(spending, now));
  return { income: inTotal, expenses: outTotal, difference: inTotal - outTotal, scheduled: spending.length + income.length - booked(spending, now).length - booked(income, now).length };
}

export function describeIncomeExpenses({ income, expenses, difference, scheduled }: IncomeExpensesFigures): Narrative {
  const later: Narrative = scheduled > 0 ? [{ text: ` ${scheduled === 1 ? 'Una voce è' : `${scheduled} voci sono`} ancora in calendario.` }] : [];
  if (income <= 0 && expenses <= 0) return [{ text: 'Nessun movimento ancora.' }, ...later];
  if (Math.abs(difference) < 0.5) return [{ text: 'Entrate e uscite si pareggiano.' }, ...later];
  return [
    { text: difference > 0 ? 'È entrato più di quanto è uscito: ' : 'È uscito più di quanto è entrato: ' },
    { text: formatEuroMinus(difference), mono: true, sign: difference > 0 ? 'positive' : 'negative' },
    { text: '.' },
    ...later,
  ];
}

export interface PieSlice {
  key: string;
  label: string;
  value: number;
  /** 0–100. */
  share: number;
  /** The tail merged into one slice: drawn in grey. */
  rest: boolean;
}

export interface PieFigures {
  slices: PieSlice[];
  total: number;
}

/** A pie stays readable up to here; the rest is one slice «Altre N». */
export const PIE_MAX_SLICES = 8;

function toPie(entries: { key: string; label: string; value: number }[]): PieFigures {
  const sum = entries.reduce((acc, entry) => acc + entry.value, 0);
  const share = (value: number) => (sum > 0 ? (value / sum) * 100 : 0);
  const sorted = [...entries].sort((a, b) => b.value - a.value);
  const head = sorted.length > PIE_MAX_SLICES ? sorted.slice(0, PIE_MAX_SLICES - 1) : sorted;
  const tail = sorted.slice(head.length);
  const slices: PieSlice[] = head.map((entry) => ({ ...entry, share: share(entry.value), rest: false }));
  if (tail.length > 0) {
    const value = tail.reduce((acc, entry) => acc + entry.value, 0);
    slices.push({ key: '__rest__', label: `Altre ${tail.length}`, value, share: share(value), rest: true });
  }
  return { slices, total: sum };
}

export function buildCenterPie(kind: Exclude<CostCenterChartKind, 'income-expenses'>, spending: readonly Expense[], income: readonly Expense[], now: Date): PieFigures {
  const rows = booked(kind === 'income-categories' ? income : spending, now);
  if (kind === 'expense-subcategories') {
    return toPie(buildSubCategoryComposition(rows).map((s) => ({ key: s.key, label: s.subCategoryName, value: s.total })));
  }
  return toPie(buildCategoryComposition(rows, Number.POSITIVE_INFINITY).map((s) => ({ key: s.key, label: s.categoryName, value: s.total })));
}

/** «Uscite per categoria: Viaggi 60%, Ristoranti 40%. Totale 300 €» — the pie for a screen reader. */
export function describePieForScreenReader(label: string, pie: PieFigures): string {
  const parts = pie.slices.map((slice) => `${slice.label} ${Math.round(slice.share)}%`).join(', ');
  return `${label}: ${parts}. Totale ${cachedFormatCurrencyEUR(pie.total, true)}`;
}
