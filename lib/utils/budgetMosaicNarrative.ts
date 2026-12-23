/**
 * The words of the mosaic «Spese e budget per categoria» (doc/cashflow-revisione/README.md § 5.5, CF6): its
 * one-sentence reading per scenario, its head, the lines under it and the answer of its closed row. The
 * figures are `budgetMosaic.ts`'s; whole euros (a reading never needs cents).
 */

import { cachedFormatCurrencyEUR, formatPercentage } from '@/lib/utils/formatters';
import { articleForPercent } from '@/lib/utils/patrimonioNarrative';
import type { Narrative, NarrativeSegment } from '@/lib/utils/narrative';
import { type BudgetMosaic, type MosaicCell, type MosaicExcludedRow } from '@/lib/utils/budgetMosaic';

const prose = (text: string): NarrativeSegment => ({ text });
const figure = (text: string): NarrativeSegment => ({ text, mono: true });
const euro = (value: number) => cachedFormatCurrencyEUR(Math.abs(value), true);
/** «1.300» — the figure without its unit, for «1.300 di 1.900 €». */
const amount = (value: number) => euro(value).replace(/\s*€$/, '');

/** «ad Alimentari», «a Trasporti». */
function toName(name: string): string {
  return /^[aeiou]/i.test(name) ? `ad ${name}` : `a ${name}`;
}

/** «A, B e C». */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

/** «Alimentari ne ha 350 €, Trasporti 100 €, Ristoranti 75 €» — the containers with room, most first, at most `limit`. */
function leftList(cells: readonly MosaicCell[], limit = 4): NarrativeSegment[] {
  const withRoom = cells.filter((c) => c.kind === 'budget' && c.left >= 0.5).sort((a, b) => b.left - a.left).slice(0, limit);
  const out: NarrativeSegment[] = [];
  withRoom.forEach((c, i) => {
    if (i === 0) out.push(prose(`${c.label} ne ha `), figure(euro(c.left)));
    else out.push(prose(`, ${c.label} `), figure(euro(c.left)));
  });
  return out;
}

/** «Cena fuori fa il 76%.» — the largest cell's share of what the level used. */
function concentration(mosaic: BudgetMosaic): NarrativeSegment[] {
  const top = mosaic.cells.filter((c) => c.kind !== 'others').sort((a, b) => b.used - a.used)[0];
  if (!top || mosaic.used <= 0) return [];
  const share = (top.used / mosaic.used) * 100;
  return [prose(`${top.label} fa ${articleForPercent(share, 0)}`), figure(formatPercentage(share, 0)), prose('.')];
}

/**
 * The reading over the mosaic (§ 5.5 «Lettura», the five cases of the sketch, the drill and the type). With
 * nothing set, or in a closed period, it says only where the money went.
 */
