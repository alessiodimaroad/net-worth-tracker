/**
 * Tests for lib/utils/settingsNarrative.ts — the reading line of every Impostazioni tile.
 * The page has no verdict (it is a form), but every tile states its group's current state in
 * ONE rule-generated sentence; each phrasing is pinned here. Pure; chartService's Firebase
 * chain is mocked exactly like __tests__/budgetNarrative.test.ts does. Expectations are
 * written the way the screen prints them (nbsp flattened, four-digit amounts ungrouped).
 */

import { describe, expect, it, vi } from 'vitest';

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

import { narrativeToText, type Narrative } from '@/lib/utils/narrative';
import {
  describeHedgeReading,
  describeMonteCarloCorrelations,
  describeStrategiaTargets,
  describeAppearance,
  describeTopBand,
  describeCosts,
  describeDefaultAccounts,
  describeDividendCategory,
  describeExpenseCategories,
  describeEmails,
  describeFamily,
  describeFunctions,
  describeIncomeHistory,
  buildIdealAllocationInput,
  describeIdealAllocation,
  describeIdealComposition,
  describeImport,
  describePerformanceBase,
  describeSharing,
  describeTargetProblem,
  describeTransferFeeCategory,
  describeSpendingRolesSetting,
  describeUnsavedChanges,
  summarizeExpenseCategories,
  describeMonteCarloMarket,
} from '@/lib/utils/settingsNarrative';

const plain = (n: Narrative | null) => (n ? narrativeToText(n).replace(/ /g, ' ') : null);

// ─── Investimenti, Cashflow, Account, Funzioni ───────────────────────────────────────────────────────────

describe('describeUnsavedChanges', () => {
  it('says nothing when every tab is saved', () => {
    expect(describeUnsavedChanges([])).toBeNull();
  });

  it('names the one tab with pending edits', () => {
    expect(describeUnsavedChanges(['Allocazione'])).toBe('Modifiche non salvate in Allocazione');
  });

  it('joins several tabs the Italian way, in the order it is handed', () => {
    expect(describeUnsavedChanges(['Allocazione', 'Preferenze', 'Dividendi'])).toBe(
      'Modifiche non salvate in Allocazione, Preferenze e Dividendi'
    );
  });
});

describe('describePerformanceBase', () => {
  it('reads the managed base with a start month', () => {
    expect(
      plain(
        describePerformanceBase({
          includesPensionFunds: false,
          includesExcludedAssets: false,
          pensionReturnStartMonth: '2025-11',
        })
      )
    ).toBe(
      'Base gestita: fondi pensione e asset esclusi restano fuori; il rendimento del fondo si misura da novembre 2025.'
    );
  });

  it('adds the liquidity clause when the cash accounts are out of the base', () => {
    expect(
      plain(
        describePerformanceBase({
          includesPensionFunds: false,
          includesExcludedAssets: false,
          excludesCash: true,
          pensionReturnStartMonth: '2025-11',
        })
      )
    ).toBe(
      'Base gestita: fondi pensione e asset esclusi restano fuori; la liquidità resta fuori e gli acquisti pagati dai conti sono flussi misurati, non rendimento; il rendimento del fondo si misura da novembre 2025.'
    );
  });

  it('reads the first-contribution fallback when no month is set', () => {
    expect(
      plain(
        describePerformanceBase({
          includesPensionFunds: false,
          includesExcludedAssets: false,
          pensionReturnStartMonth: '',
        })
      )
    ).toBe(
      'Base gestita: fondi pensione e asset esclusi restano fuori; il rendimento del fondo si misura dal primo versamento registrato.'
    );
  });

  it('names the widened base per toggle', () => {
    expect(
      plain(
        describePerformanceBase({
          includesPensionFunds: true,
          includesExcludedAssets: false,
          pensionReturnStartMonth: '',
        })
      )
    ).toContain('Base allargata ai fondi pensione dal mese tracciato (i versamenti sono flussi, non rendimento)');
    expect(
      plain(
        describePerformanceBase({
          includesPensionFunds: false,
          includesExcludedAssets: true,
          pensionReturnStartMonth: '',
        })
      )
    ).toContain('Base allargata agli asset esclusi');
    expect(
      plain(
        describePerformanceBase({
          includesPensionFunds: true,
          includesExcludedAssets: true,
          pensionReturnStartMonth: '',
        })
      )
    ).toContain('Base completa');
  });
});

