/**
 * The words of Cashflow › Budget: the verdict that answers «sto rispettando il budget?»
 * before any number, and the one-line reading under each tile.
 *
 * Design: every function is pure and returns a `Narrative` (segments with `mono`/`sign`), so
 * the component sets figures in Geist Mono and colours them by sign while the prose stays
 * prose; no component writes copy. Each phrasing is pinned by a test. The Narrative Honesty
 * Rule holds throughout: the horizon is ALWAYS named (the month, «a fine mese», «da inizio
 * anno»), a projection says «al ritmo attuale», and a clause the data cannot support is
 * dropped — no pace in the first days of the month, no ceiling → the question passes to the
 * category budgets, no budgets → the page says so. Italian grammar is data: articles follow
 * the percentage AS PRINTED (`articleForPercent`, `atThePercent`), «ad» before a vowel month.
 *
 * «Speso» is what is booked up to today, and nothing else (The Scheduled-Is-Not-Spent Rule,
 * 2026-09-14): a mortgage due on the 27th is «in calendario», named as its own clause with its
 * amount, never folded into «hai speso». The calendar comparison («18 punti avanti») reads the
 * booked share only — the calendar cannot be «ahead» because of a row dated after today.
 *
 * Percentages go through chartService's it-IT formatter (comma decimals); currency through
 * `cachedFormatCurrencyEUR` (nbsp before €, four-digit amounts ungrouped).
 */

import type { Narrative, NarrativeSegment } from '@/lib/utils/narrative';
import type { BudgetKind, BudgetPeriod } from '@/types/budget';
import { type BudgetAllocationValidation } from '@/lib/utils/budgetUtils';

import type { ModalStatusCopy } from '@/lib/utils/dialogNarrative';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';

// ─── Segment helpers ──────────────────────────────────────────────────────────

const prose = (text: string): NarrativeSegment => ({ text });
const figure = (text: string): NarrativeSegment => ({ text, mono: true });
const signed = (text: string, sign: 'positive' | 'negative'): NarrativeSegment => ({ text, mono: true, sign });

/** A whole euro figure, compact (no decimals) — the verdict and the readings never need cents. */
const euro = (value: number) => cachedFormatCurrencyEUR(Math.abs(value), true);

/**
 * A day of the month with its article: «il 13», «l'8», «l'11», «il 1°» — the article follows the
 * number's sound (elision before otto/undici), the first carries the ordinal sign, and «dal»
 * elides the same way («dall'8»). The figure stays mono.
 */
export function dayRef(preposition: 'il' | 'dal', day: number): NarrativeSegment[] {
  const elide = day === 8 || day === 11;
  const word = preposition === 'il' ? (elide ? "l'" : 'il ') : elide ? "dall'" : 'dal ';
  return [prose(word), figure(day === 1 ? '1°' : String(day))];
}

// ─── Verdict ──────────────────────────────────────────────────────────────────

// ─── Tetto del mese ───────────────────────────────────────────────────────────

// ─── Categorie a rischio ──────────────────────────────────────────────────────

// ─── Avvisi ───────────────────────────────────────────────────────────────────

// ─── Budget annuali ───────────────────────────────────────────────────────────

// ─── Entrate previste ─────────────────────────────────────────────────────────

// ─── Per categoria ────────────────────────────────────────────────────────────

// ─── Nuovo budget / Modifica budget ───────────────────────────────────────────

export interface BudgetItemDialogFacts {
  kind: BudgetKind;
  period: BudgetPeriod;
  /** The locked label while editing; null on create. */
  editingLabel: string | null;
}

/**
 * The idle reading of the budget dialog — what the form wants, in the words the form shows,
 * so the same line can turn into the refusal without changing register (dialog.md → The
 * Status-Is-The-Reading Rule). An income target says what reaching it means, because its
 * track has no calendar mark.
 */
