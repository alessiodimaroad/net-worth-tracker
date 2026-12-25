/**
 * The mosaic «Spese e budget per categoria» of Cashflow › Tracciamento (doc/cashflow-revisione/README.md § 5.5,
 * CF6; D-CF9, D-CF10, D-CF14, D-CF18, D-CF19, P5): where the month's money went, and how much can still be
 * spent in the ceiling and in every budget.
 *
 * Every area is in euro. The ceiling is the FRAME and holds everything: a category with a monthly budget is a
 * CONTAINER worth `max(budget, used)` whose empty top is what is left in that budget; a category without one is
 * full, worth what it used; the frame's own empty space is the ceiling not used by anything. The sum of every
 * empty space is R, the «puoi spendere ancora» of the verdict (`trackingBudget.ts`), because both count the
 * same rows: spending (`type` neither income nor transfer, a negative amount) that `countsTowardBudget`, booked
 * and dated ahead. The «Fuori dal budget» rows stay out and are listed under the mosaic.
 *
 * Pure and SDK-free: no DOM, no pixels except the squarified layout (`layoutMosaic`), which works in any unit.
 */

import type { Expense, ExpenseType } from '@/types/expenses';
import type { BudgetItem } from '@/types/budget';
import { countsTowardBudget } from '@/lib/utils/budgetUtils';
import { getItalyDate, getItalyDateIso, toDate } from '@/lib/utils/dateHelpers';

/** A category's spending type. */
type SpendingType = Exclude<ExpenseType, 'income' | 'transfer'>;

/** The id of a sub-category bucket for the rows that carry none. */
export const NO_SUBCATEGORY_ID = '__none__';

// ─── What the period spent, per category ─────────────────────────────────────

export interface MosaicBucket {
  id: string;
  name: string;
  /** Booked up to today. */
  spent: number;
  /** Dated after today. */
  scheduled: number;
  /** The days (of the month) of the rows dated ahead, ascending, unique. */
  scheduledDays: number[];
}

export interface MosaicCategorySpending extends MosaicBucket {
  type: SpendingType;
  /** The category's sub-categories that spent, the rows without one under `NO_SUBCATEGORY_ID`. */
  subs: MosaicBucket[];
}

export interface MosaicExcludedRow {
  /** The row's notes, or its category's name. */
  label: string;
  category: string;
  amount: number;
}

export interface MosaicSpending {
  categories: MosaicCategorySpending[];
  /** «Fuori dal budget» rows, largest first: out of the mosaic, said in a line under it (D-CF10). */
  excluded: MosaicExcludedRow[];
}

function addTo(bucket: MosaicBucket, amount: number, ahead: boolean, day: number) {
  if (ahead) {
    bucket.scheduled += amount;
    if (!bucket.scheduledDays.includes(day)) bucket.scheduledDays.push(day);
  } else bucket.spent += amount;
}

/**
 * The spending of `rows` per category and sub-category, split at today (the Italian day of `now`). The rows are
 * the caller's slice: the month's for the month mosaic, the year's for the year's.
 */
export function collectMosaicSpending(rows: readonly Expense[], now: Date): MosaicSpending {
  const todayIso = getItalyDateIso(now);
  const byCategory = new Map<
    string,
    MosaicCategorySpending & { subMap: Map<string, MosaicBucket> }
  >();
  const excluded: MosaicExcludedRow[] = [];
  for (const row of rows) {
    if (row.type === 'income' || row.type === 'transfer' || row.amount >= 0) continue;
    const amount = Math.abs(row.amount);
    if (!countsTowardBudget(row)) {
      const note = row.notes?.trim();
      excluded.push({ label: note || row.categoryName, category: row.categoryName, amount });
      continue;
    }
    const date = toDate(row.date);
    const ahead = getItalyDateIso(date) > todayIso;
    const day = getItalyDate(date).getDate();
    let category = byCategory.get(row.categoryId);
    if (!category) {
      category = {
        id: row.categoryId,
        name: row.categoryName,
        type: row.type,
        spent: 0,
        scheduled: 0,
        scheduledDays: [],
        subs: [],
        subMap: new Map(),
      };
      byCategory.set(row.categoryId, category);
    }
    addTo(category, amount, ahead, day);
    const subId = row.subCategoryId || NO_SUBCATEGORY_ID;
    let sub = category.subMap.get(subId);
    if (!sub) {
      sub = {
        id: subId,
        name: row.subCategoryId ? row.subCategoryName || 'Senza nome' : 'Senza sottocategoria',
        spent: 0,
        scheduled: 0,
        scheduledDays: [],
      };
      category.subMap.set(subId, sub);
    }
    addTo(sub, amount, ahead, day);
  }
  const categories = Array.from(byCategory.values()).map(({ subMap, ...category }) => ({
    ...category,
    scheduledDays: [...category.scheduledDays].sort((a, b) => a - b),
    subs: Array.from(subMap.values()).map((s) => ({
      ...s,
      scheduledDays: [...s.scheduledDays].sort((a, b) => a - b),
    })),
  }));
  excluded.sort((a, b) => b.amount - a.amount);
  return { categories, excluded };
}