describe('describeCosts', () => {
  it('reads the active duty with the checking subcategory threshold', () => {
    expect(
      plain(
        describeCosts({ stampDutyEnabled: true, stampDutyRate: 0.2, checkingAccountSubCategory: 'Conto Corrente' })
      )
    ).toBe(
      "Bollo allo 0,2% attivo: entra nel costo annuo del portafoglio; per i conti in Conto Corrente è fisso, 34,20 € l'anno solo oltre 5.000 €."
    );
  });

  it('says the threshold does not apply without a subcategory', () => {
    expect(
      plain(describeCosts({ stampDutyEnabled: true, stampDutyRate: 0.2, checkingAccountSubCategory: '__none__' }))
    ).toBe(
      'Bollo allo 0,2% attivo: entra nel costo annuo del portafoglio; senza la sottocategoria dei conti correnti, la soglia dei 5.000 € e il bollo fisso non si applicano.'
    );
  });

  it('reads the disabled state plainly', () => {
    expect(
      plain(describeCosts({ stampDutyEnabled: false, stampDutyRate: 0.2, checkingAccountSubCategory: '__none__' }))
    ).toBe('Imposta di bollo spenta: non entra nel costo annuo del portafoglio.');
  });
});

describe('describeIncomeHistory', () => {
  it('names up to two labor categories and the history floor', () => {
    expect(plain(describeIncomeHistory({ laborCategoryNames: ['Stipendio', 'Freelance'], historyStartYear: 2023 }))).toBe(
      'Stipendio e Freelance contano come reddito da lavoro; lo storico parte dal 2023.'
    );
    expect(plain(describeIncomeHistory({ laborCategoryNames: ['Stipendio'], historyStartYear: 2025 }))).toBe(
      'Stipendio conta come reddito da lavoro; lo storico parte dal 2025.'
    );
  });

  it('counts the overflow past two names', () => {
    expect(plain(describeIncomeHistory({ laborCategoryNames: ['Stipendio', 'Freelance', 'Bonus'], historyStartYear: 2025 }))).toBe(
      'Stipendio, Freelance e 1 altra contano come reddito da lavoro; lo storico parte dal 2025.'
    );
  });

  it('reads the empty labor selection', () => {
    expect(plain(describeIncomeHistory({ laborCategoryNames: [], historyStartYear: 2025 }))).toBe(
      'Nessuna categoria conta come reddito da lavoro; lo storico parte dal 2025.'
    );
  });

  it('does not read a failed category fetch as «no labor category»', () => {
    expect(plain(describeIncomeHistory({ laborCategoryNames: [], historyStartYear: 2025, categoriesUnread: true }))).toBe(
      'Le categorie non sono state lette: il reddito da lavoro scelto non si può mostrare; lo storico parte dal 2025.'
    );
  });
});

describe('describeFunctions', () => {
  const NONE = { goalBasedInvesting: false, costCenters: false, expenseSplit: false, spendingRoles: false, familyMemberCount: 0 };

  it('says nothing is on', () => {
    expect(plain(describeFunctions(NONE))).toBe('Nessuna funzione accesa: restano le pagine di base.');
  });

  it('names what is on and what is off', () => {
    expect(plain(describeFunctions({ ...NONE, costCenters: true, spendingRoles: true }))).toBe(
      'Accese: 2 su 4 (Centri di Costo e Ruoli 50/30/20); spente: Traguardi di investimento e Divisione delle spese.'
    );
  });

  it('drops the «spente» clause when all four are on', () => {
    expect(
      plain(describeFunctions({ goalBasedInvesting: true, costCenters: true, expenseSplit: true, spendingRoles: true, familyMemberCount: 2 }))
    ).toBe('Accese: 4 su 4 (Traguardi di investimento, Centri di Costo, Divisione delle spese e Ruoli 50/30/20).');
  });

  // The switch can be on with the household half-configured, and the reading has to say which
  // input is missing instead of promising a division that cannot happen.
  it('names the missing input when the Divisione is on without two people', () => {
    expect(plain(describeFunctions({ ...NONE, expenseSplit: true, familyMemberCount: 1 }))).toContain(
      "La Divisione è accesa, ma in Famiglia c'è una persona sola: servono almeno due."
    );
    expect(plain(describeFunctions({ ...NONE, expenseSplit: true, familyMemberCount: 0 }))).toContain(
      'La Divisione è accesa, ma senza nessuno in Famiglia non riparte nulla.'
    );
    expect(plain(describeFunctions({ ...NONE, expenseSplit: true, familyMemberCount: 2 }))).not.toContain('Famiglia');
  });
});