export function describeBudgetItemCopy(facts: BudgetItemDialogFacts): ModalStatusCopy {
  const horizon = facts.period === 'annual' ? "sull'anno" : 'sul mese';
  const amountWord = facts.period === 'annual' ? 'annuale' : 'mensile';
  let idle: Narrative;
  if (facts.editingLabel) {
    idle = [prose(`Cambia l'importo ${amountWord} di ${facts.editingLabel}; la categoria non si sposta.`)];
  } else if (facts.kind === 'income') {
    idle = [prose(`Scegli la categoria di entrata e l'importo atteso ${horizon}: un obiettivo si raggiunge, non si consuma.`)];
  } else {
    idle = [prose(`Scegli una categoria e il suo importo ${amountWord}: la traccia lo legge contro il giorno di oggi.`)];
  }
  return { idle, submitting: 'Salvataggio…' };
}

/** «L'importo supera i 2330 € disponibili sotto il tetto.» — the allocation rule, refused in the reading. */
export function describeBudgetAmountRefusal(available: number): string {
  return `L'importo supera i ${euro(Math.max(0, available))} disponibili sotto il tetto.`;
}

/** «Esiste già un budget per Abbonamenti.» */
export function describeBudgetDuplicateRefusal(label: string): string {
  return `Esiste già un budget per ${label}.`;
}

// ─── Elimina budget ───────────────────────────────────────────────────────────

/**
 * What the second press of an armed delete does, printed IN the row while it is armed
 * (AGENTS.md → Accessibility): a budget is a limit, not money — the expenses stay.
 */
export function describeBudgetDeleteConsequence(kind: BudgetKind, label: string): string {
  return kind === 'income'
    ? `Eliminando, l'obiettivo di ${label} sparisce; le entrate restano.`
    : `Eliminando, il budget di ${label} sparisce; le spese restano.`;
}

// ─── Impostazioni ─────────────────────────────────────────────────────────────

/** The ceiling setting's reading: the allocation as a fact, the overrun as the reason nothing saves. */
export function describeCeilingSetting(v: BudgetAllocationValidation): Narrative {
  if (v.overall <= 0) return [prose('Un limite su tutte le spese del mese, sopra i budget per categoria.')];
  if (!v.valid) {
    return [prose('Assegnati '), signed(euro(v.allocated), 'negative'), prose(': la somma dei budget mensili supera il tetto di '), signed(euro(-v.available), 'negative'), prose('.')];
  }
  return [prose('Assegnati '), figure(euro(v.allocated)), prose(', disponibili '), figure(euro(v.available)), prose('.')];
}

/**
 * The control line of the «Tetto e budget» window (CF5, § 5.9): what the month's budgets leave of
 * the ceiling, or by how much they exceed it. Without a ceiling there is nothing to leave.
 */
export function describeBudgetWindowCheck(v: BudgetAllocationValidation): Narrative {
  if (v.overall <= 0) return [prose('Senza un tetto i budget non hanno un limite complessivo.')];
  if (!v.valid) return [prose('I budget del mese superano il tetto di '), signed(euro(-v.available), 'negative'), prose('.')];
  return [prose('Restano '), figure(euro(v.available)), prose(' del tetto per le categorie senza budget.')];
}

export const ALERTS_SETTING_READING: Narrative = [prose('Un avviso quando una categoria o il tetto supera una soglia.')];
export const ALERTS_SETTING_FOOTER: Narrative = [prose('Gli sforamenti previsti si vedono in Categorie a rischio anche senza avvisi.')];
export const CEILING_SETTING_FOOTER: Narrative = [prose('«Assegnati» somma i budget mensili di spesa per categoria; annuali, entrate e sottocategorie restano fuori.')];
export const CEILING_SETTING_INVALID: Narrative = [prose('La somma dei budget mensili supera il tetto: le modifiche non vengono salvate finché non rientri nel limite.')];

// ─── Ultimi mesi ──────────────────────────────────────────────────────────────

// ─── The closed rows' answers (2026-10-16) ────────────────────────────────────

/** «Tetto e budget»: the budgets over a whole type that no longer apply (D-CF42), named with their amounts. */
export function describeRetiredBudgets(retired: { label: string; amount: number }[]): string {
  const list = retired.map((r) => `${r.label} ${cachedFormatCurrencyEUR(r.amount, true)}`).join(' · ');
  return retired.length === 1
    ? `Il budget per tipo di spesa non c'è più: ${list}. Se ti serve, mettilo su una categoria.`
    : `I budget per tipo di spesa non ci sono più: ${list}. Se ti servono, mettili sulle categorie.`;
}