// ─── The mosaic ──────────────────────────────────────────────────────────────

export type MosaicCellKind = 'budget' | 'category';

export interface MosaicCell {
  key: string;
  kind: MosaicCellKind;
  label: string;
  categoryId: string;
  /** The year's mosaic alone: the sub-category an annual budget sits on. */
  subCategoryId?: string;
  spent: number;
  scheduled: number;
  used: number;
  /** The container's budget (the category's, or the sum of its sub-categories'); null for a full cell. */
  budget: number | null;
  /** No monthly budget because the category's is annual: its cell says so instead of «senza budget». */
  annualBudget?: boolean;
  /** What is left in the budget, `max(0, budget − used)`; 0 for a full cell. */
  left: number;
  /** The empty top as DRAWN: `left`, scaled down when the ceiling leaves less (P5), 0 past the frame. */
  drawnLeft: number;
  /** Used past the budget (the red part), 0 otherwise. */
  over: number;
  /** The cell's area in euro: `used + drawnLeft`. */
  size: number;
  scheduledDays: number[];
}

export interface MosaicFrame {
  /** «Tetto». */
  label: string;
  kind: 'ceiling';
  /** The frame's area in euro. */
  amount: number;
}

export interface BudgetMosaic {
  /** Null without a ceiling (only budgets, nothing set, a closed period): the cells stand on their own. */
  frame: MosaicFrame | null;
  cells: MosaicCell[];
  /** Σ used of the cells, the frame's «1.300 di 1.900 €». */
  used: number;
  /** The frame's own empty space (0 without a frame, past the frame, or when P5 squeezes). */
  free: number;
  /** Every empty space: the frame's plus the containers' drawn ones. With a frame it is `frame − used` (≥ 0). */
  remaining: number;
  /** Σ `left` of the containers, before any squeeze. */
  budgetsLeft: number;
  /** P5: the containers' empty tops were scaled down because the ceiling leaves less than they hold. */
  squeezed: boolean;
  /** Used past the frame (the strip outside it); 0 when it holds. */
  overFrame: number;
  /** Past the frame: the budgets that still had room, which the frame no longer leaves (criterion 4). */
  vanished: { label: string; amount: number }[];
  /** True when budgets are read at all (a running or future month); false for a closed period. */
  budgetsOn: boolean;
}

export interface BuildMosaicInput {
  spending: MosaicSpending;
  /** The budget configuration's items (reconciled against the live categories). */
  items: readonly BudgetItem[];
  /** `overallMonthlyAmount`; null or 0 = none. */
  ceiling: number | null | undefined;
  /** A running or a future month: budgets and the ceiling apply. Otherwise only where the money went. */
  budgetsOn: boolean;
}

const isMonthlyExpense = (item: BudgetItem) => item.kind === 'expense' && item.period === 'monthly';

/**
 * The monthly budget of every category: its own, else the sum of its sub-categories' (owner, 2026-12-24, D-CF47:
 * a category with budgets only inside read «300 €» and no budget at all). `subs` keeps each sub-category's.
 */
function monthlyBudgets(items: readonly BudgetItem[]) {
  const byCategory = new Map<string, { name: string; amount: number }>();
  const subs = new Map<string, { categoryId: string; name: string; amount: number }>();
  const sums = new Map<string, { name: string; amount: number }>();
  for (const item of items.filter(isMonthlyExpense)) {
    if (!item.categoryId) continue;
    const name = item.categoryName ?? 'Categoria';
    if (item.scope === 'category') byCategory.set(item.categoryId, { name, amount: item.amount });
    else if (item.scope === 'subcategory' && item.subCategoryId) {
      subs.set(item.subCategoryId, { categoryId: item.categoryId, name: item.subCategoryName ?? 'Sottocategoria', amount: item.amount });
      sums.set(item.categoryId, { name, amount: (sums.get(item.categoryId)?.amount ?? 0) + item.amount });
    }
  }
  for (const [id, sum] of sums) if (!byCategory.has(id)) byCategory.set(id, sum);
  return { byCategory, subs };
}