describe('describeFamily', () => {
  it('reads each member with their RAL', () => {
    expect(
      plain(
        describeFamily({
          members: [
            { name: 'Mario', grossAnnualIncome: 35000 },
            { name: 'Anna', grossAnnualIncome: 28000 },
          ],
        })
      )
    ).toBe('Il beneficio fiscale di Previdenza si calcola per persona: Mario (RAL 35.000 €) e Anna (RAL 28.000 €).');
  });

  it('says when a member has no RAL', () => {
    expect(plain(describeFamily({ members: [{ name: 'Anna' }] }))).toBe(
      'Il beneficio fiscale di Previdenza si calcola per persona: Anna (senza RAL).'
    );
  });

  it('states the empty state and its consequence', () => {
    expect(plain(describeFamily({ members: [] }))).toBe(
      'Nessun membro: i fondi pensione restano in Previdenza senza il calcolo del beneficio fiscale.'
    );
  });
});

describe('describeEmails', () => {
  it('lists the active reports and the recipients', () => {
    expect(
      plain(
        describeEmails({
          monthly: true,
          quarterly: false,
          semiAnnual: false,
          yearly: false,
          weeklyBudget: true,
          recipientCount: 2,
        })
      )
    ).toBe('Report mensile e budget settimanale attivi, verso 2 destinatari.');
  });

  it('uses the singular for one report and one recipient', () => {
    expect(
      plain(
        describeEmails({
          monthly: true,
          quarterly: false,
          semiAnnual: false,
          yearly: false,
          weeklyBudget: false,
          recipientCount: 1,
        })
      )
    ).toBe('Report mensile attivo, verso 1 destinatario.');
  });

  it('flags active reports with no recipients', () => {
    expect(
      plain(
        describeEmails({
          monthly: true,
          quarterly: true,
          semiAnnual: false,
          yearly: false,
          weeklyBudget: false,
          recipientCount: 0,
        })
      )
    ).toBe('Report mensile e trimestrale attivi, ma senza destinatari: aggiungi un indirizzo o non parte nulla.');
  });

  it('states the all-off state', () => {
    expect(
      plain(
        describeEmails({
          monthly: false,
          quarterly: false,
          semiAnnual: false,
          yearly: false,
          weeklyBudget: false,
          recipientCount: 2,
        })
      )
    ).toBe('Nessun report attivo: nessuna email in partenza.');
  });
});

// ─── Allocazione ──────────────────────────────────────────────────────────────

describe('describeStrategiaTargets (RU8, D-ST4)', () => {
  const base = { classesWithTarget: 3, classCount: 8, total: 100, cashFixedAmount: null, formula: {}, goalCount: 0, problem: null };

  it('reads the manual targets, with or without leverage and fixed cash', () => {
    expect(plain(describeStrategiaTargets({ ...base, source: 'manual' }))).toBe('A mano: 3 classi su 8, totale 100%, senza leva.');
    // 110 / 100 = 1,10×.
    expect(plain(describeStrategiaTargets({ ...base, source: 'manual', total: 110 }))).toBe('A mano: 3 classi su 8, totale 110%, leva 1,10×.');
    expect(plain(describeStrategiaTargets({ ...base, source: 'manual', cashFixedAmount: 5000 }))).toContain('la liquidità fissa (5.000 €) resta fuori');
  });

  it('reads the formula with its inputs, and names the missing age', () => {
    expect(plain(describeStrategiaTargets({ ...base, source: 'formula', formula: { userAge: 40, riskFreeRate: 3, equityPct: 70 } }))).toBe(
      'Formula per età: con 40 anni e 3% le Azioni sono al 70%, le Obbligazioni prendono il resto.'
    );
    expect(plain(describeStrategiaTargets({ ...base, source: 'formula', formula: { riskFreeRate: 3 } }))).toContain("manca l'età");
  });

  it('reads the goals, and says when none weighs yet', () => {
    expect(plain(describeStrategiaTargets({ ...base, source: 'goals', goalCount: 2 }))).toBe('Dai traguardi: 2 traguardi attivi decidono le classi.');
    expect(plain(describeStrategiaTargets({ ...base, source: 'goals', goalCount: 1 }))).toBe('Dai traguardi: 1 traguardo attivo decide le classi.');
    expect(plain(describeStrategiaTargets({ ...base, source: 'goals' }))).toContain('valgono i target a mano');
  });

  it('a broken rule wins, with where «Salva i target» takes the reader', () => {
    const reading = plain(describeStrategiaTargets({ ...base, source: 'manual', total: 90, problem: { kind: 'total-below-100', total: 90 } }));
    expect(reading).toBe('Le classi sommano 90%: mancano 10 punti al 100%. «Salva i target» ti porta lì e non scrive nulla finché non è corretto.');
  });
});