export function describeBudgetMosaic(mosaic: BudgetMosaic): Narrative | null {
  const { frame, scope } = mosaic;
  if (mosaic.cells.length === 0 && !frame) return null;

  if (scope.kind === 'category' && frame) {
    const head: NarrativeSegment[] = [prose(`${frame.label}: `), figure(euro(mosaic.used))];
    if (frame.kind === 'budget') {
      head.push(prose(' di '), figure(euro(frame.amount)));
      if (mosaic.overFrame > 0) head.push(prose(', oltre di '), figure(euro(mosaic.overFrame)), prose('.'));
      else head.push(prose(', restano '), figure(euro(mosaic.remaining)), prose('.'));
    } else head.push(prose('.'));
    const subBudgets = mosaic.cells.filter((c) => c.kind === 'budget');
    if (subBudgets.length === 0) {
      const share = concentration(mosaic);
      return share.length ? [...head, prose(frame.kind === 'budget' ? ' Nessun budget per sottocategoria: ' : ' '), ...share] : head;
    }
    const list = leftList(subBudgets);
    if (list.length === 0) return head;
    const tail: NarrativeSegment[] = mosaic.free >= 0.5 ? [prose('; per le sottocategorie senza budget '), figure(euro(mosaic.free))] : [];
    return [...head, prose(' '), ...list, ...tail, prose('.')];
  }

  if (frame?.kind === 'ceiling') {
    if (mosaic.overFrame > 0) {
      const out: NarrativeSegment[] = [prose('Il tetto di '), figure(euro(frame.amount)), prose(' è superato di '), figure(euro(mosaic.overFrame)), prose('.')];
      if (mosaic.vanished.length > 0) {
        const total = mosaic.vanished.reduce((sum, v) => sum + v.amount, 0);
        const names = joinNames(mosaic.vanished.map((v) => v.label));
        out.push(
          prose(` ${names} ${mosaic.vanished.length === 1 ? 'aveva' : 'avevano'} ancora `), figure(euro(total)),
          prose(' di budget, che il tetto non lascia più spendere.'),
        );
      }
      return out;
    }
    if (mosaic.squeezed) {
      const list = mosaic.cells.filter((c) => c.kind === 'budget' && c.left >= 0.5).sort((a, b) => b.left - a.left);
      const parts: NarrativeSegment[] = [];
      list.forEach((c, i) => parts.push(prose(`${i ? ', ' : ''}${c.label} `), figure(euro(c.left))));
      return [
        prose('Puoi spendere ancora '), figure(euro(mosaic.remaining)), prose(' nel tetto. Nei budget restano '), figure(euro(mosaic.budgetsLeft)),
        prose(' ('), ...parts, prose('), ma il tetto ne lascia '), figure(euro(mosaic.remaining)), prose('.'),
      ];
    }
    const out: NarrativeSegment[] = [prose('Puoi spendere ancora '), figure(euro(mosaic.remaining)), prose(': è il vuoto dentro il tetto.')];
    const list = leftList(mosaic.cells);
    if (list.length > 0) {
      out.push(prose(' '), ...list);
      if (mosaic.free >= 0.5) out.push(prose('; fuori dai budget '), figure(euro(mosaic.free)));
      out.push(prose('.'));
    }
    return out;
  }

  // No frame: only budgets (the generic verdict above), or only where the money went.
  const budgets = mosaic.cells.filter((c) => c.kind === 'budget');
  if (budgets.length > 0) {
    const withRoom = budgets.filter((c) => c.left >= 0.5).sort((a, b) => b.left - a.left);
    if (withRoom.length === 0) return [prose('I budget del mese sono tutti pieni.')];
    const out: NarrativeSegment[] = [prose('Nei budget restano ')];
    withRoom.forEach((c, i) => {
      out.push(prose(i === 0 ? '' : i === withRoom.length - 1 ? ' e ' : ', '), figure(euro(c.left)), prose(` ${toName(c.label)}`));
    });
    out.push(prose('.'));
    return out;
  }
  const ranked = mosaic.cells.filter((c) => c.kind !== 'others').sort((a, b) => b.used - a.used);
  if (ranked.length === 0 || mosaic.used <= 0) return null;
  const share = (ranked[0].used / mosaic.used) * 100;
  const out: NarrativeSegment[] = [prose(`${capitalise(articleForPercent(share, 0))}`), figure(formatPercentage(share, 0)), prose(` va in ${ranked[0].label}`)];
  if (ranked.length >= 4) {
    const top3 = ((ranked[0].used + ranked[1].used + ranked[2].used) / mosaic.used) * 100;
    out.push(prose(`; le prime tre fanno ${articleForPercent(top3, 0)}`), figure(formatPercentage(top3, 0)));
  }
  out.push(prose('.'));
  return out;
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The head's aside: «1.300 € di 1.900 €», «313 € di 900 €», or the total alone. */
export function describeMosaicHead(mosaic: BudgetMosaic): string {
  if (mosaic.frame && mosaic.frame.kind !== 'plain') return `${euro(mosaic.used)} di ${euro(mosaic.frame.amount)}`;
  return euro(mosaic.used);
}

/** The frame's corner: «1.300 di 1.900 €», past the frame «1.900 €». */
export function describeFrameFigure(mosaic: BudgetMosaic): { used: string; of: string | null } {
  if (!mosaic.frame || mosaic.frame.kind === 'plain') return { used: euro(mosaic.used), of: null };
  if (mosaic.overFrame > 0) return { used: euro(mosaic.frame.amount), of: null };
  return { used: amount(mosaic.used), of: `di ${euro(mosaic.frame.amount)}` };
}

/** A cell's figure: «100 di 450 €» for a container, «850 €» otherwise. */
export function describeCellFigure(cell: MosaicCell): { used: string; of: string | null } {
  if (cell.budget !== null) return { used: amount(cell.used), of: `di ${euro(cell.budget)}` };
  return { used: euro(cell.used), of: null };
}

/** «in calendario il 20», «il 20 e il 28». */
export function describeScheduledDays(days: readonly number[]): string {
  if (days.length === 0) return '';
  return `in calendario ${joinNames(days.map((d) => `il ${d}`))}`;
}

/** The cell's chip: «+86 €» past its budget, «−144 €» still to spend in it; none without a budget or exactly on it. */
export function describeCellChip(cell: MosaicCell): { text: string; tone: 'over' | 'left' } | null {
  if (cell.budget === null) return null;
  if (cell.over >= 0.5) return { text: `+${euro(cell.over)}`, tone: 'over' };
  if (cell.left >= 0.5) return { text: `−${euro(cell.left)}`, tone: 'left' };
  return null;
}

/** The cell for a screen reader: its short form and, with a budget, what is left or past it in words. */
export function describeCellAria(cell: MosaicCell): string {
  const chip = describeCellChip(cell);
  if (!chip) return describeCellShort(cell);
  return `${describeCellShort(cell)}, ${chip.tone === 'over' ? `oltre di ${euro(cell.over)}` : `restano ${euro(cell.left)}`}`;
}

/** A cell as the line under the mosaic and its tip name it: «Bollette 30 € (in calendario il 20)», «Trasporti 50 di 150 €». */
export function describeCellShort(cell: MosaicCell): string {
  const fig = describeCellFigure(cell);
  const base = `${cell.label} ${fig.used}${fig.of ? ` ${fig.of}` : ''}`;
  return cell.scheduled > 0 && cell.scheduledDays.length ? `${base} (${describeScheduledDays(cell.scheduledDays)})` : base;
}

/** «Altre 3: Svago 18 €, Libri 12 €, Edicola 6 €». */
export function describeOthers(cell: MosaicCell): string {
  return `${cell.label}: ${(cell.members ?? []).map((m) => `${m.label} ${euro(m.amount)}`).join(', ')}`;
}

/** The «Fuori dal budget» line (D-CF10): «Regalo di nozze 250 € (Regali) è fuori dal budget: non conta nel tetto.» */
export function describeExcludedLine(rows: readonly MosaicExcludedRow[], hasCeiling: boolean): string | null {
  if (rows.length === 0) return null;
  const items = rows.map((r) => (r.label === r.category ? `${r.label} ${euro(r.amount)}` : `${r.label} ${euro(r.amount)} (${r.category})`));
  const one = rows.length === 1;
  const tail = hasCeiling ? (one ? ': non conta nel tetto' : ': non contano nel tetto') : '';
  return `${joinNames(items)} ${one ? 'è' : 'sono'} fuori dal budget${tail}.`;
}

/** The closed row's answer at 390: «restano 600 €», «oltre di 145 €», or the total. */
export function describeMosaicAnswer(mosaic: BudgetMosaic): Narrative {
  if (mosaic.frame?.kind === 'ceiling') {
    return mosaic.overFrame > 0 ? [prose('oltre di'), figure(euro(mosaic.overFrame))] : [prose('restano'), figure(euro(mosaic.remaining))];
  }
  return [figure(euro(mosaic.used))];
}