function bucketCell(
  bucket: MosaicBucket,
  key: string,
  budget: number | null,
  extra: Partial<MosaicCell> & Pick<MosaicCell, 'categoryId'>,
): MosaicCell {
  const used = bucket.spent + bucket.scheduled;
  const left = budget !== null ? Math.max(0, budget - used) : 0;
  return {
    key,
    kind: budget !== null ? 'budget' : 'category',
    label: bucket.name,
    spent: bucket.spent,
    scheduled: bucket.scheduled,
    used,
    budget,
    left,
    drawnLeft: left,
    over: budget !== null ? Math.max(0, used - budget) : 0,
    size: used + left,
    scheduledDays: bucket.scheduledDays,
    ...extra,
  };
}

/**
 * The month's mosaic. The rules of § 5.5, with P5 (D-CF33): when the containers' empty tops hold more
 * than the frame leaves, each is scaled by `(frame − used) ÷ Σ left`, so the frame is worth its amount and
 * every white adds up to what can still be spent.
 */
export function buildBudgetMosaic({
  spending,
  items,
  ceiling,
  budgetsOn,
}: BuildMosaicInput): BudgetMosaic {
  const active = budgetsOn ? items : [];
  const { byCategory } = monthlyBudgets(active);
  const annual = new Set(active.filter((i) => i.kind === 'expense' && i.period === 'annual').map((i) => i.categoryId));
  let cells = spending.categories.map((category) =>
    bucketCell(category, category.id, byCategory.get(category.id)?.amount ?? null, {
      categoryId: category.id,
      annualBudget: annual.has(category.id),
    }),
  );
  // A monthly budget with nothing spent yet: an empty container.
  for (const [categoryId, { name, amount }] of byCategory) {
    if (cells.some((c) => c.categoryId === categoryId)) continue;
    cells.push(bucketCell({ id: categoryId, name, spent: 0, scheduled: 0, scheduledDays: [] }, categoryId, amount, { categoryId }));
  }
  const frame: MosaicFrame | null = budgetsOn && ceiling && ceiling > 0 ? { label: 'Tetto', kind: 'ceiling', amount: ceiling } : null;

  const used = cells.reduce((sum, c) => sum + c.used, 0);
  const budgetsLeft = cells.reduce((sum, c) => sum + c.left, 0);

  let free = 0;
  let overFrame = 0;
  let squeezed = false;
  const vanished: { label: string; amount: number }[] = [];

  if (frame) {
    if (used > frame.amount) {
      // Past the frame (§ 5.5 rule 5): the containers shrink to what they used, the frame stays its amount.
      overFrame = used - frame.amount;
      for (const cell of cells) {
        if (cell.left > 0) vanished.push({ label: cell.label, amount: cell.left });
        cell.drawnLeft = 0;
        cell.size = cell.used;
      }
      vanished.sort((a, b) => b.amount - a.amount);
    } else {
      const room = frame.amount - used;
      if (budgetsLeft > room) {
        // P5: the empty tops hold more than the frame leaves; scaled in proportion, the frame keeps its worth.
        squeezed = true;
        const k = budgetsLeft > 0 ? room / budgetsLeft : 0;
        for (const cell of cells) {
          cell.drawnLeft = cell.left * k;
          cell.size = cell.used + cell.drawnLeft;
        }
      } else free = room - budgetsLeft;
    }
  }

  cells = cells
    .filter((c) => c.size > 0)
    .sort((a, b) => b.size - a.size || a.label.localeCompare(b.label, 'it'));
  const remaining = free + cells.reduce((sum, c) => sum + c.drawnLeft, 0);

  return {
    frame,
    cells,
    used,
    free,
    remaining,
    budgetsLeft,
    squeezed,
    overFrame,
    vanished,
    budgetsOn,
  };
}

