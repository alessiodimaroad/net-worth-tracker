'use client';

/**
 * «Spese e budget per categoria» — the mosaic (CF6, doc/cashflow-revisione/README.md § 5.5; D-CF9, D-CF10, D-CF14,
 * D-CF17–D-CF19, D-CF33). From `tablet:` the ceiling is a rounded frame that holds every category (budgets as
 * containers with their empty top, the rest full, the ceiling's own empty space unlabelled), the year's
 * budgets a lower mosaic under it; below `tablet:` the same figures are the budget rows (D-CF17). Every figure
 * is `budgetMosaic.ts`'s, every word `budgetMosaicNarrative.ts`'s; this file only draws.
 *
 * Marks (§ 6.3): blue = spent (`--flow-out`, one tint for every category), hatched = in the calendar inside its
 * category, the card's colour = empty, red = past a budget. Past the ceiling the frame keeps its size and its
 * ground takes Andamento's «oltre il tetto» shade (`--chart-3`, 24% at the bottom fading to 6%, D-CF34) with a
 * «+X €» chip in its head: the cells stay blue, so no category reads as the culprit. HTML positioned on the
 * squarified rectangles (`layoutReadableMosaic`: every cell shows name, figure and chip, D-CF44), no chart library.
 * A click on a category opens its entries in the mosaic's place (`CategoryEntriesTable`, D-CF47).
 */

import { useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { ChevronDown, Pencil, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Expense } from '@/types/expenses';
import { CategoryEntriesTable } from '@/components/cashflow/tiles/CategoryEntriesTable';
import type { Narrative } from '@/lib/utils/narrative';
import { NarrativeText } from '@/components/ui/narrative-text';
import { Tile, TILE_SUB_EYEBROW_CLASS, type TileCollapse } from '@/components/ui/tile';
import { DrillBreadcrumb } from '@/components/ui/drill-breadcrumb';
import { DrillSlide } from '@/components/ui/drill-slide';
import type { AnnualQuota } from '@/lib/utils/annualQuota';
import { QuotaAnnualiPhoneRow, QuotaAnnualiRow } from '@/components/cashflow/tiles/QuotaAnnualiRow';
import { useElementWidth } from '@/lib/hooks/useElementWidth';
import { useRoomBelow } from '@/lib/hooks/useRoomBelow';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import {
  fitMosaicLabel,
  layoutReadableMosaic,
  summarizeMosaicTotals,
  type BudgetMosaic,
  type BudgetRow,
  type BudgetRows,
  type CategoryEntries,
  type MosaicCell,
  type MosaicTotals,
} from '@/lib/utils/budgetMosaic';
import {
  describeCellAria,
  describeCellChip,
  describeCellFigure,
  describeCellShort,
  describeFrameFigure,
  describeNoBudget,
  describeUnbudgetedSpending,
} from '@/lib/utils/budgetMosaicNarrative';

// ─── The marks (the sketch's, § 6.3) ─────────────────────────────────────────

const SPENT = 'color-mix(in oklab, var(--mosaic-ink) 62%, var(--card))';
const HATCH =
  'repeating-linear-gradient(-45deg, color-mix(in oklab, var(--mosaic-ink) 62%, var(--card)) 0 2.5px, color-mix(in oklab, var(--mosaic-ink) 16%, var(--card)) 2.5px 6px)';
const OVER = 'color-mix(in oklab, var(--destructive) 62%, var(--card))';
const EDGE = 'inset 0 0 0 1px color-mix(in oklab, var(--flow-out) 40%, var(--border))';
const INK_SPENT = 'var(--flow-out)';
const INK_CEILING = 'var(--chart-3)';
/** The custom property the fills read; a module constant because the React Compiler skips a computed `as` key. */
const INK_STYLE = { '--mosaic-ink': INK_SPENT } as CSSProperties;
/** A frame past its amount: Andamento's «oltre il tetto» zone (AndamentoChart's gradient, D-CF8, D-CF34). */
const overGround = (ink: string) =>
  `linear-gradient(to top, color-mix(in oklab, ${ink} 24%, var(--card)), color-mix(in oklab, ${ink} 6%, var(--card)))`;
const overEdge = (ink: string) => `inset 0 0 0 1px color-mix(in oklab, ${ink} 70%, var(--card))`;
/** The gap between two cells, the frame's padding and its heading's height (the fourth version's shape). */
const GAP = 4;
const PAD = 4;
const FRAME_HEAD = 24;
/** How tall the mosaic may grow when no lower one holds every label (D-CF44); Andamento's chart stretches with it. */
const MAX_HEIGHT = 640;
/** The tallest it gets of its own choice, in a window with room to spare (D-CF52). */
const COMFORT_HEIGHT = 460;
/** What stands under the month's mosaic inside the tile and must be seen with it: the legend, the padding, the margin. */
const FOOT = 60;

/** How tall the month's mosaic may be for the tile to end inside the window; free of it where it starts below (D-CF52). */
export function fitMosaicHeight(room: number | null): number {
  if (room === null || room <= FOOT) return COMFORT_HEIGHT;
  return Math.min(Math.max(room - FOOT, MONTH_HEIGHT), COMFORT_HEIGHT);
}

const euro = (value: number) => cachedFormatCurrencyEUR(Math.abs(value), true);

function Fill({ cell }: { cell: MosaicCell }) {
  const size = cell.size;
  if (size <= 0) return null;
  const spent = (cell.spent / size) * 100;
  const scheduled = (cell.scheduled / size) * 100;
  return (
    <>
      <div
        className="absolute inset-x-0 bottom-0"
        style={{ height: `${spent}%`, background: SPENT }}
      />
      {scheduled > 0 && (
        <div
          className="absolute inset-x-0"
          style={{ bottom: `${spent}%`, height: `${scheduled}%`, backgroundImage: HATCH }}
        />
      )}
      {cell.budget !== null && cell.over > 0 && (
        <div
          className="absolute inset-x-0"
          style={{
            bottom: `${(cell.budget / size) * 100}%`,
            height: `${(cell.over / size) * 100}%`,
            background: OVER,
          }}
        />
      )}
    </>
  );
}

const CHIP_INK = { over: 'destructive', left: 'positive', none: 'border' } as const;

function CellLabel({ cell, fit, budgetsOn }: { cell: MosaicCell; fit: LabelFit; budgetsOn: boolean }) {
  if (fit === 'name')
    return (
      <div className="relative px-1.5 py-1 text-[11px] leading-tight font-semibold">{cell.label}</div>
    );
  const fig = describeCellFigure(cell);
  const chip = describeCellChip(cell, budgetsOn);
  // Lines of `MOSAIC_LABEL.line` px: `fitsWholeLabel` counts on them.
  return (
    <div className="relative p-1.5">
      <div className="text-[12px] leading-[14px] font-semibold">{cell.label}</div>
      <div className="font-mono text-[11.5px] leading-[14px] font-semibold whitespace-nowrap tabular-nums">
        {fig.used}
        {fig.of && <span className="opacity-75"> {fig.of}</span>}
      </div>
      {chip && (fit === 'whole' || chip.tone === 'over') && (
        <span
          data-cell-chip={chip.tone}
          className={cn(
            'mt-0.5 flex w-fit rounded-full border px-1.5 text-[10px] leading-[14px] whitespace-nowrap tabular-nums',
            chip.tone === 'none' ? 'text-foreground' : 'font-mono font-medium',
            chip.tone === 'over' && 'text-destructive',
            chip.tone === 'left' && 'text-positive',
          )}
          style={{
            borderColor: `color-mix(in oklab, var(--${CHIP_INK[chip.tone]}) 55%, transparent)`,
            background: 'color-mix(in oklab, var(--card) 88%, transparent)',
          }}
        >
          {chip.text}
        </span>
      )}
    </div>
  );
}

interface MosaicCanvasProps {
  mosaic: BudgetMosaic;
  /** The least height; the mosaic grows past it when a label would not fit. */
  height: number;
  /** The height it stays within while the labels allow (`fitMosaicHeight`). */
  fit?: number;
  /** The level's frame is drawn (the month); the year's mosaic has none. */
  framed: boolean;
  selectedKey: string | null;
  onSelect?: (cell: MosaicCell) => void;
  ariaLabel: string;
}

/** `whole` = name, figure and chip (D-CF44); the others only when no height can hold every label. */
type LabelFit = 'whole' | 'full' | 'name' | 'none';

/** Where every cell sits, how much of its label it carries, and how tall the mosaic is (at least `height`). */
function mosaicGeometry(mosaic: BudgetMosaic, width: number, height: number, framed: boolean, fit: number = MAX_HEIGHT) {
  const frame = framed ? mosaic.frame : null;
  const pad = frame ? PAD : 0;
  const head = frame ? FRAME_HEAD : 0;
  const overFrame = !!frame && mosaic.overFrame > 0;
  // Past its amount the frame keeps the whole width and holds every cell (D-CF34): only its ground changes.
  const innerW = Math.max(0, width - 2 * pad);
  const figureOf = (cell: MosaicCell) => {
    const fig = describeCellFigure(cell);
    return `${fig.used} ${fig.of ?? ''}`.trim();
  };
  const layout = layoutReadableMosaic(
    mosaic.cells.map((cell) => ({
      value: cell.size,
      label: { name: cell.label, figure: figureOf(cell), chip: describeCellChip(cell, mosaic.budgetsOn)?.text ?? null },
    })),
    mosaic.free,
    innerW,
    { min: Math.max(0, height - head - pad), max: MAX_HEIGHT - head - pad, fit: fit - head - pad },
    GAP,
  );
  const rects = layout.rects.map((r) => {
    const cell = mosaic.cells[r.index];
    const label: LabelFit = layout.whole ? 'whole' : fitMosaicLabel(cell.label, r.w - GAP, r.h - GAP, figureOf(cell));
    return { ...r, fit: label };
  });
  return { frame, pad, head, rects, overFrame, frameWidth: width, height: layout.height + head + pad };
}

export function MosaicCanvas({
  mosaic,
  height: minHeight,
  fit: fitHeight,
  framed,
  selectedKey,
  onSelect,
  ariaLabel,
}: MosaicCanvasProps) {
  const [ref, width] = useElementWidth();
  const w = width ?? 0;
  const { frame, pad, head, rects, overFrame, frameWidth, height } = mosaicGeometry(
    mosaic,
    w,
    minHeight,
    framed,
    fitHeight,
  );
  const frameFig = describeFrameFigure(mosaic);

  const cells = () =>
    rects.map((r) => {
      const cell = mosaic.cells[r.index];
      const x = pad + r.x + GAP / 2;
      const y = head + r.y + GAP / 2;
      const cw = Math.max(0, r.w - GAP);
      const ch = Math.max(0, r.h - GAP);
      const fit = r.fit;
      const title = describeCellShort(cell);
      const ariaCell = describeCellAria(cell, mosaic.budgetsOn);
      const selectable = onSelect;
      const selected = selectedKey === cell.key;
      const style = {
        left: x,
        top: y,
        width: cw,
        height: ch,
        borderRadius: 10,
        background: 'var(--card)',
        boxShadow: selected
          ? 'inset 0 0 0 2px var(--foreground)'
          : cell.kind === 'budget'
            ? EDGE
            : undefined,
      } as const;
      const inner = (
        <>
          <Fill cell={cell} />
          {fit !== 'none' && <CellLabel cell={cell} fit={fit} budgetsOn={mosaic.budgetsOn} />}
        </>
      );
      if (selectable) {
        return (
          <button
            key={cell.key}
            type="button"
            data-mosaic-cell={cell.key}
            aria-label={ariaCell}
            aria-pressed={selected}
            title={fit === 'none' ? title : undefined}
            onClick={() => onSelect?.(cell)}
            className="text-foreground focus-visible:ring-ring absolute flex flex-col items-stretch justify-start overflow-hidden text-left transition-shadow focus-visible:ring-2 focus-visible:outline-none"
            style={style}
          >
            {inner}
          </button>
        );
      }
      return (
        <div
          key={cell.key}
          data-mosaic-cell={cell.key}
          role="img"
          aria-label={ariaCell}
          title={fit === 'none' ? title : undefined}
          className="text-foreground absolute overflow-hidden"
          style={style}
        >
          {inner}
        </div>
      );
    });

  return (
    <div
      ref={ref}
      className="relative w-full"
      style={{ height, ...INK_STYLE }}
      role="group"
      aria-label={ariaLabel}
    >
      {w > 0 && (
        <>
          {frame && (
            <>
              <div
                className="absolute top-0 left-0"
                style={{
                  width: frameWidth,
                  height,
                  borderRadius: 16,
                  background: overFrame ? overGround(INK_CEILING) : 'var(--card)',
                  boxShadow: overFrame ? overEdge(INK_CEILING) : EDGE,
                }}
                data-mosaic-over={overFrame ? frame.kind : undefined}
              />
              <div
                className="absolute top-0 left-0 flex items-center justify-between px-2.5 text-[11px]"
                style={{ width: frameWidth, height: FRAME_HEAD }}
              >
                <span className="font-medium">{frame.label}</span>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <span>
                    {frameFig.used}
                    {frameFig.of && <span className="text-muted-foreground"> {frameFig.of}</span>}
                  </span>
                  {overFrame && (
                    <span
                      className="rounded-full border px-1.5 text-[10.5px] leading-[16px] font-medium"
                      style={{
                        borderColor: `color-mix(in oklab, ${INK_CEILING} 70%, var(--card))`,
                        color: `color-mix(in oklab, ${INK_CEILING} 70%, var(--foreground))`,
                      }}
                    >
                      +{euro(mosaic.overFrame)}
                    </span>
                  )}
                </span>
              </div>
            </>
          )}
          {cells()}
        </>
      )}
    </div>
  );
}

/** The cells the mosaic could not label: the line under it (§ 5.5 rule 8). */
export function unlabelledLine(
  mosaic: BudgetMosaic,
  width: number | null,
  height: number,
  framed: boolean,
  fit?: number,
): string | null {
  if (!width) return null;
  const { rects } = mosaicGeometry(mosaic, width, height, framed, fit);
  const parts: string[] = [];
  for (const r of [...rects].sort((a, b) => a.index - b.index)) {
    const cell = mosaic.cells[r.index];
    if (r.fit === 'none') parts.push(describeCellShort(cell));
  }
  return parts.length ? parts.join(' · ') : null;
}

/** Which marks the tile draws: the legend names only those (§ 5.5 rule 10b); «speso» always. */
export function mosaicMarks(mosaics: readonly (BudgetMosaic | null)[]): { scheduled: boolean; overBudget: boolean; overCeiling: boolean } {
  const drawn = mosaics.filter((m): m is BudgetMosaic => m !== null);
  return {
    scheduled: drawn.some((m) => m.cells.some((c) => c.scheduled > 0)),
    overBudget: drawn.some(
      (m) => m.cells.some((c) => c.budget !== null && c.over > 0),
    ),
    overCeiling: drawn.some((m) => m.frame?.kind === 'ceiling' && m.overFrame > 0),
  };
}

function Legend({ scheduled, overBudget, overCeiling }: { scheduled: boolean; overBudget: boolean; overCeiling: boolean }) {
  const swatch = (style: React.CSSProperties) => (
    <span className="h-2.5 w-2.5 rounded-[3px]" style={style} />
  );
  return (
    <div
      className="text-muted-foreground mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px]"
      aria-hidden="true"
      style={INK_STYLE}
    >
      <span className="inline-flex items-center gap-1.5">{swatch({ background: SPENT })}speso</span>
      {scheduled && (
        <span className="inline-flex items-center gap-1.5">
          {swatch({ backgroundImage: HATCH })}in calendario
        </span>
      )}
      {overBudget && (
        <span className="inline-flex items-center gap-1.5">
          {swatch({ background: OVER })}oltre il budget
        </span>
      )}
      {overCeiling && (
        <span className="inline-flex items-center gap-1.5">
          {swatch({ background: overGround(INK_CEILING), boxShadow: overEdge(INK_CEILING) })}oltre il
          tetto
        </span>
      )}
    </div>
  );
}

// ─── The rows below `tablet:` (D-CF17) ───────────────────────────────────────

function Bar({
  used,
  budget,
  total,
  ceiling = false,
}: {
  used: number;
  budget: number | null;
  total?: number;
  ceiling?: boolean;
}) {
  const ref = budget ?? total ?? used;
  const max = Math.max(used, ref, 1);
  const blue = (Math.min(used, budget ?? used) / max) * 100;
  const red = budget !== null && used > budget ? ((used - budget) / max) * 100 : 0;
  // Past the ceiling the colour is the ceiling's (`--chart-3`), red is only a budget's (§ 6.3).
  const overColor = ceiling ? 'color-mix(in oklab, var(--chart-3) 62%, var(--card))' : OVER;
  return (
    <div
      className="mt-1.5 flex h-1.5 overflow-hidden rounded-full"
      style={{ background: 'var(--muted)' }}
    >
      <div style={{ width: `${blue}%`, background: SPENT }} />
      {red > 0 && <div style={{ width: `${red}%`, background: overColor }} />}
    </div>
  );
}

function RowButton({
  row,
  selected,
  onSelect,
  total,
  budgetsOn,
  children,
}: {
  row: BudgetRow;
  selected: boolean;
  onSelect?: () => void;
  total?: number;
  budgetsOn: boolean;
  children?: ReactNode;
}) {
  const fig =
    row.budget !== null ? (
      <>
        {euro(row.used).replace(/\s*€$/, '')}
        <span className="text-muted-foreground"> di {euro(row.budget)}</span>
      </>
    ) : (
      euro(row.used)
    );
  return (
    <div className="border-border border-t first:border-t-0">
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className={cn(
          'focus-visible:ring-ring block w-full py-2.5 text-left focus-visible:ring-2 focus-visible:outline-none',
          selected && 'bg-muted/60 rounded-lg px-2',
        )}
      >
        <span className="flex items-baseline justify-between text-[13px] font-semibold">
          <span className="flex items-center gap-1">
            {row.label}
            {selected && <X className="text-muted-foreground h-3 w-3" aria-hidden="true" />}
          </span>
          <span className="font-mono tabular-nums">{fig}</span>
        </span>
        <span className="block" style={INK_STYLE}>
          <Bar used={row.used} budget={row.budget} total={total} />
        </span>
        {row.budget !== null && (
          <span
            className={cn(
              'mt-1 block text-right text-[11px]',
              row.over > 0 ? 'text-destructive' : 'text-muted-foreground',
            )}
          >
            {row.over > 0 ? `oltre di ${euro(row.over)}` : `restano ${euro(row.left)}`}
          </span>
        )}
        {row.budget === null && budgetsOn && (
          <span className="text-muted-foreground mt-1 block text-right text-[11px]">{describeNoBudget(row)}</span>
        )}
      </button>
      {children}
    </div>
  );
}

interface BudgetRowsViewProps {
  mosaic: BudgetMosaic;
  rows: BudgetRows;
  annual: MosaicCell[] | null;
  /** The quota of the annual budgets (CF6b): its row heads «Budget dell'anno». */
  quota?: AnnualQuota | null;
  /** The entries of the open category, under its row. */
  entries: CategoryEntries | null;
  onOpenEntry?: (row: Expense) => void;
  selectedCategoryId: string | null;
  onSelectCategory: (categoryId: string) => void;
}

export function BudgetRowsView({
  mosaic,
  rows,
  annual,
  quota = null,
  entries,
  onOpenEntry,
  selectedCategoryId,
  onSelectCategory,
}: BudgetRowsViewProps) {
  const [openUnbudgeted, setOpenUnbudgeted] = useState(false);
  const frame = mosaic.frame?.kind === 'ceiling' ? mosaic.frame : null;
  const scheduled = mosaic.cells.reduce((sum, c) => sum + c.scheduled, 0);

  const categoryRow = (row: BudgetRow, total?: number) => {
    const selected = row.categoryId === selectedCategoryId;
    return (
      <RowButton
        key={row.key}
        row={row}
        total={total}
        budgetsOn={mosaic.budgetsOn}
        selected={selected}
        onSelect={() => onSelectCategory(row.categoryId)}
      >
        {selected && entries?.categoryId === row.categoryId && (
          <CategoryEntriesTable category={entries} onOpen={onOpenEntry} className="mb-3" />
        )}
      </RowButton>
    );
  };

  const yearSection =
    annual && annual.length > 0 ? (
      <div className="border-border mt-2 border-t pt-3" data-budget-year>
        <p className={TILE_SUB_EYEBROW_CLASS}>Budget dell&apos;anno</p>
        {quota && <QuotaAnnualiPhoneRow quota={quota} />}
        {annual.map((c) =>
          categoryRow({
            key: c.key,
            label: c.label,
            categoryId: c.categoryId,
            used: c.used,
            scheduled: c.scheduled,
            budget: c.budget,
            left: c.left,
            over: c.over,
          }),
        )}
      </div>
    ) : null;

  // A period without the month's budgets: every category a row with its share; the running year's view adds the
  // year's budgets under them (D-CF40).
  if (!mosaic.budgetsOn) {
    const all = [...rows.unbudgeted];
    const total = all.reduce((s, r) => s + r.used, 0);
    return (
      <div className="mt-3">
        {all.map((r) => categoryRow(r, total))}
        {yearSection}
      </div>
    );
  }

  return (
    <div className="mt-3">
      {frame && (
        <div
          className="bg-muted/70 mb-2 rounded-2xl p-3"
          style={INK_STYLE}
        >
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="font-medium">Tetto del mese</span>
            <span className="font-mono tabular-nums">
              {euro(mosaic.used).replace(/\s*€$/, '')}
              <span className="text-muted-foreground"> di {euro(frame.amount)}</span>
            </span>
          </div>
          <Bar used={mosaic.used} budget={frame.amount} ceiling />
          <div className="text-muted-foreground mt-1 flex justify-between text-[11px]">
            <span>{scheduled > 0 ? `di cui ${euro(scheduled)} in calendario` : ''}</span>
            {mosaic.overFrame > 0 ? (
              <span>
                oltre di{' '}
                <span className="text-foreground font-mono tabular-nums">
                  {euro(mosaic.overFrame)}
                </span>
              </span>
            ) : (
              <span>
                restano{' '}
                <span className="text-foreground font-mono tabular-nums">
                  {euro(mosaic.remaining)}
                </span>
              </span>
            )}
          </div>
        </div>
      )}
      {rows.budgets.map((r) => categoryRow(r))}
      {rows.unbudgeted.length > 0 && (
        <div className="border-border border-t">
          <button
            type="button"
            aria-expanded={openUnbudgeted}
            onClick={() => setOpenUnbudgeted((v) => !v)}
            className="focus-visible:ring-ring flex w-full items-center justify-between py-3 text-left text-[13px] focus-visible:ring-2 focus-visible:outline-none"
          >
            <span>
              Senza budget{' '}
              <span className="text-muted-foreground text-[11px]">
                · {rows.unbudgeted.length}{' '}
                {rows.unbudgeted.length === 1 ? 'categoria' : 'categorie'}
              </span>
            </span>
            <span className="flex items-center gap-2 font-mono tabular-nums">
              {euro(rows.unbudgetedTotal)}
              <ChevronDown
                className={cn(
                  'text-muted-foreground h-4 w-4 transition-transform',
                  openUnbudgeted && 'rotate-180',
                )}
                aria-hidden="true"
              />
            </span>
          </button>
          {openUnbudgeted && (
            <div className="pb-2 pl-3">
              {rows.unbudgeted.map((r) => categoryRow(r, rows.unbudgetedTotal))}
            </div>
          )}
        </div>
      )}
      {yearSection}
    </div>
  );
}

// ─── The tile ────────────────────────────────────────────────────────────────

export interface MosaicoTileProps {
  /** The period's mosaic: the head, the rows and the closed answer read it. */
  root: BudgetMosaic;
  reading: Narrative | null;
  aside: string;
  rows: BudgetRows;
  /** The category opened: its entries stand in the mosaic's place (`tablet:` up) or under its row. */
  entries: CategoryEntries | null;
  onOpenEntry?: (row: Expense) => void;
  /** The year's containers; null outside a running or future month. */
  annual: MosaicCell[] | null;
  annualLabel: string;
  /** The twelve monthly quotas of the annual budgets; null when no row applies (§ 5.5.1, D-CF31). */
  quota?: AnnualQuota | null;
  /** The chosen month is the running one. */
  quotaChosenIsToday?: boolean;
  excludedLine: string | null;
  /** What the accantonamenti changed of these budgets, in grey under the mosaic (D-CF43). */
  provisionNotes?: readonly string[];
  /** «Imposta un tetto…»: a running month with nothing set. */
  invite: string | null;
  /** Back from the open category. */
  onCloseEntries: () => void;
  selectedKey: string | null;
  selectedCategoryId: string | null;
  onSelectCell: (cell: MosaicCell) => void;
  onSelectCategory: (categoryId: string) => void;
  onClearFilter: () => void;
  /** The filter the mosaic set, «Alimentari» — said beside the crumb. */
  filterLabel: string | null;
  onEdit: (() => void) | null;
  editRef: RefObject<HTMLButtonElement | null>;
  editDisabledReason: string | null;
  collapse?: TileCollapse;
  asideWhenClosed?: string;
  id?: string;
  className?: string;
}

const MONTH_HEIGHT = 240;
const YEAR_HEIGHT = 96;
/** The side column's heading («Budget dell'anno · 2026, da gennaio») and its gap: the side mosaic is that much lower. */
const SIDE_HEAD = 24;
const SIDE_GAP = 16;
/** The month's mosaic never narrower than this beside the year's budgets: its frame holds every category. */
const MAIN_MIN_WIDTH = 480;

/**
 * Where the year's budgets go (CF11, owner's note of 2026-12-16): under the month's mosaic in a low band of their own,
 * or BESIDE it, as tall as the month, when the band would draw few wide cells. The sweet spot is the cells' shape:
 * stacked, `n` budgets share `width` at `YEAR_HEIGHT` (each about `width / n` wide); past 3:1 they read stretched, so
 * they move beside the month in a column `n × 160` px wide (between 200 px and 40% of the row) — but only while the
 * month's mosaic keeps `MAIN_MIN_WIDTH`. At 1440 that is up to 4 budgets in the year's view (the tile on 12 columns);
 * beside Andamento (6 columns, ~650 px) the month's mosaic would be too narrow and the band stays under it.
 */
export function placeAnnualBudgets(width: number | null, count: number): { placement: 'side'; sideWidth: number } | { placement: 'below' } {
  if (!width || count <= 0) return { placement: 'below' };
  const stretched = width / count > 3 * YEAR_HEIGHT;
  if (!stretched) return { placement: 'below' };
  const sideWidth = Math.round(Math.min(Math.max(count * 160, 200), 0.4 * width));
  return width - sideWidth - SIDE_GAP >= MAIN_MIN_WIDTH ? { placement: 'side', sideWidth } : { placement: 'below' };
}

export function MosaicoTile({
  root,
  reading,
  aside,
  rows,
  entries,
  onOpenEntry,
  annual,
  annualLabel,
  quota = null,
  quotaChosenIsToday = false,
  excludedLine,
  provisionNotes = NO_NOTES,
  invite,
  onCloseEntries,
  selectedKey,
  selectedCategoryId,
  onSelectCell,
  onSelectCategory,
  onClearFilter,
  filterLabel,
  onEdit,
  editRef,
  editDisabledReason,
  collapse,
  asideWhenClosed,
  id,
  className,
}: MosaicoTileProps) {
  const [lineRef, lineWidth] = useElementWidth();
  const [yearRef, yearWidth] = useElementWidth();
  const [rowRef, rowWidth] = useElementWidth();
  const [roomRef, room] = useRoomBelow();
  const monthFit = fitMosaicHeight(room);
  const totals = entries ? null : summarizeMosaicTotals(root);
  const hiddenLine = unlabelledLine(root, lineWidth, MONTH_HEIGHT, true, monthFit);
  const yearMosaic: BudgetMosaic | null =
    annual && annual.length
      ? {
          ...root,
          frame: null,
          cells: annual,
          free: 0,
          overFrame: 0,
          vanished: [],
          squeezed: false,
        }
      : null;
  const place = yearMosaic && !entries ? placeAnnualBudgets(rowWidth, yearMosaic.cells.length) : ({ placement: 'below' } as const);
  const yearBeside = place.placement === 'side';
  const monthHeight = lineWidth ? mosaicGeometry(root, lineWidth, MONTH_HEIGHT, true, monthFit).height : MONTH_HEIGHT;
  const yearHeight = yearBeside ? monthHeight - SIDE_HEAD : YEAR_HEIGHT;
  const yearLine = yearMosaic ? unlabelledLine(yearMosaic, yearWidth, yearHeight, false) : null;
  const marks = mosaicMarks([root, yearMosaic && !entries ? yearMosaic : null]);

  const head = (
    <span className="flex items-center gap-2">
      <span className="font-mono tabular-nums">{aside}</span>
      {onEdit !== null && (
        <button
          ref={editRef}
          type="button"
          onClick={onEdit}
          disabled={editDisabledReason !== null}
          aria-label={editDisabledReason ?? 'Modifica tetto e budget'}
          title={editDisabledReason ?? undefined}
          className="text-muted-foreground hover:bg-accent hover:text-foreground -m-1 rounded p-1 disabled:opacity-50 [@media(pointer:coarse)]:-m-3 [@media(pointer:coarse)]:p-3"
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </span>
  );

  return (
    <Tile
      {...(collapse ? { collapse: collapse } : { id: id })}
      eyebrow="Spese e budget per categoria"
      aside={head}
      asideWhenClosed={asideWhenClosed}
      className={className}
      ariaLabel="Spese e budget per categoria"
    >
      {entries && (
        <div className="tablet:flex mt-3 hidden flex-wrap items-center justify-between gap-2 text-[12px]">
          <DrillBreadcrumb
            ariaLabel="Livello del mosaico"
            steps={[{ label: '‹ Tutte le categorie', onClick: onCloseEntries }, { label: entries.name }]}
          />
          {filterLabel && <FilterChip label={filterLabel} onClear={onClearFilter} />}
        </div>
      )}
      {reading && (
        <NarrativeText
          segments={reading}
          className="text-foreground mt-2 text-[13px] leading-[1.5]"
        />
      )}
      {totals && <Totals totals={totals} />}
      {!entries && filterLabel && (
        <div className="mt-2 flex justify-end">
          <FilterChip label={filterLabel} onClear={onClearFilter} />
        </div>
      )}

      {/* From `tablet:` the mosaic; below it the rows (D-CF17). */}
      <div className="tablet:block hidden">
        <div ref={roomRef} />
        <div ref={rowRef} className="flex items-start" style={{ gap: yearBeside ? SIDE_GAP : 0 }}>
          <div className="min-w-0 flex-1">
            <DrillSlide
              levelKey={entries?.categoryId ?? 'all'}
              depth={entries ? 1 : 0}
            >
              <div ref={lineRef} className="mt-3">
                {entries ? (
                  <div className="overflow-y-auto" style={{ maxHeight: monthFit }}>
                    <CategoryEntriesTable category={entries} onOpen={onOpenEntry} />
                  </div>
                ) : (
                  <MosaicCanvas
                    mosaic={root}
                    height={MONTH_HEIGHT}
                    fit={monthFit}
                    framed
                    selectedKey={selectedKey}
                    onSelect={onSelectCell}
                    ariaLabel={root.frame ? `${root.frame.label}: ${aside}` : 'Spese per categoria'}
                  />
                )}
              </div>
              {hiddenLine && !entries && (
                <p className="text-muted-foreground mt-2 text-[11px] leading-[1.5]">{hiddenLine}</p>
              )}
            </DrillSlide>
          </div>
          {place.placement === 'side' && yearMosaic && (
            <div className="mt-3 shrink-0" style={{ width: place.sideWidth }} data-mosaic-year data-year-placement="side">
              <div
                className="text-muted-foreground flex items-baseline justify-between gap-2 text-[11px] font-medium"
                style={{ height: SIDE_HEAD - 6 }}
              >
                <span>Budget dell&apos;anno</span>
                <span className="truncate">{annualLabel}</span>
              </div>
              <div ref={yearRef} className="mt-1.5">
                <MosaicCanvas
                  mosaic={yearMosaic}
                  height={yearHeight}
                  framed={false}
                  selectedKey={selectedKey}
                  onSelect={onSelectCell}
                  ariaLabel="Budget dell'anno"
                />
              </div>
              {yearLine && (
                <p className="text-muted-foreground mt-2 text-[11px] leading-[1.5]">{yearLine}</p>
              )}
            </div>
          )}
        </div>
        {excludedLine && (
          <p className="text-muted-foreground mt-2 text-[11px] leading-[1.5]">{excludedLine}</p>
        )}
        {provisionNotes.map((note) => (
          <p key={note} data-provision-note="" className="text-muted-foreground mt-2 text-[11px] leading-[1.5]">{note}</p>
        ))}
        {invite && <p className="text-muted-foreground mt-2 text-[11px] leading-[1.5]">{invite}</p>}
        {!entries && <Legend {...marks} />}

        {yearMosaic && !entries && !yearBeside && (
          <div className="border-border mt-5 border-t pt-3" data-mosaic-year data-year-placement="below">
            <div className="text-muted-foreground flex items-baseline justify-between text-[11px] font-medium">
              <span>Budget dell&apos;anno</span>
              <span>{annualLabel}</span>
            </div>
            <div ref={yearRef} className="mt-2">
              <MosaicCanvas
                mosaic={yearMosaic}
                height={YEAR_HEIGHT}
                framed={false}
                selectedKey={selectedKey}
                onSelect={onSelectCell}
                ariaLabel="Budget dell'anno"
              />
            </div>
            {yearLine && (
              <p className="text-muted-foreground mt-2 text-[11px] leading-[1.5]">{yearLine}</p>
            )}
            {quota && <QuotaAnnualiRow quota={quota} chosenIsToday={quotaChosenIsToday} />}
          </div>
        )}
        {yearBeside && quota && (
          <div className="border-border mt-5 border-t pt-1">
            <QuotaAnnualiRow quota={quota} chosenIsToday={quotaChosenIsToday} />
          </div>
        )}
      </div>

      <div className="tablet:hidden">
        <BudgetRowsView
          mosaic={root}
          rows={rows}
          annual={annual}
          quota={quota}
          entries={entries}
          onOpenEntry={onOpenEntry}
          selectedCategoryId={selectedCategoryId}
          onSelectCategory={onSelectCategory}
        />
        {excludedLine && (
          <p className="text-muted-foreground mt-2 text-[11px] leading-[1.5]">{excludedLine}</p>
        )}
        {provisionNotes.map((note) => (
          <p key={note} data-provision-note="" className="text-muted-foreground mt-2 text-[11px] leading-[1.5]">{note}</p>
        ))}
        {invite && <p className="text-muted-foreground mt-2 text-[11px] leading-[1.5]">{invite}</p>}
      </div>
    </Tile>
  );
}

/** A stable empty list for the default. */
const NO_NOTES: readonly string[] = [];

/** Spese · Budget · Oltre: the period's spending against the sum of its budgets (owner, 2026-12-24, D-CF47). */
function Totals({ totals }: { totals: MosaicTotals }) {
  const over = totals.difference >= 0.5;
  const under = totals.difference <= -0.5;
  const unbudgeted = describeUnbudgetedSpending(totals);
  const cell = (label: string, value: string, tone?: string) => (
    <div className="flex min-w-0 items-baseline gap-1.5">
      <dt className="text-muted-foreground text-[11px]">{label}</dt>
      <dd className={cn('font-mono text-[14px] leading-[20px] font-semibold tabular-nums', tone)}>{value}</dd>
    </div>
  );
  return (
    <div className="mt-2" data-mosaic-totals>
      <dl className="flex flex-wrap gap-x-5 gap-y-0.5">
        {cell('Spese totali', euro(totals.spent))}
        {cell('Somma dei budget', euro(totals.budgets))}
        {cell(under ? 'Sotto' : 'Oltre', `${over ? '+' : under ? '−' : ''}${euro(totals.difference)}`, over ? 'text-destructive' : under ? 'text-positive' : undefined)}
      </dl>
      {unbudgeted && <NarrativeText segments={unbudgeted} className="text-muted-foreground text-[11.5px] leading-[1.45]" />}
    </div>
  );
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="text-muted-foreground inline-flex items-center gap-1 text-[11px]">
      Movimenti filtrati:
      <button
        type="button"
        onClick={onClear}
        aria-label={`Togli il filtro ${label}`}
        className="text-foreground focus-visible:ring-ring inline-flex items-center gap-1 rounded-full font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
      >
        {label}
        <X className="h-3 w-3" aria-hidden="true" />
      </button>
    </span>
  );
}
