import { describe, it, expect, vi } from 'vitest';

// chartService (the it-IT percentage formatter) pulls the Firebase chain; mock it away.
vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/utils/authFetch', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('@/lib/services/dashboardOverviewInvalidation', () => ({
  invalidateDashboardOverviewSummary: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  deleteField: vi.fn(),
}));

import type { Expense } from '@/types/expenses';
import type { CostCenter } from '@/types/costCenters';
import { narrativeToText, splitVerdict, type Narrative } from '@/lib/utils/narrative';
import { COST_CENTER_SECTION_IDS, summarizeCenter, listCostCenters, buildCenterMonthStack } from '@/lib/utils/costCenterSummary';
import { buildCategoryComposition, buildSubCategoryComposition } from '@/lib/utils/costCenterUtils';
import { cachedFormatCurrencyEUR } from '@/lib/utils/formatters';
import {
  CATEGORIE_CLOSED_ASIDE,
  EMPTY_CENTRI,
  describeSottocategorieClosedAside,
  buildCostCenterVerdict,
  describeArchivedRow,
  describeAverageKpi,
  describeBudgetCaptions,
  describeBudgetLabel,
  describeBudgetUsed,
  describeCategorie,
  describeCeilingHint,
  describeCenterChip,
  describeCenterRow,
  describeCenterTrailingCaption,
  describeCentriAside,
  describeCiclo,
  describeColorClash,
  describeColorSwatch,
  describeCostCenterDialogCopy,
  describeCicloAside,
  describeCicloFooter,
  describeCosto,
  describeCostoAside,
  describeCostoFooter,
  describeLinkEmpty,
  describeLinkLeaves,
  describeLinkOutcome,
  describeLinkSelection,
  describeLinkSeries,
  describeLinkUndone,
  describeUnlinkOutcome,
  describeUnlinkSeriesReading,
  UNLINK_CONSEQUENCE,
  describeMonthKpi,
  describeMovimenti,
  describeMovimentiAside,
  describeSottocategorie,
  describeSottocategorieAside,
  describeYearKpi,
  describeCostCenterDetailClosedAnswers,
} from '@/lib/utils/costCenterNarrative';

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const NOW = new Date('2026-08-22T10:00:00+02:00');
// Flattens the no-break space before € and the straight apostrophe the copy uses, so the
// expectations can be written with the typographic one inside single-quoted literals.
const plain = (narrative: Narrative | string) =>
  (typeof narrative === 'string' ? narrative : narrativeToText(narrative)).replace(/ /g, ' ').replace(/'/g, '’');
const day = (iso: string) => new Date(`${iso}T00:00:00`);
// The figure exactly as the narrative prints it (the no-break space before € included).
const euroNbsp = (value: number) => cachedFormatCurrencyEUR(value, true);

function expense(partial: Partial<Expense> & { date: Date; amount: number }): Expense {
  return {
    id: Math.random().toString(36).slice(2),
    userId: 'u1',
    type: 'variable',
    categoryId: 'c1',
    categoryName: 'Carburante',
    subCategoryId: 's1',
    subCategoryName: 'Benzina',
    currency: 'EUR',
    createdAt: partial.date,
    updatedAt: partial.date,
    ...partial,
  };
}

function center(partial: Partial<CostCenter> = {}): CostCenter {
  return { id: 'auto', userId: 'u1', name: 'Automobile', createdAt: day('2023-03-12'), updatedAt: day('2023-03-12'), ...partial };
}

// Automobile: 5.200 € since March 2023, 210 € booked in August, a 50 € instalment on the 28th.
const AUTO_ROWS: Expense[] = [
  expense({ date: day('2023-03-14'), amount: -100 }),
  expense({ date: day('2024-06-01'), amount: -2000, categoryId: 'c2', categoryName: 'Assicurazione', subCategoryId: 's2', subCategoryName: 'RCA', isRecurring: true }),
  expense({ date: day('2025-12-10'), amount: -1240 }),
  expense({ date: day('2026-02-03'), amount: -620, categoryId: 'c2', categoryName: 'Assicurazione', subCategoryId: 's2', subCategoryName: 'RCA', isRecurring: true, notes: 'Polizza' }),
  expense({ date: day('2026-05-10'), amount: -1030, categoryId: 'c3', categoryName: 'Manutenzione', subCategoryId: 's3', subCategoryName: 'Tagliando' }),
  expense({ date: day('2026-08-05'), amount: -140 }),
  expense({ date: day('2026-08-18'), amount: -70 }),
  expense({ date: day('2026-08-28'), amount: -50, isInstallment: true }),
];
const CASA_ROWS = [expense({ date: day('2024-06-10'), amount: -1450 }), expense({ date: day('2026-06-10'), amount: -2650 })];
const BICI_ROWS = [expense({ date: day('2024-09-01'), amount: -700 }), expense({ date: day('2026-04-24'), amount: -300 })];

// Automobile's default ceiling is 250: the 210 € booked hold, the instalment on the 28th crosses
// it — the RISK as the page knows it since 2026-09-18 (the calendar, never a pace).
const list = (
  overrides: Partial<Record<'auto' | 'casa' | 'bici', Partial<CostCenter>>> = {},
) =>
  listCostCenters(
    [
      { center: center({ id: 'auto', name: 'Automobile', budgetAmount: 250, budgetPeriod: 'monthly', ...overrides.auto }), expenses: AUTO_ROWS, income: [] },
      { center: center({ id: 'casa', name: 'Casa al mare', ...overrides.casa }), expenses: CASA_ROWS, income: [expense({ date: day('2026-07-03'), amount: 500, type: 'income' })] },
      { center: center({ id: 'bici', name: 'Bici', ...overrides.bici }), expenses: BICI_ROWS, income: [] },
    ],
    NOW,
  );

// ─── The list ─────────────────────────────────────────────────────────────────

describe('the list’s words', () => {
  const s = list();

  it('counts the active centers and names the window of both figures', () => {
    expect(plain(describeCentriAside(s))).toBe('3 attivi · da sempre');
    expect(plain(describeCentriAside(listCostCenters([{ center: center(), expenses: AUTO_ROWS, income: [] }], NOW)))).toBe('1 attivo · da sempre');
  });

  it('tells an empty page the way in', () => {
    expect(plain(EMPTY_CENTRI)).toBe('Nessun centro ancora. Dopo averne creato uno, una spesa si collega dal suo form, in Tracciamento: campo «Centro di Costo», sotto «Impostazioni avanzate».');
  });

  it('captions the detail’s bars with the running month', () => {
    expect(plain(describeCenterTrailingCaption(buildCenterMonthStack([s.active[0].summary], NOW, 12), NOW))).toBe('agosto in corso');
    expect(plain(describeCenterTrailingCaption(buildCenterMonthStack([], NOW, 12), NOW))).toBe('nessuna spesa negli ultimi 12 mesi');
  });

  it('captions each row with its movements and the last one, never with how long it has been still', () => {
    const [auto, casa, bici] = s.active;
    expect(plain(describeCenterRow(auto, NOW))).toBe('7 movimenti · ultimo il 18/08 · con il calendario 260 € su 250 € ad agosto');
    // The last movement of Casa is its income.
    expect(plain(describeCenterRow(casa, NOW))).toBe('3 movimenti · ultimo il 03/07');
    expect(plain(describeCenterRow(bici, NOW))).toBe('2 movimenti · ultimo il 24/04');
    expect(describeCenterChip(auto.summary)).toEqual({ label: 'tetto mensile al 104%', tone: 'warning' });
    expect(describeCenterChip(casa.summary)).toBeNull();
    expect(describeCenterChip(bici.summary)).toBeNull();
  });

  it('gives a last movement of another year its year', () => {
    const [old] = listCostCenters([{ center: center(), expenses: [expense({ date: day('2025-03-10'), amount: -20 })], income: [] }], NOW).active;
    expect(plain(describeCenterRow(old, NOW))).toBe('1 movimento · ultimo il 10/03/2025');
  });

  it('captions an exceeded ceiling, and leaves a holding one to its chip', () => {
    const over = list({ auto: { budgetAmount: 200 } }).active[0];
    expect(plain(describeCenterRow(over, NOW))).toBe('7 movimenti · ultimo il 18/08 · 260 € su 200 € ad agosto, 60 € oltre');
    expect(describeCenterChip(over.summary)).toEqual({ label: 'oltre il tetto', tone: 'negative' });
    const ok = list({ auto: { budgetAmount: 800 } }).active[0];
    expect(plain(describeCenterRow(ok, NOW))).toBe('7 movimenti · ultimo il 18/08');
    expect(describeCenterChip(ok.summary)).toEqual({ label: 'tetto mensile al 33%', tone: 'neutral' });
  });

  it('says when nothing happened yet, and what the calendar holds', () => {
    const never = (expenses: Expense[]) => plain(describeCenterRow(listCostCenters([{ center: center(), expenses, income: [] }], NOW).active[0], NOW));
    expect(never([])).toBe('nessun movimento');
    expect(never([expense({ date: day('2026-09-10'), amount: -50 })])).toBe('nessun movimento, 1 in calendario');
  });

  it('dates an archived center', () => {
    expect(plain(describeArchivedRow(list({ bici: { archivedAt: day('2026-05-01') } }).archived[0]))).toBe('archiviato il 01/05/2026 · 2 movimenti');
  });
});

// ─── The detail's verdict ─────────────────────────────────────────────────────

describe('buildCostCenterVerdict', () => {
  // A phone never cuts it (since 2026-10-12): no strip (doc/guide/centri-di-costo.md). The closed rows speak in words.
  it('is never cut on a phone, and its closed rows speak in words', () => {
    const v = buildCostCenterVerdict(summarizeCenter(center({ budgetAmount: 250, budgetPeriod: 'monthly' }), AUTO_ROWS, NOW), NOW);
    expect(v.leadLength).toBeUndefined();
    expect(splitVerdict(v).rest).toEqual([]);
    expect(CATEGORIE_CLOSED_ASIDE).toBe('in totale');
    expect(describeSottocategorieClosedAside(0)).toBe('in totale');
    expect(describeSottocategorieClosedAside(2)).toBe('2 escluse');
  });

  it('judges a ceiling the calendar will cross as a risk, naming the day on a month, then tells the whole cost', () => {
    const v = buildCostCenterVerdict(summarizeCenter(center({ budgetAmount: 250, budgetPeriod: 'monthly' }), AUTO_ROWS, NOW), NOW);
    expect(v.headline).toBe('Automobile supererà il tetto di agosto.');
    expect(v.tone).toBe('warning');
    expect(plain(v.sentence)).toBe(
      'Lo superi il 28 con le spese già in calendario; a 9 giorni dalla fine del mese hai speso 210 € e ne hai in calendario 50 €: 260 € su 250 €, 10 € oltre; in tutto ti è costato 5.200 € da marzo 2023.',
    );

    // A year has no crossing day (the guide's declared blind spot): the cause is named, not the date.
    const annual = buildCostCenterVerdict(summarizeCenter(center({ budgetAmount: 1900, budgetPeriod: 'annual' }), AUTO_ROWS, NOW), NOW);
    expect(annual.headline).toBe('Automobile supererà il tetto del 2026.');
    expect(annual.tone).toBe('warning');
    expect(plain(annual.sentence)).toBe(
      'Lo superi con le spese già in calendario; da gennaio hai speso 1.860 € e ne hai in calendario 50 €: 1.910 € su 1.900 €, 10 € oltre; in tutto ti è costato 5.200 € da marzo 2023.',
    );
  });

  it('ranks a risk above dormancy: the detail says what the row of the list warns of', () => {
    // Idle since January, an instalment in November that crosses the annual ceiling.
    const rows = [expense({ date: day('2026-01-15'), amount: -800 }), expense({ date: day('2026-11-30'), amount: -300, isInstallment: true })];
    const idle = summarizeCenter(center({ name: 'Fenicottero', budgetAmount: 1000, budgetPeriod: 'annual' }), rows, NOW);
    expect(idle.lifecycle).toBe('dormant');
    expect(idle.budget!.atRisk).toBe(true);
    expect(buildCostCenterVerdict(idle, NOW).headline).toBe('Fenicottero supererà il tetto del 2026.');
  });

  it('tells when a monthly ceiling was crossed by what is booked', () => {
    const crossed = buildCostCenterVerdict(summarizeCenter(center({ budgetAmount: 200, budgetPeriod: 'monthly' }), AUTO_ROWS, NOW), NOW);
    expect(crossed.headline).toBe('Automobile ha superato il tetto di agosto.');
    expect(crossed.tone).toBe('negative');
    expect(plain(crossed.sentence)).toBe('Lo hai superato il 18; a 9 giorni dalla fine del mese hai impegnato 260 € su 200 €, 60 € oltre; in tutto ti è costato 5.200 € da marzo 2023.');
  });

  it('judges a holding ceiling with the calendar, and an annual one on the year', () => {
    const monthly = buildCostCenterVerdict(summarizeCenter(center({ budgetAmount: 800, budgetPeriod: 'monthly' }), AUTO_ROWS, NOW), NOW);
    expect(monthly.headline).toBe('Automobile resta nel tetto di agosto.');
    expect(monthly.tone).toBe('positive');
    expect(plain(monthly.sentence)).toBe(
      'A 9 giorni dalla fine del mese hai impegnato 260 € su 800 €, il 33% al 71% del mese; in tutto ti è costato 5.200 € da marzo 2023.',
    );

    const annual = buildCostCenterVerdict(summarizeCenter(center({ budgetAmount: 6000, budgetPeriod: 'annual' }), AUTO_ROWS, NOW), NOW);
    expect(annual.headline).toBe('Automobile resta nel tetto del 2026.');
    expect(plain(annual.sentence)).toBe(
      'Da gennaio hai impegnato 1.910 € su 6.000 €, il 32% al 64% dell’anno; in tutto ti è costato 5.200 € da marzo 2023.',
    );
  });

  it('reads a center without a ceiling by its monthly average', () => {
    const v = buildCostCenterVerdict(summarizeCenter(center(), AUTO_ROWS, NOW), NOW);
    expect(plain(v.headline)).toBe('Automobile costa 124 € al mese.');
    expect(v.tone).toBe('neutral');
    expect(plain(v.sentence)).toBe('5.200 € in 7 movimenti da marzo 2023, 1.860 € quest’anno; con le spese in calendario l’anno chiude a 1.910 €.');
    // Nothing in the calendar: the clause drops, it never repeats «quest'anno».
    const bare = buildCostCenterVerdict(summarizeCenter(center(), AUTO_ROWS.filter((row) => !row.isInstallment), NOW), NOW);
    expect(plain(bare.sentence)).toBe('5.200 € in 7 movimenti da marzo 2023, 1.860 € quest’anno.');
    // Born this year: «900 € … da agosto 2026, 900 € quest'anno» would say the total twice.
    const young = buildCostCenterVerdict(summarizeCenter(center(), [expense({ date: day('2026-08-10'), amount: -900 })], NOW), NOW);
    expect(plain(young.sentence)).toBe('900 € in 1 movimento da agosto 2026.');
  });

  it('says a dormant center is dormant and gives it no projection', () => {
    const v = buildCostCenterVerdict(summarizeCenter(center({ name: 'Bici' }), BICI_ROWS, NOW), NOW);
    expect(v.headline).toBe('Bici è fermo da 120 giorni.');
    expect(v.tone).toBe('neutral');
    expect(plain(v.sentence)).toBe('Ultima spesa il 24/04/2026; in tutto ti è costato 1.000 € da settembre 2024.');
  });

  it('says an archived center is archived, and a never-used one has nothing yet', () => {
    const v = buildCostCenterVerdict(summarizeCenter(center({ name: 'Trasloco', archivedAt: day('2025-01-10') }), CASA_ROWS, NOW), NOW);
    expect(v.headline).toBe('Trasloco è archiviato.');
    expect(plain(v.sentence)).toBe('Chiuso il 10/01/2025: 4.100 € in 2 movimenti, escluso dal totale dei centri.');

    const never = buildCostCenterVerdict(summarizeCenter(center({ name: 'Nuovo' }), [], NOW), NOW);
    expect(never.headline).toBe('Nuovo non ha ancora spese.');
    expect(plain(never.sentence)).toBe('Una spesa si collega dal suo form, in Tracciamento: campo «Centro di Costo», sotto «Impostazioni avanzate».');
  });
});

// ─── The detail's tiles ───────────────────────────────────────────────────────

describe('detail readings', () => {
  const s = summarizeCenter(center({ budgetAmount: 400, budgetPeriod: 'monthly' }), AUTO_ROWS, NOW);

  it('reads the cost tile', () => {
    expect(plain(describeCosto(s, NOW))).toBe('5.200 € in 7 movimenti, 124 € al mese in media; quest’anno 1.860 €, il 36%.');
    expect(plain(describeCostoAside(s))).toBe('da marzo 2023 · in totale');
    // A center born this year IS this year: «quest'anno 900 €, il 100%» would say the total twice.
    const young = summarizeCenter(center(), [expense({ date: day('2026-08-10'), amount: -900 })], NOW);
    expect(plain(describeCosto(young, NOW))).toBe('900 € in 1 movimento, 900 € al mese in media; tutto quest’anno.');
    expect(plain(describeCostoFooter(s))).toBe('Fisso 2.620 € (il 50%, ricorrenti e rate) · una tantum 2.580 €.');
    const oneOff = summarizeCenter(center(), CASA_ROWS, NOW);
    expect(plain(describeCostoFooter(oneOff))).toBe('Tutto una tantum: nessuna spesa ricorrente o a rate.');
  });

  it('labels the budget track with its own window', () => {
    expect(describeBudgetLabel(s.budget!, NOW)).toBe('Tetto mensile · agosto');
    expect(plain(describeBudgetUsed(s.budget!))).toBe('260 € su 400 €');
    const captions = describeBudgetCaptions(s.budget!);
    expect(plain(captions.left)).toBe('impegnato, al 65%');
    expect(plain(captions.right)).toBe('│ oggi, il 71% del mese');
    const annual = summarizeCenter(center({ budgetAmount: 6000, budgetPeriod: 'annual' }), AUTO_ROWS, NOW).budget!;
    expect(describeBudgetLabel(annual, NOW)).toBe('Tetto annuale · 2026');
    expect(plain(describeBudgetCaptions(annual).right)).toBe('│ oggi, il 64% dell’anno');
  });

  it('reads the three KPIs with their captions', () => {
    // The figure is what is BOOKED in the window; the calendar is the caption's. The end is a SUM: no «~».
    expect(plain(describeMonthKpi(s, NOW).value)).toBe('210 €');
    expect(plain(describeMonthKpi(s, NOW).caption)).toBe('con il calendario chiude a 260 €');
    expect(describeMonthKpi(s, NOW).tone).toBe('neutral');
    const atRisk = summarizeCenter(center({ budgetAmount: 250, budgetPeriod: 'monthly' }), AUTO_ROWS, NOW);
    expect(describeMonthKpi(atRisk, NOW).tone).toBe('negative');
    expect(plain(describeMonthKpi(atRisk, NOW).caption)).toBe('con il calendario chiude a 260 €, 10 € oltre');
    expect(plain(describeYearKpi(s).value)).toBe('1.860 €');
    expect(plain(describeYearKpi(s).caption)).toBe('con il calendario chiude a 1.910 €');
    // Nothing in the calendar: the cell still carries its figure, and says it is the spent part.
    const bare = summarizeCenter(center(), AUTO_ROWS.filter((row) => !row.isInstallment), NOW);
    expect(describeMonthKpi(bare, NOW)).toEqual({ value: euroNbsp(210), caption: [{ text: 'speso finora' }], tone: 'neutral' });
    expect(plain(describeYearKpi(bare).caption)).toBe('speso finora');
    expect(plain(describeAverageKpi(s).value)).toBe('124 €');
    expect(describeAverageKpi(s).caption).toEqual([{ text: 'media su ' }, { text: '42', mono: true }, { text: ' mesi' }]);
    const dormant = summarizeCenter(center({ name: 'Bici' }), BICI_ROWS, NOW);
    expect(describeMonthKpi(dormant, NOW)).toEqual({ value: '—', caption: [{ text: 'nessuna spesa ad agosto' }], tone: 'muted' });
    expect(plain(describeYearKpi(dormant).value)).toBe('300 €');
  });

  it('reads the category and subcategory tiles', () => {
    const booked = AUTO_ROWS.slice(0, 7);
    expect(plain(describeCategorie(buildCategoryComposition(booked)))).toBe('Assicurazione è il 50% del costo; 3 categorie.');
    const subs = buildSubCategoryComposition(booked);
    expect(plain(describeSottocategorie(subs, new Set(), 5200))).toBe('3 sottocategorie; RCA pesa il 50%.');
    expect(plain(describeSottocategorie(subs, new Set(['s2']), 2580))).toBe('Al netto di RCA, 2.580 €: Benzina pesa il 60%.');
    expect(plain(describeSottocategorie(subs, new Set(['s2', 's3']), 1550))).toBe('Al netto di 2 voci, 1.550 €: Benzina pesa il 100%.');
    expect(describeSottocategorieAside(0)).toBeNull();
    expect(plain(describeSottocategorieAside(2)!)).toBe('2 escluse');
  });

  it('reads the lifecycle tile', () => {
    expect(plain(describeCiclo(s))).toBe('Attivo: l’ultima spesa è di 4 giorni fa.');
    expect(describeCicloAside(s)).toBe('attivo');
    expect(plain(describeCicloFooter(s))).toBe('Fermo dopo 90 giorni senza spese. Archiviarlo lo toglie dal totale; eliminarlo scollega i suoi movimenti, che restano in Cashflow.');
    const dormant = summarizeCenter(center({ name: 'Bici' }), BICI_ROWS, NOW);
    expect(plain(describeCiclo(dormant))).toBe('Fermo da 120 giorni: ultima spesa il 24/04/2026.');
    expect(describeCicloAside(dormant)).toBe('fermo');
    const archived = summarizeCenter(center({ archivedAt: day('2025-01-10') }), CASA_ROWS, NOW);
    expect(plain(describeCiclo(archived))).toBe('Archiviato il 10/01/2025.');
    expect(describeCicloAside(archived)).toBe('archiviato');
    const today = summarizeCenter(center(), [expense({ date: day('2026-08-22'), amount: -10 })], NOW);
    expect(plain(describeCiclo(today))).toBe('Attivo: l’ultima spesa è di oggi.');
  });

  it('reads the movements tile with the largest row and the scheduled ones', () => {
    expect(plain(describeMovimenti(s))).toBe('7 spese dal 14/03/2023 al 18/08/2026; la più grande è Assicurazione · RCA (2.000 €) del 01/06/2024, e 1 è in calendario (50 €).');
    expect(plain(describeMovimentiAside(s))).toBe('8 voci');
    const casa = summarizeCenter(center(), CASA_ROWS, NOW);
    expect(plain(describeMovimenti(casa))).toBe('2 spese dal 10/06/2024 al 10/06/2026; la più grande è Carburante · Benzina (2.650 €) del 10/06/2026.');
    expect(plain(describeMovimenti(casa, 1))).toMatch(/del 10\/06\/2026\. Con 1 entrata\.$/);
  });
});

// ─── The form ─────────────────────────────────────────────────────────────────

describe('the create/edit form', () => {
  it('teaches where an expense is linked on the reading of a NEW center, not of an edit', () => {
    const create = describeCostCenterDialogCopy(false);
    expect(plain(create.idle)).toBe(
      'Un centro misura il costo di sempre di un progetto, senza periodo. Le spese si collegano poi una a una dal loro form: campo «Centro di Costo», sotto «Impostazioni avanzate».',
    );
    expect(plain(describeCostCenterDialogCopy(true).idle)).not.toContain('Impostazioni avanzate');
    expect(create.submitting).toBe('Salvataggio in corso…');
  });

  it('names a swatch by its position and by who already wears it', () => {
    expect(describeColorSwatch(0, 8, [], false)).toBe('Colore 1 di 8');
    expect(describeColorSwatch(0, 8, ['Dacia Jogger'], true)).toBe('Colore 1 di 8, in uso da Dacia Jogger (selezionato)');
    expect(describeColorSwatch(2, 8, ['A', 'B'], false)).toBe('Colore 3 di 8, in uso da A e B');
  });

  it('says what a shared colour costs, and nothing when it is free', () => {
    expect(describeColorClash([])).toBeNull();
    expect(describeColorClash(['Dacia Jogger'])).toBe('È già il colore di Dacia Jogger: nei grafici i due centri non si distinguono.');
    expect(describeColorClash(['A', 'B'])).toBe('È già il colore di A e B: nei grafici questi centri non si distinguono.');
  });

  it('promises no notification for a ceiling: it is read on the page', () => {
    expect(describeCeilingHint('monthly')).toContain('tetto mensile');
    expect(describeCeilingHint('annual')).toContain('tetto annuale');
    expect(describeCeilingHint('annual')).not.toMatch(/ricever|avviso/);
  });
});

// ─── Linking many expenses at once ────────────────────────────────────────────

describe('«Collega voci…»', () => {
  it('counts what the confirm writes and names what it MOVES, before the button is pressed', () => {
    expect(plain(describeLinkSelection({ rowCount: 0, total: 0, income: 0, moves: [] }, 'Dacia Jogger'))).toBe(
      'Nessuna voce selezionata: spunta quelle che appartengono a Dacia Jogger.',
    );
    expect(plain(describeLinkSelection({ rowCount: 1, total: 70, income: 0, moves: [] }, 'Dacia Jogger'))).toBe('1 voce, 70 € di uscite.');
    expect(plain(describeLinkSelection({ rowCount: 3, total: 70, income: 40, moves: [] }, 'Natale'))).toBe('3 voci, 70 € di uscite e 40 € di entrate.');
    expect(plain(describeLinkSelection({ rowCount: 1, total: 0, income: 40, moves: [] }, 'Natale'))).toBe('1 voce, 40 € di entrate.');
    expect(plain(describeLinkSelection({ rowCount: 12, total: 1840, income: 0, moves: [{ centerId: 'v', centerName: 'Vacanze', count: 3 }] }, 'Dacia Jogger'))).toBe(
      '12 voci, 1.840 € di uscite · 3 passano da Vacanze a Dacia Jogger.',
    );
    const two = { rowCount: 5, total: 200, income: 0, moves: [{ centerId: 'v', centerName: 'Vacanze', count: 1 }, { centerId: 'c', centerName: 'Casa', count: 1 }] };
    expect(plain(describeLinkSelection(two, 'Dacia Jogger'))).toBe('5 voci, 200 € di uscite · 2 passano da Vacanze e Casa a Dacia Jogger.');
    expect(plain(describeLinkSelection({ rowCount: 2, total: 50, income: 0, moves: [{ centerId: 'v', centerName: 'Vacanze', count: 1 }] }, 'Dacia Jogger'))).toContain('1 passa da Vacanze');
  });

  it('captions a series as one row that links every occurrence', () => {
    expect(describeLinkSeries({ kind: 'installment', count: 12, scheduledCount: 4 })).toBe('12 rate · 4 in calendario');
    expect(describeLinkSeries({ kind: 'installment', count: 1, scheduledCount: 0 })).toBe('1 rata');
    expect(describeLinkSeries({ kind: 'recurring', count: 24, scheduledCount: 0 })).toBe('serie di 24');
    expect(describeLinkLeaves([{ centerId: 'v', centerName: 'Vacanze', count: 2 }])).toBe('di Vacanze');
  });

  it('tells three kinds of empty list apart', () => {
    expect(describeLinkEmpty({ anyCandidate: false, anyHiddenByOtherCenters: false, filtered: false })).toContain('già tutte in questo centro');
    expect(describeLinkEmpty({ anyCandidate: true, anyHiddenByOtherCenters: true, filtered: true })).toBe('Nessuna voce corrisponde ai filtri.');
    expect(describeLinkEmpty({ anyCandidate: true, anyHiddenByOtherCenters: true, filtered: false })).toContain('«Mostra anche quelle di altri centri»');
  });

  it('words the outcomes, the undo and the unlink', () => {
    expect(describeLinkOutcome(12, 'Dacia Jogger')).toBe('12 voci collegate a Dacia Jogger');
    expect(describeLinkOutcome(1, 'Dacia Jogger')).toBe('1 voce collegata a Dacia Jogger');
    expect(describeUnlinkOutcome(3, 'Ornitorinco')).toBe('3 voci scollegate da Ornitorinco');
    expect(plain(describeLinkUndone(1))).toBe('Annullato: la voce è tornata com’era.');
    expect(plain(describeLinkUndone(6))).toBe('Annullato: 6 voci sono tornate com’erano.');
    expect(UNLINK_CONSEQUENCE).toBe('Scollegando, la voce resta in Cashflow ed esce dal centro.');
    expect(describeUnlinkSeriesReading('installment', 12, 'Dacia Jogger')).toContain('un piano di 12 rate collegate a Dacia Jogger');
    expect(describeUnlinkSeriesReading('recurring', 3, 'Ornitorinco')).toContain('una serie di 3 occorrenze');
  });
});

/**
 * The closed rows' answers of Centri di Costo (2026-10-16), list and detail: what each row says in
 * the landscape index, the segments joined with a space as the index's gap sets them. Falsified on
 * 2026-10-16, one at a time: «never the days» went red with the dormant answer printing
 * `idleDays`; «Senza sottocategoria first says nothing» went red with the `NO_SUBCATEGORY_KEY`
 * guard removed; «an exclusion keeps «2 escluse»» went red with the `excludedKeys.size > 0` guard
 * removed; «a dormant center keeps «fermo»» went red with the lifecycle guard reduced to `!lastDate`.
 */
describe('closed rows answers (Centri di Costo)', () => {
  const answer = (narrative: Narrative | null | undefined) => (narrative ? narrative.map((s) => s.text).join(' ').replace(/ /g, ' ') : null);
  const noon = (iso: string) => new Date(`${iso}T12:00:00`);
  const row = (iso: string, amount: number, extra: Partial<Expense> = {}) => expense({ date: noon(iso), amount: -amount, ...extra });
  const PROGETTI = { categoryId: 'p', categoryName: 'Progetti' };
  const BOLLETTE = { categoryId: 'b', categoryName: 'Bollette' };

  describe('describeCostCenterDetailClosedAnswers', () => {
    const detail = (rows: Expense[], options: { archived?: boolean; excluded?: string[] } = {}) => {
      const summary = summarizeCenter(center({ id: 'fen', name: 'Fenicottero', archivedAt: options.archived ? noon('2026-08-20') : null }), rows, NOW);
      const booked = rows.filter((r) => (r.date as Date).getTime() <= NOW.getTime() + 86_400_000 / 2);
      const subComposition = buildSubCategoryComposition(booked);
      const excludedKeys = new Set(options.excluded ?? []);
      const netSubTotal = subComposition.filter((s) => !excludedKeys.has(s.key)).reduce((sum, s) => sum + s.total, 0);
      return describeCostCenterDetailClosedAnswers({ center: summary, composition: buildCategoryComposition(booked), subComposition, excludedKeys, netSubTotal });
    };
    const ROWS = [
      row('2026-08-11', 600, { ...PROGETTI, subCategoryId: 'cem', subCategoryName: 'Cemento' }),
      row('2026-07-20', 200, { ...PROGETTI, subCategoryId: 'leg', subCategoryName: 'Legno' }),
      row('2026-07-05', 300, { ...BOLLETTE, subCategoryId: 'luce', subCategoryName: 'Luce' }),
    ];

    it('should answer Per categoria with the first category and its share', () => {
      expect(answer(detail(ROWS)[COST_CENTER_SECTION_IDS.centroCategorie])).toBe('Progetti 73%');
      expect(detail(ROWS.slice(0, 2))[COST_CENTER_SECTION_IDS.centroCategorie]).toBeNull();
    });

    it('should answer Ciclo di vita, while active, with when the last expense was', () => {
      expect(answer(detail(ROWS)[COST_CENTER_SECTION_IDS.centroCiclo])).toBe('ultima 11 giorni fa');
      expect(answer(detail([row('2026-08-22', 10)])[COST_CENTER_SECTION_IDS.centroCiclo])).toBe('ultima spesa oggi');
      expect(answer(detail([row('2026-08-21', 10)])[COST_CENTER_SECTION_IDS.centroCiclo])).toBe('ultima spesa ieri');
    });

    it('should keep «fermo» and «archiviato»: the verdict prints their days and date', () => {
      expect(detail([row('2026-02-10', 270)])[COST_CENTER_SECTION_IDS.centroCiclo]).toBeNull();
      expect(detail([])[COST_CENTER_SECTION_IDS.centroCiclo]).toBeNull();
      expect(detail(ROWS, { archived: true })[COST_CENTER_SECTION_IDS.centroCiclo]).toBeNull();
    });

    it('should answer Per sottocategoria with the first subcategory and its share of the total', () => {
      expect(answer(detail(ROWS)[COST_CENTER_SECTION_IDS.centroSottocategorie])).toBe('Cemento 55%');
    });

    it('should keep the scope with one slice, «Senza sottocategoria» first, or an exclusion on', () => {
      expect(detail(ROWS.slice(0, 1))[COST_CENTER_SECTION_IDS.centroSottocategorie]).toBeNull();
      const unnamed = [row('2026-08-11', 600, { ...PROGETTI, subCategoryId: undefined, subCategoryName: undefined }), ROWS[2]];
      expect(detail(unnamed)[COST_CENTER_SECTION_IDS.centroSottocategorie]).toBeNull();
      expect(detail(ROWS, { excluded: ['luce'] })[COST_CENTER_SECTION_IDS.centroSottocategorie]).toBeNull();
    });

    it('should leave Movimenti collegati its count (null)', () => {
      expect(detail(ROWS)[COST_CENTER_SECTION_IDS.centroMovimenti]).toBeNull();
    });

    it('should fit 22 visible characters on round figures', () => {
      for (const narrative of Object.values(detail(ROWS))) {
        if (narrative) expect(answer(narrative)!.length).toBeLessThanOrEqual(22);
      }
    });
  });
});