/**
 * The year's mosaic (§ 5.5 rule 9): one container per annual expense budget of a category (and of a
 * sub-category whose category has none, the quota's rule § 5.5.1), filled by the whole year — booked and dated
 * ahead to December. No frame, no «Altre N». `spending` is the year's.
 */
export function buildAnnualMosaic(
  spending: MosaicSpending,
  items: readonly BudgetItem[],
): MosaicCell[] {
  const annual = items.filter((i) => i.kind === 'expense' && i.period === 'annual');
  const withCategoryBudget = new Set(
    annual.filter((i) => i.scope === 'category').map((i) => i.categoryId),
  );
  const cells: MosaicCell[] = [];
  for (const item of annual) {
    if (item.scope === 'category' && item.categoryId) {
      const category = spending.categories.find((c) => c.id === item.categoryId);
      const bucket = category ?? {
        id: item.categoryId,
        name: item.categoryName ?? 'Categoria',
        spent: 0,
        scheduled: 0,
        scheduledDays: [],
      };
      cells.push(
        bucketCell(bucket, `y/${item.categoryId}`, item.amount, {
          categoryId: item.categoryId,
          label: category?.name ?? item.categoryName ?? 'Categoria',
        }),
      );
    } else if (
      item.scope === 'subcategory' &&
      item.categoryId &&
      item.subCategoryId &&
      !withCategoryBudget.has(item.categoryId)
    ) {
      const sub = spending.categories
        .find((c) => c.id === item.categoryId)
        ?.subs.find((s) => s.id === item.subCategoryId);
      const bucket = sub ?? {
        id: item.subCategoryId,
        name: item.subCategoryName ?? 'Sottocategoria',
        spent: 0,
        scheduled: 0,
        scheduledDays: [],
      };
      cells.push(
        bucketCell(bucket, `y/${item.categoryId}/${item.subCategoryId}`, item.amount, {
          categoryId: item.categoryId,
          subCategoryId: item.subCategoryId,
          label: sub?.name ?? item.subCategoryName ?? 'Sottocategoria',
        }),
      );
    }
  }
  return cells.filter((c) => c.size > 0).sort((a, b) => b.size - a.size);
}

// ─── The totals (D-CF47) ─────────────────────────────────────────────────────

export interface MosaicTotals {
  spent: number;
  /** Σ of the monthly budgets. */
  budgets: number;
  /** `spent − budgets`: positive = over. */
  difference: number;
  /** The part of `spent` in categories without a monthly budget. */
  unbudgeted: number;
}

/** «Quanto ho speso, quanto avevo messo a budget, di quanto sono oltre?» — null without a monthly budget. */
export function summarizeMosaicTotals(mosaic: BudgetMosaic): MosaicTotals | null {
  const budgets = mosaic.cells.reduce((sum, c) => sum + (c.budget ?? 0), 0);
  if (!mosaic.budgetsOn || budgets <= 0) return null;
  const unbudgeted = mosaic.cells.reduce((sum, c) => sum + (c.budget === null ? c.used : 0), 0);
  return { spent: mosaic.used, budgets, difference: mosaic.used - budgets, unbudgeted };
}

// ─── A category opened: its entries (D-CF47) ─────────────────────────────────

export interface CategoryEntry {
  row: Expense;
  /** A magnitude. */
  amount: number;
  /** Dated after today. */
  ahead: boolean;
  /** «Fuori dal budget»: listed, never in a total. */
  excluded: boolean;
}

export interface CategoryEntryGroup {
  /** The sub-category (`NO_SUBCATEGORY_ID` for the rows without one). */
  id: string;
  name: string;
  used: number;
  budget: number | null;
  /** Newest first. */
  entries: CategoryEntry[];
}

export interface CategoryEntries {
  categoryId: string;
  name: string;
  used: number;
  budget: number | null;
  annualBudget: boolean;
  /** The largest spending first; a sub-category budget with no entry yet comes last. */
  groups: CategoryEntryGroup[];
}

/**
 * Every spending entry of one category, per sub-category: what a click on its cell opens. The totals count the rows
 * of the mosaic (`countsTowardBudget`), so the table adds up to the cell it was opened from. Null when the category
 * has neither an entry nor a budget.
 */