describe('describeTargetProblem', () => {
  it('reads a total below 100 with the missing points', () => {
    expect(plain(describeTargetProblem({ kind: 'total-below-100', total: 90 }))).toBe(
      'Le classi sommano 90%: mancano 10 punti al 100%.'
    );
  });

  it('names the class of a duplicated subcategory', () => {
    expect(
      plain(describeTargetProblem({ kind: 'sub-name-duplicate', assetClass: 'bonds', subIndex: 1, name: 'Governativi' }))
    ).toBe('Due sottocategorie di Obbligazioni si chiamano «Governativi»: i nomi devono essere diversi.');
  });

  it('speaks Italian for every specific-asset rule the service used to print in English', () => {
    const where = { assetClass: 'equity' as const, subIndex: 0, subName: 'ETF' };
    expect(plain(describeTargetProblem({ kind: 'specific-empty', ...where }))).toBe(
      '«ETF» (Azioni) traccia asset specifici ma non ne ha nessuno: aggiungine uno o spegni il tracciamento.'
    );
    expect(plain(describeTargetProblem({ kind: 'specific-name-missing', ...where, assetIndex: 1 }))).toBe(
      'Un asset specifico di «ETF» (Azioni) non ha nome.'
    );
    expect(plain(describeTargetProblem({ kind: 'specific-out-of-range', ...where, assetIndex: 0 }))).toBe(
      "Un asset specifico di «ETF» (Azioni) è fuori dall'intervallo 0–100%."
    );
    expect(plain(describeTargetProblem({ kind: 'specific-name-duplicate', ...where, assetIndex: 1, name: 'VWCE' }))).toBe(
      'Due asset specifici di «ETF» (Azioni) si chiamano «VWCE».'
    );
    expect(plain(describeTargetProblem({ kind: 'specific-total', ...where, total: 99.5 }))).toBe(
      'Gli asset specifici di «ETF» (Azioni) sommano 99,5% invece del 100%.'
    );
  });
});

describe('describeIdealAllocation', () => {
  it('states the off state without touching the PAC', () => {
    expect(
      plain(
        describeIdealAllocation({
          enabled: false,
          classPriority: 'essential',
          leveragePriority: 'high',
          targetLeverageRatio: 1,
          factorObjectives: [],
          geography: null,
        })
      )
    ).toBe('Spenta: nel portafoglio modello e nel PAC i pesi si inseriscono solo a mano.');
  });

  it('names the only active objective when just the classes are on', () => {
    expect(
      plain(
        describeIdealAllocation({
          enabled: true,
          classPriority: 'essential',
          leveragePriority: 'off',
          targetLeverageRatio: 1,
          factorObjectives: [],
          geography: null,
        })
      )
    ).toBe('Il portafoglio modello e il PAC possono proporre i pesi da 1 criterio: classi (essenziale).');
  });

  it('lists all four objectives with their priorities', () => {
    expect(
      plain(
        describeIdealAllocation({
          enabled: true,
          classPriority: 'essential',
          leveragePriority: 'high',
          targetLeverageRatio: 1.23,
          factorObjectives: [{ classLabel: 'Azioni (Equity)', priority: 'high' }],
          geography: { referenceIndexLabel: 'FTSE All-World', priority: 'medium' },
        })
      )
    ).toBe(
      'Il portafoglio modello e il PAC possono proporre i pesi da 4 criteri: classi (essenziale), leva 1,23× (alta), secondo livello di Azioni (Equity) (alta), geografia come FTSE All-World (media).'
    );
  });
});