export function buildCategoryEntries(
  rows: readonly Expense[],
  { categoryId, items, budgetsOn, now }: { categoryId: string; items: readonly BudgetItem[]; budgetsOn: boolean; now: Date },
): CategoryEntries | null {
  const todayIso = getItalyDateIso(now);
  const active = budgetsOn ? items : [];
  const { byCategory, subs } = monthlyBudgets(active);
  const groups = new Map<string, CategoryEntryGroup>();
  let name = byCategory.get(categoryId)?.name ?? null;
  for (const row of rows) {
    if (row.categoryId !== categoryId || row.type === 'income' || row.type === 'transfer' || row.amount >= 0) continue;
    name = row.categoryName;
    const id = row.subCategoryId || NO_SUBCATEGORY_ID;
    let group = groups.get(id);
    if (!group) {
      group = {
        id,
        name: row.subCategoryId ? row.subCategoryName || 'Senza nome' : 'Senza sottocategoria',
        used: 0,
        budget: subs.get(id)?.amount ?? null,
        entries: [],
      };
      groups.set(id, group);
    }
    const amount = Math.abs(row.amount);
    const excluded = !countsTowardBudget(row);
    if (!excluded) group.used += amount;
    group.entries.push({ row, amount, excluded, ahead: getItalyDateIso(toDate(row.date)) > todayIso });
  }
  for (const [id, sub] of subs) {
    if (sub.categoryId === categoryId && !groups.has(id)) groups.set(id, { id, name: sub.name, used: 0, budget: sub.amount, entries: [] });
  }
  if (name === null) return null;
  const list = Array.from(groups.values());
  for (const group of list) group.entries.sort((a, b) => toDate(b.row.date).getTime() - toDate(a.row.date).getTime());
  list.sort((a, b) => b.used - a.used || a.name.localeCompare(b.name, 'it'));
  return {
    categoryId,
    name,
    used: list.reduce((sum, g) => sum + g.used, 0),
    budget: byCategory.get(categoryId)?.amount ?? null,
    annualBudget: active.some((i) => i.kind === 'expense' && i.period === 'annual' && i.categoryId === categoryId),
    groups: list,
  };
}

// ─── The squarified layout (Bruls, Huizing, van Wijk 2000) ───────────────────

export interface MosaicRect {
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

function worstRatio(row: number[], side: number): number {
  const sum = row.reduce((a, b) => a + b, 0);
  let worst = 0;
  for (const v of row)
    worst = Math.max(worst, (side * side * v) / (sum * sum), (sum * sum) / (side * side * v));
  return worst;
}

/**
 * Lays `values` (any unit, already sorted largest first) into the `w × h` rectangle, each rectangle's area
 * proportional to its value: rows along the shorter side, grown while the worst aspect ratio improves.
 * Returns one rectangle per positive value, in input order of their index.
 */
export function layoutMosaic(values: readonly number[], w: number, h: number): MosaicRect[] {
  const total = values.reduce((a, b) => a + Math.max(0, b), 0);
  if (total <= 0 || w <= 0 || h <= 0) return [];
  const scale = (w * h) / total;
  const queue = values
    .map((v, index) => ({ index, area: Math.max(0, v) * scale }))
    .filter((e) => e.area > 0);
  const out: MosaicRect[] = [];
  let x = 0;
  let y = 0;
  let width = w;
  let height = h;
  while (queue.length > 0) {
    const side = Math.min(width, height);
    const row = [queue.shift()!];
    while (
      queue.length > 0 &&
      worstRatio(
        [...row, queue[0]].map((e) => e.area),
        side,
      ) <=
        worstRatio(
          row.map((e) => e.area),
          side,
        )
    ) {
      row.push(queue.shift()!);
    }
    const rowArea = row.reduce((sum, e) => sum + e.area, 0);
    const last = queue.length === 0;
    if (width >= height) {
      const rw = last ? width : rowArea / height;
      let yy = y;
      for (const [i, e] of row.entries()) {
        const rh = i === row.length - 1 ? y + height - yy : e.area / rw;
        out.push({ index: e.index, x, y: yy, w: rw, h: rh });
        yy += rh;
      }
      x += rw;
      width -= rw;
    } else {
      const rh = last ? height : rowArea / width;
      let xx = x;
      for (const [i, e] of row.entries()) {
        const rw = i === row.length - 1 ? x + width - xx : e.area / rh;
        out.push({ index: e.index, x: xx, y, w: rw, h: rh });
        xx += rw;
      }
      y += rh;
      height -= rh;
    }
  }
  return out;
}

/** The worst aspect ratio of a layout (`max(w/h, h/w)`), for the property test against a strip. */
export function worstAspect(rects: readonly MosaicRect[]): number {
  return rects.reduce((worst, r) => Math.max(worst, r.w / r.h, r.h / r.w), 1);
}

/**
 * How much of its label a cell of `w × h` px can carry (the sketch's measure): the name and the figure («58 di
 * 150 €») when both fit, the name alone, or nothing — then the cell is listed in the line under the mosaic and named by its tip.
 */
export function fitMosaicLabel(
  name: string,
  w: number,
  h: number,
  figure = '',
): 'full' | 'name' | 'none' {
  // The figure is set in the numeric face, a little wider per character than the name.
  if (w >= Math.max(64, 6.3 * name.length + 16, 6.9 * figure.length + 16) && h >= 40) return 'full';
  if (w >= 5.3 * name.length + 10 && h >= 20) return 'name';
  return 'none';
}

// ─── Every cell readable (D-CF44) ────────────────────────────────────────────

/** Line height of a cell's name and figure, the label's padding (both sides) and the chip with its gap, in px. */
export const MOSAIC_LABEL = { line: 14, pad: 12, chip: 18 } as const;

/** A cell's label as the layout measures it; `chip` is the chip's text, null without one. */
export interface MosaicLabelText {
  name: string;
  figure: string;
  chip: string | null;
}

/** Areas this much truer (share of the mosaic) are worth a taller one. */
const PROPORTION_TOLERANCE = 0.02;

/** The name on as many lines as `w` px need, words whole; null when a word alone is wider than the cell. */
function nameLines(name: string, w: number): number | null {
  const room = Math.floor((w - MOSAIC_LABEL.pad) / 6.7);
  let lines = 1;
  let used = 0;
  for (const word of name.split(/\s+/).filter(Boolean)) {
    if (word.length > room) return null;
    if (used > 0 && used + 1 + word.length > room) {
      lines += 1;
      used = word.length;
    } else used += (used > 0 ? 1 : 0) + word.length;
  }
  return lines;
}

/** The narrowest cell the label fits: its figure, its chip and its longest word, each on one line. */
function labelWidth(label: MosaicLabelText): number {
  const word = Math.max(0, ...label.name.split(/\s+/).map((part) => part.length));
  const chip = label.chip === null ? 0 : 6 * label.chip.length + 12;
  return MOSAIC_LABEL.pad + Math.max(6.9 * label.figure.length, chip, 6.7 * word);
}

/** How tall the label is in a cell `w` px wide; null when it does not fit at any height. */
function labelHeight(label: MosaicLabelText, w: number): number | null {
  if (w < labelWidth(label)) return null;
  const lines = nameLines(label.name, w);
  return lines === null ? null : MOSAIC_LABEL.pad + (lines + 1) * MOSAIC_LABEL.line + (label.chip !== null ? MOSAIC_LABEL.chip : 0);
}

/** Whether a cell of `w × h` px holds its whole label: the name (wrapped), the figure on one line, the chip. */
export function fitsWholeLabel(label: MosaicLabelText, w: number, h: number): boolean {
  const needed = labelHeight(label, w);
  return needed !== null && h >= needed;
}

/** `total` shared in proportion to `values`, none under its floor; null when the floors alone do not fit. */
function shareWithFloors(values: readonly number[], floors: readonly number[], total: number): number[] | null {
  const held = new Set<number>();
  for (;;) {
    const room = total - [...held].reduce((sum, i) => sum + floors[i], 0);
    if (room < -1e-6) return null;
    const loose = values.reduce((sum, v, i) => (held.has(i) ? sum : sum + v), 0);
    const shares = values.map((v, i) => (held.has(i) || loose <= 0 ? floors[i] : (v / loose) * room));
    const short = shares.findIndex((share, i) => !held.has(i) && share < floors[i]);
    if (short < 0) return shares;
    held.add(short);
  }
}

/** Every way to put `count` cells, largest first, in at most `columns` columns of at most `tallest`, none holding fewer than the one before. */
function columnCounts(count: number, columns: number, tallest: number, least = 1): number[][] {
  if (count === 0) return [[]];
  if (count > columns * tallest) return [];
  const out: number[][] = [];
  for (let first = least; first <= Math.min(count, tallest); first += 1) {
    for (const rest of columnCounts(count - first, columns - 1, tallest, first)) out.push([first, ...rest]);
  }
  return out;
}

/** How many ways of making the columns are tried at most: a month of ~20 categories has fewer. */
const MAX_COLUMN_LAYOUTS = 250;
/** What a cell four times longer than it is wide costs, against a share of the mosaic in the wrong cell. */
const SLIVER_COST = 0.03;
/** The ceiling's empty space stays visible, however little is left (the reading calls it «il vuoto dentro il tetto»). */
const FREE_FLOOR = 12;

/**
 * The mosaic in columns, largest category first (D-CF52): each cell takes its share of the euro unless its label asks
 * for more, so in a low mosaic the small categories are held at the size of their words and the large ones keep their
 * order and their proportions. The free space closes the last column, or is one. Null when the labels do not fit.
 */
function layoutColumns(
  cells: readonly { value: number; label: MosaicLabelText }[],
  free: number,
  w: number,
  h: number,
  gap: number,
  costOf: (areas: readonly number[]) => number,
): { rects: MosaicRect[]; cost: number } | null {
  const order = cells.map((_, i) => i).sort((a, b) => cells[b].value - cells[a].value || a - b);
  const least = cells.map((cell) => labelWidth(cell.label));
  const narrowest = Math.min(...least) + gap;
  const tallest = Math.floor(h / (MOSAIC_LABEL.pad + 2 * MOSAIC_LABEL.line + gap));
  const groups = columnCounts(order.length, Math.floor(w / narrowest), tallest).slice(0, MAX_COLUMN_LAYOUTS).map((counts) => {
    let from = 0;
    return counts.map((count) => order.slice(from, (from += count)));
  });
  let best: { rects: MosaicRect[]; cost: number } | null = null;
  for (const freeAlone of free > 0 ? [false, true] : [false]) {
    for (const columns of groups) {
      const values = columns.map((column, c) => column.reduce((sum, i) => sum + cells[i].value, 0) + (!freeAlone && c === columns.length - 1 ? free : 0));
      const floors = columns.map((column) => Math.max(...column.map((i) => least[i])) + gap);
      const widths = shareWithFloors(freeAlone ? [...values, free] : values, freeAlone ? [...floors, FREE_FLOOR] : floors, w);
      if (!widths) continue;
      const rects: MosaicRect[] = [];
      let x = 0;
      const fits = columns.every((column, c) => {
        const closesWithFree = !freeAlone && free > 0 && c === columns.length - 1;
        const needed = column.map((i) => labelHeight(cells[i].label, widths[c] - gap));
        if (needed.some((height) => height === null)) return false;
        const heights = shareWithFloors(
          [...column.map((i) => cells[i].value), ...(closesWithFree ? [free] : [])],
          [...needed.map((height) => height! + gap), ...(closesWithFree ? [FREE_FLOOR] : [])],
          h,
        );
        if (!heights) return false;
        let y = 0;
        column.forEach((index, k) => {
          rects.push({ index, x, y, w: widths[c], h: heights[k] });
          y += heights[k];
        });
        x += widths[c];
        return true;
      });
      if (!fits) continue;
      const areas = cells.map(() => 0);
      for (const rect of rects) areas[rect.index] = rect.w * rect.h;
      const slivers = rects.reduce((sum, rect) => sum + Math.max(0, Math.max(rect.w / rect.h, rect.h / rect.w) - 2.5), 0) / rects.length;
      const cost = costOf(areas) + SLIVER_COST * slivers;
      if (!best || cost < best.cost) best = { rects, cost };
    }
  }
  return best;
}

/**
 * The layout in which every cell shows its whole label, as close to the euro as it can be (D-CF44, D-CF47): a cell
 * too small for its own is enlarged by the least that makes it readable (the fill inside keeps its proportions, the
 * figure is written), on the squarified rectangles or in columns (`layoutColumns`), whichever is truer; and of all the heights the mosaic takes the LOWEST whose areas are within
 * `PROPORTION_TOLERANCE` of the truest ones — it grows before it lets a small category pass for a large one.
 * `whole` is false only when even `height.max` cannot hold the labels: the caller falls back on the line under it.
 * Up to `height.fit` — the height the window still has (D-CF52) — the choice is free; a taller mosaic is taken only
 * when none within it holds every label, and then the lowest.
 * `free` (the frame's own empty space) stays last, as in `layoutMosaic`.
 */
export function layoutReadableMosaic(
  cells: readonly { value: number; label: MosaicLabelText }[],
  free: number,
  w: number,
  height: { min: number; max: number; fit?: number },
  gap: number,
): { rects: MosaicRect[]; height: number; whole: boolean } {
  const at = (values: readonly number[], h: number) => {
    const order = values.map((_, i) => i).sort((a, b) => values[b] - values[a] || a - b);
    return layoutMosaic([...order.map((i) => values[i]), ...(free > 0 ? [free] : [])], w, h)
      .filter((r) => r.index < order.length)
      .map((r) => ({ ...r, index: order[r.index] }));
  };
  const natural = cells.map((c) => c.value);
  const fit = height.fit ?? height.max;
  const STEP = 12;
  const GROWTH = 1.15;
  const TRIES = 30;
  const naturalTotal = natural.reduce((sum, v) => sum + v, 0) + free;
  /** How much of the mosaic sits in the wrong cell: 0 = every area in euro. */
  const shareInWrongCell = (areas: readonly number[], total: number) =>
    areas.reduce((sum, area, i) => sum + Math.max(0, area / total - natural[i] / naturalTotal), 0);
  const distortionOf = (values: readonly number[]) => shareInWrongCell(values, values.reduce((sum, v) => sum + v, 0) + free);
  const readable: { rects: MosaicRect[]; height: number; distortion: number }[] = [];
  for (let h = height.min; h <= height.max && w > 0; h += STEP) {
    const values = [...natural];
    for (let i = 0; i < TRIES; i += 1) {
      const rects = at(values, h);
      const short = rects.filter((r) => !fitsWholeLabel(cells[r.index].label, r.w - gap, r.h - gap));
      if (short.length === 0) {
        readable.push({ rects, height: h, distortion: distortionOf(values) });
        break;
      }
      for (const r of short) values[r.index] *= GROWTH;
    }
    if (readable.at(-1)?.distortion === 0) break;
    const inColumns = layoutColumns(cells, free, w, h, gap, (areas) => shareInWrongCell(areas, w * h));
    if (inColumns) readable.push({ rects: inColumns.rects, height: h, distortion: inColumns.cost });
    if (readable.length > 0 && h + STEP > fit) break;
  }
  const truest = Math.min(...readable.map((r) => r.distortion));
  // The lowest height near enough to the truest, and there the truer of the two drawings.
  const near = readable.filter((r) => r.distortion <= truest + PROPORTION_TOLERANCE);
  const chosen = near.filter((r) => r.height === near[0].height).sort((a, b) => a.distortion - b.distortion)[0];
  if (chosen) return { rects: chosen.rects, height: chosen.height, whole: true };
  return { rects: at(natural, height.min), height: height.min, whole: false };
}

// ─── The rows at 390 (D-CF17) ────────────────────────────────────────────────

export interface BudgetRow {
  key: string;
  label: string;
  categoryId: string;
  used: number;
  scheduled: number;
  budget: number | null;
  annualBudget?: boolean;
  left: number;
  over: number;
}

export interface BudgetRows {
  /** The month's category budgets, fullest first. */
  budgets: BudgetRow[];
  /** The categories without a budget, largest first («Senza budget · N categorie»). */
  unbudgeted: BudgetRow[];
  unbudgetedTotal: number;
}

/**
 * The phone's rows from the same mosaic figures: the month's budgets from the fullest
 * (`used ÷ budget`), then the categories without one (§ 5.5, «A 390»). `mosaic` is the root's.
 */
export function buildBudgetRows(mosaic: BudgetMosaic): BudgetRows {
  const rowOf = (c: MosaicCell): BudgetRow => ({
    key: c.key,
    label: c.label,
    categoryId: c.categoryId,
    used: c.used,
    scheduled: c.scheduled,
    budget: c.budget,
    annualBudget: c.annualBudget,
    left: c.left,
    over: c.over,
  });
  const budgets = mosaic.cells
    .filter((c) => c.kind === 'budget')
    .map(rowOf)
    .sort((a, b) => b.used / (b.budget || 1) - a.used / (a.budget || 1));
  const unbudgeted = mosaic.cells.filter((c) => c.kind === 'category').map(rowOf).sort((a, b) => b.used - a.used);
  return { budgets, unbudgeted, unbudgetedTotal: unbudgeted.reduce((sum, r) => sum + r.used, 0) };
}