describe('buildIdealAllocationInput', () => {
  const saved = {
    enabled: true,
    classPriority: 'essential' as const,
    leveragePriority: 'high' as const,
    factorObjectives: [{ assetClass: 'equity' as const, priority: 'high' as const }],
    geography: { enabled: true, referenceIndexId: 'wt-global-efficient-core', priority: 'medium' as const },
    instrumentLimits: [],
    groupLimits: [],
  };

  it('names the geography reference by its curated label, never its id (2026-09-25: Allocazione printed the id)', () => {
    const input = buildIdealAllocationInput(saved, 1.3);

    expect(input.geography?.referenceIndexLabel).toBe('WisdomTree Global Efficient Core — azionario');
  });

  it('falls back to the id for a reference the curated table does not know', () => {
    const input = buildIdealAllocationInput({ ...saved, geography: { ...saved.geography, referenceIndexId: 'ornitorinco-index' } }, 1.3);

    expect(input.geography?.referenceIndexLabel).toBe('ornitorinco-index');
  });

  it('drops a geography objective that is saved but off, and labels the classes in Italian', () => {
    const input = buildIdealAllocationInput({ ...saved, geography: { ...saved.geography, enabled: false } }, 1.3);

    expect(input.geography).toBeNull();
    expect(input.factorObjectives).toEqual([{ classLabel: 'Azioni', priority: 'high' }]);
    expect(input.targetLeverageRatio).toBe(1.3);
  });
});

describe('describeIdealComposition', () => {
  it('reads the objectives as the portfolio they describe, not as what the PAC can do', () => {
    expect(
      plain(
        describeIdealComposition({
          enabled: true,
          classPriority: 'essential',
          leveragePriority: 'high',
          targetLeverageRatio: 1.3,
          factorObjectives: [{ classLabel: 'Azioni', priority: 'high' }],
          geography: { referenceIndexLabel: 'FTSE All-World', priority: 'medium' },
        })
      )
    ).toBe(
      'Il portafoglio che rispetta meglio i tuoi 4 criteri, strumento per strumento: classi (essenziale), leva 1,3× (alta), secondo livello di Azioni (alta), geografia come FTSE All-World (media).'
    );
  });

  it('speaks of ONE objective in the singular', () => {
    expect(
      plain(
        describeIdealComposition({
          enabled: true,
          classPriority: 'low',
          leveragePriority: 'off',
          targetLeverageRatio: 1,
          factorObjectives: [],
          geography: null,
        })
      )
    ).toBe('Il portafoglio che rispetta meglio il tuo criterio, strumento per strumento: classi (bassa).');
  });
});

// ─── Spese ────────────────────────────────────────────────────────────────────

describe('describeDefaultAccounts', () => {
  it('reads two different accounts', () => {
    expect(plain(describeDefaultAccounts({ debitName: 'Conto A', creditName: 'Conto B' }))).toBe(
      'Le spese scalano da Conto A, le entrate arrivano su Conto B.'
    );
  });

  it('collapses the same account into one clause', () => {
    expect(plain(describeDefaultAccounts({ debitName: 'Conto BancoPosta', creditName: 'Conto BancoPosta' }))).toBe(
      'Spese ed entrate passano entrambe da Conto BancoPosta.'
    );
  });

  it('names the missing half', () => {
    expect(plain(describeDefaultAccounts({ debitName: 'Conto A' }))).toBe(
      'Le spese scalano da Conto A; nessun conto di accredito predefinito.'
    );
    expect(plain(describeDefaultAccounts({ creditName: 'Conto B' }))).toBe(
      'Le entrate arrivano su Conto B; nessun conto di prelievo predefinito.'
    );
  });

  it('states the empty state', () => {
    expect(plain(describeDefaultAccounts({}))).toBe(
      'Nessun conto predefinito: il modulo delle spese parte senza conto.'
    );
  });
});

describe('summarizeExpenseCategories + describeExpenseCategories', () => {
  it('counts by type and with subcategories', () => {
    const counts = summarizeExpenseCategories([
      { type: 'income', subCategories: [] },
      { type: 'income', subCategories: [{}, {}] },
      { type: 'variable', subCategories: [{}] },
      { type: 'variable', subCategories: [] },
      { type: 'debt', subCategories: [] },
    ]);
    expect(counts).toEqual({ income: 2, variable: 2, debt: 1, withSubcategories: 2 });
  });

  it('reads the counts with singulars where due', () => {
    expect(
      plain(describeExpenseCategories({ income: 4, variable: 9, debt: 1, withSubcategories: 8 }))
    ).toBe('14 categorie: 4 di entrate, 9 di spesa e 1 di debito; 8 con sottocategorie.');
    expect(plain(describeExpenseCategories({ income: 0, variable: 1, debt: 0, withSubcategories: 0 }))).toBe(
      '1 categoria: 1 di spesa.'
    );
  });

  it('states the empty state', () => {
    expect(plain(describeExpenseCategories({ income: 0, variable: 0, debt: 0, withSubcategories: 0 }))).toBe(
      'Nessuna categoria: creane una per dare un nome ai movimenti.'
    );
  });
});

describe('describeImport', () => {
  it('reads the idle promise', () => {
    expect(plain(describeImport({ phase: 'idle' }))).toBe(
      'Carichi un CSV e vedi cosa verrà importato, saltato e creato prima di confermare; ogni import si annulla in un tocco.'
    );
  });

  it('reads the preview counts', () => {
    expect(
      plain(describeImport({ phase: 'preview', fileName: 'movimenti-2023.csv', validCount: 142, skippedCount: 6, newCategoriesCount: 3 }))
    ).toBe('Da movimenti-2023.csv: 142 voci da importare, 6 righe scartate, 3 categorie da creare.');
  });

  it('spells the zeroes out in the preview', () => {
    expect(
      plain(describeImport({ phase: 'preview', fileName: 'due.csv', validCount: 1, skippedCount: 0, newCategoriesCount: 0 }))
    ).toBe('Da due.csv: 1 voce da importare, nessuna riga scartata, nessuna categoria da creare.');
  });

  it('reads the done state with the undo', () => {
    expect(plain(describeImport({ phase: 'done', created: 142 }))).toBe(
      'Importate 142 transazioni: le trovi in Cashflow e Analisi; «Annulla import» le rimuove tutte insieme.'
    );
    expect(plain(describeImport({ phase: 'done', created: 1 }))).toBe(
      'Importata 1 transazione: la trovi in Cashflow e Analisi; «Annulla import» la rimuove.'
    );
  });
});

// ─── Commissioni sui trasferimenti ────────────────────────────────────────────

describe('describeSpendingRolesSetting', () => {
  const ON = { enabled: true };

  it('says what off means, and that the roles already set survive it', () => {
    expect(plain(describeSpendingRolesSetting({ enabled: false, classification: { spending: 4, classified: 0 } }))).toBe(
      'Spenti: il flusso di Analisi si legge solo per tipo di spesa. I ruoli già assegnati restano sulle categorie.'
    );
  });

  it('names how many categories still land in «Da classificare»', () => {
    expect(plain(describeSpendingRolesSetting({ ...ON, classification: { spending: 14, classified: 11 } }))).toBe(
      'Attivi: 11 categorie di spesa su 14 hanno un ruolo; 3 finiscono in «Da classificare».'
    );
    expect(plain(describeSpendingRolesSetting({ ...ON, classification: { spending: 14, classified: 13 } }))).toBe(
      'Attivi: 13 categorie di spesa su 14 hanno un ruolo; 1 finisce in «Da classificare».'
    );
  });

  it('speaks of ONE classified category in the singular', () => {
    expect(plain(describeSpendingRolesSetting({ ...ON, classification: { spending: 3, classified: 1 } }))).toBe(
      'Attivi: 1 categoria di spesa su 3 ha un ruolo; 2 finiscono in «Da classificare».'
    );
  });

  it('reads the fully classified state', () => {
    expect(plain(describeSpendingRolesSetting({ ...ON, classification: { spending: 14, classified: 14 } }))).toBe(
      'Attivi: tutte le 14 categorie di spesa hanno un ruolo.'
    );
    expect(plain(describeSpendingRolesSetting({ ...ON, classification: { spending: 1, classified: 1 } }))).toBe(
      'Attivi: l’unica categoria di spesa ha un ruolo.'
    );
  });

  it('names the missing input when there is nothing to classify', () => {
    expect(plain(describeSpendingRolesSetting({ ...ON, classification: { spending: 0, classified: 0 } }))).toBe(
      'Attivi, ma non c’è ancora nessuna categoria di spesa da classificare.'
    );
  });

  it('does not read a failed category fetch as «nothing to classify»', () => {
    expect(
      plain(describeSpendingRolesSetting({ ...ON, classification: { spending: 0, classified: 0 }, categoriesUnread: true }))
    ).toBe('Attivi; i ruoli delle categorie non sono stati letti.');
  });
});

describe('describeTransferFeeCategory', () => {
  it('says where a typed fee lands, subcategory included, and which account pays it', () => {
    expect(plain(describeTransferFeeCategory({ categoryName: 'Commissioni', subCategoryName: 'Bonifici' }))).toBe(
      'La commissione scritta su una voce diventa una spesa in Commissioni › Bonifici, addebitata sul suo conto alla sua data; su una serie, una per ogni voce.'
    );
  });

  it('says what stalls without a category: the form field stays off', () => {
    expect(plain(describeTransferFeeCategory({}))).toBe('Senza una categoria, il campo «Commissione» del form spesa resta spento.');
  });
});

// ─── Dividendi ────────────────────────────────────────────────────────────────

describe('describeDividendCategory', () => {
  it('names the landing category and subcategory', () => {
    expect(plain(describeDividendCategory({ categoryName: 'Dividendi', subCategoryName: 'ETF' }))).toBe(
      "Ogni incasso registrato diventa un'entrata in Dividendi › ETF, senza doppioni."
    );
  });

  it('works without a subcategory', () => {
    expect(plain(describeDividendCategory({ categoryName: 'Dividendi' }))).toBe(
      "Ogni incasso registrato diventa un'entrata in Dividendi, senza doppioni."
    );
  });

  it('names the default account and says an instrument can override it', () => {
    expect(plain(describeDividendCategory({ categoryName: 'Dividendi', accountName: 'Directa' }))).toBe(
      "Ogni incasso registrato diventa un'entrata in Dividendi, senza doppioni; dal giorno del pagamento accredita Directa, salvo un conto scelto sullo strumento."
    );
  });

  it('states the consequence of no category', () => {
    expect(plain(describeDividendCategory({}))).toBe(
      'Senza una categoria, gli incassi non diventano entrate nel cashflow.'
    );
  });
});

// ─── Condivisione e Aspetto ───────────────────────────────────────────────────

describe('describeSharing', () => {
  it('names the member and what they can do', () => {
    expect(plain(describeSharing({ memberNames: ['Marcella'] }))).toBe(
      'Marcella vede e modifica tutto — spese, asset, dividendi — con le sue credenziali.'
    );
  });

  it('handles more members', () => {
    expect(plain(describeSharing({ memberNames: ['Marcella', 'Luca'] }))).toBe(
      'Marcella e Luca vedono e modificano tutto — spese, asset, dividendi — con le loro credenziali.'
    );
  });

  it('states the empty state', () => {
    expect(plain(describeSharing({ memberNames: [] }))).toBe(
      'Nessun accesso condiviso: il tuo account lo vedi solo tu.'
    );
  });
});

describe('describeAppearance', () => {
  it('says what the mode follows and that the palette is on the account', () => {
    expect(plain(describeAppearance('system', 'Solar Dusk'))).toBe('Il tema segue il dispositivo; Solar Dusk su tutti i dispositivi.');
    expect(plain(describeAppearance('dark', 'Graphite'))).toBe('Sempre scuro su questo dispositivo; Graphite su tutti i dispositivi.');
    expect(plain(describeAppearance('light', 'Graphite'))).toBe('Sempre chiaro su questo dispositivo; Graphite su tutti i dispositivi.');
  });

  it('names the palette alone before hydration resolves the mode', () => {
    expect(plain(describeAppearance(undefined, 'Lime Frost'))).toBe('Lime Frost su tutti i dispositivi.');
  });
});

describe('describeMonteCarloMarket', () => {
  it('reads the defaults with their source and what Oro means', () => {
    expect(plain(describeMonteCarloMarket({ origin: 'default', editedClassCount: 0, dirty: false, goldSubCategory: 'Gold' }))).toBe(
      'Sette classi in euro, in termini reali, valori storici fino al 2025; Obbligazioni e Liquidità dai tassi BCE, Trend e Carry come premio sopra la liquidità. Oro = sottocategoria «Gold».'
    );
  });

  it('counts the edited classes and says when no sub-category is Oro', () => {
    expect(plain(describeMonteCarloMarket({ origin: 'saved', editedClassCount: 3, dirty: false, goldSubCategory: null }))).toBe(
      "Sette classi in euro, in termini reali, modificate in 3 rispetto ai predefiniti. Nessuna sottocategoria dell'oro: tutte le materie prime restano Materie prime."
    );
  });

  it('says now what the conversion did and what to do, until the reader edits it (RQ8)', () => {
    const migrated = { origin: 'migrated' as const, editedClassCount: 2, goldSubCategory: 'Gold', migration: { keptCount: 4, bearBullDropped: true }, legacyInflation: 3.04, inflationKept: true };
    expect(plain(describeMonteCarloMarket({ ...migrated, dirty: false }))).toBe(
      'Le ipotesi salvate nel vecchio formato sono state convertite in termini reali: 3 valori sono tuoi, ricalcolati togliendo l’inflazione del 3,04%; gli altri seguono le stime. L’inflazione attesa resta al 3,04% che avevi scritto. Bear e Bull scritti a mano non servono più: ora si calcolano sul portafoglio. Premi Salva per fissarle. Oro = sottocategoria «Gold».'
    );
    expect(plain(describeMonteCarloMarket({ ...migrated, dirty: true }))).toContain('modificate in 2');
    // Nothing of the reader's kept: the sentence says the estimates apply, and no Bear/Bull line.
    expect(plain(describeMonteCarloMarket({ origin: 'migrated', editedClassCount: 0, dirty: false, goldSubCategory: null, migration: { keptCount: 0, bearBullDropped: false } }))).toContain('nessun valore era tuo, ora valgono le stime');
    // Only the inflation kept.
    const onlyInflation = plain(describeMonteCarloMarket({ origin: 'migrated', editedClassCount: 0, dirty: false, goldSubCategory: null, migration: { keptCount: 1, bearBullDropped: false }, legacyInflation: 2.5, inflationKept: true }));
    expect(onlyInflation).toContain('gli altri valori seguono le stime. L’inflazione attesa resta al 2,5% che avevi scritto.');
    expect(onlyInflation).not.toContain('Bear e Bull');
  });
});

describe('describeMonteCarloCorrelations', () => {
  it('reads the defaults, the edited pairs and a correction', () => {
    expect(narrativeToText(describeMonteCarloCorrelations({ editedPairCount: 0, correctedPairCount: 0 }))).toContain('Valori predefiniti');
    expect(narrativeToText(describeMonteCarloCorrelations({ editedPairCount: 4, correctedPairCount: 0 }))).toContain('Modificate 4 coppie su 21');
    expect(narrativeToText(describeMonteCarloCorrelations({ editedPairCount: 4, correctedPairCount: 3 }))).toContain('ne ha adattate 3');
  });
});

describe('Q4 — copertura del cambio', () => {
  const none = { equity: false, gold: false, trendFollowing: false, carry: false };
  it('says what the switches mean', () => {
    expect(describeHedgeReading(none)).toContain('Nessuna classe coperta: volatilità e correlazioni di chi tiene strumenti in dollari senza copertura.');
    expect(describeHedgeReading({ ...none, trendFollowing: true, carry: true })).toContain('Coperte: Trend, Carry.');
    expect(describeHedgeReading(none)).toContain('Il Base non cambia');
  });
  it('the Correlazioni reading says a custom matrix is not changed by the hedge', () => {
    expect(narrativeToText(describeMonteCarloCorrelations({ editedPairCount: 2, hedgedLabels: ['Trend'], correctedPairCount: 0 }))).toContain('la copertura non le cambia');
    expect(narrativeToText(describeMonteCarloCorrelations({ editedPairCount: 0, hedgedLabels: ['Trend'], correctedPairCount: 0 }))).toContain('Seguono la copertura scelta (Trend)');
    expect(narrativeToText(describeMonteCarloCorrelations({ editedPairCount: 2, correctedPairCount: 0 }))).not.toContain('copertura');
  });
});

describe('describeTopBand', () => {
  it('names the colour, or says the bar is neutral', () => {
    expect(plain(describeTopBand('Blu ghiaccio'))).toBe('La fascia in alto è blu ghiaccio.');
    expect(plain(describeTopBand(null))).toBe('Nessuna fascia: la barra in alto è neutra.');
  });
});
