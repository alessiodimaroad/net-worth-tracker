import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PRINT_COLORS } from '@/lib/constants/printTokens';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));

// Hoisted Resend mock — must use a proper function constructor to allow `new Resend()`
const { resendSendMock } = vi.hoisted(() => ({
  resendSendMock: vi.fn().mockResolvedValue({ data: {}, error: null }),
}));
vi.mock('resend', () => {
  class ResendMock {
    emails = { send: resendSendMock };
  }
  return { Resend: ResendMock };
});

// The comparison and the assistant bundle are real by default; the AI-comment tests replace
// them once with fixtures, so the send path reaches the provider without a full Firestore mock.
vi.mock('@/lib/server/emailPeriodComparison', async () => {
  const actual = await vi.importActual<typeof import('@/lib/server/emailPeriodComparison')>(
    '@/lib/server/emailPeriodComparison'
  );
  return { ...actual, buildPeriodComparison: vi.fn(actual.buildPeriodComparison) };
});
vi.mock('@/lib/services/assistantMonthContextService', async () => {
  const actual = await vi.importActual<typeof import('@/lib/services/assistantMonthContextService')>(
    '@/lib/services/assistantMonthContextService'
  );
  return { ...actual, buildAssistantPeriodRangeContext: vi.fn(actual.buildAssistantPeriodRangeContext) };
});

// The mail transport needs both variables (lib/server/emailTransport.ts, D-CS4): no sender fallback.
beforeEach(() => {
  vi.stubEnv('RESEND_API_KEY', 're_test');
  vi.stubEnv('RESEND_FROM_EMAIL', 'noreply@fenicottero.example');
});

// Per-collection query chains — filled per-test
const collectionMocks: Record<string, unknown> = {};

/** The chainable shape the mocked adminDb query exposes; every node resolves to the same result. */
interface QueryChainMock {
  where: () => QueryChainMock;
  limit: () => { get: () => Promise<unknown> };
  get: () => Promise<unknown>;
}

// Snapshot returned by adminDb.collection('budgets').doc(uid).get() — mock-prefixed
// so it can be referenced inside the hoisted vi.mock factory. Default: no budget doc.
let mockBudgetDoc: { exists: boolean; data?: () => Record<string, unknown> } = { exists: false };

// Build a reusable chainable query builder for the adminDb mock.
// The real service uses: .where().where().where().limit().get() (3 conditions)
// and:                   .where().where().get() (2 conditions for expenses/dividends).
function buildQueryMock(name: string) {
  const terminal = () => ({
    get: vi.fn().mockImplementation(() =>
      Promise.resolve(collectionMocks[name] ?? { empty: true, docs: [] })
    ),
  });
  function chainNode(): QueryChainMock {
    return {
      where: () => chainNode(),
      limit: () => terminal(),
      get: vi.fn().mockImplementation(() =>
        Promise.resolve(collectionMocks[name] ?? { empty: true, docs: [] })
      ),
    };
  }
  return chainNode();
}

vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: (name: string) => ({
      doc: () => ({ get: () => Promise.resolve(mockBudgetDoc) }),
      where: () => buildQueryMock(name),
    }),
  },
  adminAuth: { verifyIdToken: vi.fn() },
}));

// The AI comment reads the memory and builds the bundle before calling the model: both are
// the real functions unless a test answers them itself.
vi.mock('@/lib/server/assistant/store', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/server/assistant/store')>();
  return { ...actual, getAssistantMemoryDocument: vi.fn(actual.getAssistantMemoryDocument) };
});
vi.mock('@/lib/services/assistantMonthContextService', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/services/assistantMonthContextService')>();
  return { ...actual, buildAssistantPeriodRangeContext: vi.fn(actual.buildAssistantPeriodRangeContext) };
});

// The SDK is imported lazily inside the comment generator: one fake client answers on both
// `messages.create` and `beta.messages.create`, so the test reads the response handling, not
// which door the request went through.
const { anthropicCreateMock } = vi.hoisted(() => ({ anthropicCreateMock: vi.fn() }));
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create: anthropicCreateMock };
    beta = { messages: { create: anthropicCreateMock } };
  },
}));

vi.mock('@/lib/utils/dateHelpers', async () => {
  const actual = await vi.importActual<typeof import('@/lib/utils/dateHelpers')>(
    '@/lib/utils/dateHelpers'
  );
  return { ...actual };
});

import {
  buildEmailAiPrompt,
  resolveEmailPeriodRange,
  isLastDayOfMonthItaly,
  isLastDayOfQuarterItaly,
  isLastDayOfHalfYearItaly,
  isLastDayOfYearItaly,
  monthToQuarter,
  monthToSemester,
  getQuarterStartMonth,
  getSemesterStartMonth,
  getPreviousQuarterEnd,
  getPreviousHalfEnd,
  getMostRecentCompletedQuarterEnd,
  getMostRecentCompletedHalfYearEnd,
  getMostRecentCompletedYearEnd,
  aggregateExpenses,
  buildMonthlyEmailData,
  buildPeriodEmailData,
  generateEmailHtml,
  sendMonthlyEmail,
  buildExpenseSplitTile,
  buildAndSendForPeriod,
  type MonthlyEmailData,
} from '@/lib/server/monthlyEmailService';
import { MAX_CATEGORY_DELTAS, buildPeriodComparison, type PeriodComparison } from '@/lib/server/emailPeriodComparison';
import { buildAssistantPeriodRangeContext } from '@/lib/services/assistantMonthContextService';
import type { AssistantMemoryItem, AssistantMonthContextBundle, AssistantPreferences } from '@/types/assistant';
import type { MonthlySnapshot } from '@/types/assets';
import type { EmailInstrumentTrades } from '@/lib/utils/emailPortfolio';
import type { BudgetAlert } from '@/types/budget';

// ─── Shared fixtures ──────────────────────────────────────────────────────────

/** An email's visible text: tags out, no-break spaces flattened — a sentence spans several `<span>`s. */
const textOf = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\u00a0|&nbsp;/g, ' ');

/**
 * The fixture's Driver, when a test does not pass one: measured, its market what the old residual
 * was (Δ − risparmio + tasse), nothing else moving — so a headline test keeps its meaning (F1b).
 */
function residualDriver(data: MonthlyEmailData): MonthlyEmailData['drivers'] {
  const netSavings = data.totalIncome - data.totalExpenses;
  const taxes = Math.max(data.periodSales?.estimatedTax ?? 0, 0);
  return {
    netWorthGrowth: data.netWorthDelta,
    netSavings,
    market: data.netWorthDelta - netSavings + taxes,
    taxes,
    debtRepaid: 0,
    pensionContributions: 0,
    other: 0,
    isMarketMeasured: true,
  };
}

function makeMonthlyData(overrides: Partial<MonthlyEmailData> = {}): MonthlyEmailData {
  const data = makeMonthlyDataWithoutDriver(overrides);
  return 'drivers' in overrides ? data : { ...data, drivers: residualDriver(data) };
}

function makeMonthlyDataWithoutDriver(overrides: Partial<MonthlyEmailData>): MonthlyEmailData {
  return {
    periodType: 'monthly',
    year: 2025,
    month: 3,
    currentNetWorth: 150000,
    previousNetWorth: 145000,
    netWorthDelta: 5000,
    netWorthDeltaPct: 3.45,
    liquidNetWorth: 30000,
    byAssetClass: { equity: 90000, bonds: 40000, cash: 20000 },
    previousByAssetClass: { equity: 85000, bonds: 42000, cash: 18000 },
    totalIncome: 3500,
    totalExpenses: 2000,
    topExpenseCategories: [
      { key: 'cat-alimentari', name: 'Alimentari', amount: 800 },
      { key: 'cat-trasporti', name: 'Trasporti', amount: 600 },
    ],
    allIncomeCategories: [],
    topIndividualExpenses: [],
    topIndividualIncome: [],
    expensesByType: [],
    dividendTotal: 450,
    dividendCount: 3,
    ...overrides,
  };
}

function makePreferences(overrides: Partial<AssistantPreferences> = {}): AssistantPreferences {
  return {
    responseStyle: 'balanced',
    includeMacroContext: false,
    memoryEnabled: false,
    includeDummySnapshots: false,
    ...overrides,
  };
}

/** A bundle shaped like the one the range builder produces for a completed quarter. */
function makeBundle(overrides: Partial<AssistantMonthContextBundle> = {}): AssistantMonthContextBundle {
  return {
    selector: { year: 2026, month: 9 },
    currentSnapshot: {
      userId: 'user-1',
      year: 2026,
      month: 9,
      totalNetWorth: 200000,
      liquidNetWorth: 50000,
      byAssetClass: { equity: 120000, bonds: 60000, cash: 20000 },
      byAsset: [],
    } as unknown as MonthlySnapshot,
    previousSnapshot: null,
    cashflow: {
      totalIncome: 9000,
      totalExpenses: -7000,
      totalDividends: 0,
      netCashFlow: 2000,
      transactionCount: 12,
      expenseTransactionCount: 9,
    },
    netWorth: { start: 188000, end: 200000, delta: 12000, deltaPct: 6.38 },
    allocationChanges: [],
    expensesByCategory: [
      {
        categoryName: 'Casa',
        total: -4000,
        transactionCount: 3,
        subCategories: [{ subCategoryName: 'Affitto', total: -3000, transactionCount: 1 }],
      },
      { categoryName: 'Cibo', total: -3000, transactionCount: 6, subCategories: [] },
    ],
    incomeByCategory: [{ categoryName: 'Stipendio', total: 9000, transactionCount: 3 }],
    expensesByType: [{ type: 'debt', label: 'Debiti', total: -7000 }],
    topIndividualExpenses: [
      { categoryName: 'Casa', subCategoryName: 'Affitto', amount: -1000, date: '2026-07-03' },
    ],
    bySubCategoryAllocation: {},
    targetAllocation: null,
    targetAllocationSource: 'manual',
    goals: null,
    expenseCategories: [{ name: 'Casa', type: 'debt', subCategories: ['Affitto'] }],
    dataQuality: {
      hasSnapshot: true,
      hasPreviousBaseline: true,
      hasCashflowData: true,
      isPartialMonth: false,
      notes: ['Finestra di analisi: Q3 2026 (Luglio-Settembre 2026), 3 mesi.'],
    },
    ...overrides,
  };
}

function makeComparison(overrides: Partial<PeriodComparison> = {}): PeriodComparison {
  return {
    previousEqualsYoy: false,
    vsPrevious: {
      baselineLabel: 'Q2 2026',
      netWorth: { absChange: 12000, pctChange: 6.4, previous: 187500 },
      income: { absChange: 500, pctChange: 5.9, previous: 8475 },
      expenses: { absChange: 300, pctChange: 4.5, previous: 6667 },
      savings: { absChange: 200, pctChange: 11.1, previous: 1802 },
    },
    vsYoy: {
      baselineLabel: 'Q3 2025',
      netWorth: { absChange: 30000, pctChange: 17.6, previous: 170455 },
      income: null,
      expenses: { absChange: -400, pctChange: -5.4, previous: 7407 },
      savings: null,
    },
    categoryDeltas: [
      {
        name: 'Casa',
        current: 4000,
        vsPrevious: { absChange: 200, pctChange: 5.3, previous: 3774 },
        vsYoy: { absChange: 100, pctChange: 2.6, previous: 3846 },
      },
    ],
    droppedCategories: [],
    ...overrides,
  };
}

const BUDGET_ALERT: BudgetAlert = {
  key: 'cat-cibo',
  label: 'Cibo',
  level: 'exceeded',
  period: 'monthly',
  calendarPct: 100,
  aheadOfCalendar: true,
  threshold: 100,
  spent: 620,
  budgetAmount: 500,
  usedRatio: 1.24,
  crossedOn: null,
};

// ─── buildEmailAiPrompt ───────────────────────────────────────────────────────

describe('buildEmailAiPrompt', () => {
  it('carries the exhaustive bundle blocks the in-app assistant gets', () => {
    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData(),
      makeComparison(),
      makeBundle(),
      makePreferences(),
      []
    );

    // Every guardrail in ASSISTANT_SYSTEM_CORE that promises an exhaustive block is only
    // true if these sections are actually in the message.
    expect(userContent).toContain('--- SPESE PER CATEGORIA E SOTTOCATEGORIA');
    expect(userContent).toContain('--- ENTRATE PER CATEGORIA');
    // The allocation blocks are the email's own since F1b (the bundle's four are omitted).
    expect(userContent).toContain('--- COMPOSIZIONE DEL PATRIMONIO A FINE PERIODO');
    expect(userContent).toContain('--- CATEGORIE DI SPESA CONFIGURATE ---');
    expect(userContent).toContain('--- OBIETTIVI DI INVESTIMENTO');
    expect(userContent).toContain('--- NOTE QUALITÀ DATI ---');
    // Sub-category rows travel with their parent category.
    expect(userContent).toContain('Affitto');
  });

  it('labels the data block with the email period, not with the closing month', () => {
    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData({ periodType: 'quarterly', quarter: 3, month: 9, year: 2026 }),
      makeComparison(),
      makeBundle(),
      makePreferences(),
      []
    );

    expect(userContent).toContain('=== DATI FINANZIARI: Q3 2026 ===');
    expect(userContent).not.toContain('=== DATI FINANZIARI: Settembre 2026 ===');
  });

  it('hands the model the Driver as a ledger that adds up, never the residual Δ − risparmio', () => {
    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData({
        drivers: { netWorthGrowth: 5000, netSavings: 1500, market: -1063, taxes: 0, debtRepaid: 0, pensionContributions: 2177, other: 2386, isMarketMeasured: true },
      }),
      makeComparison(),
      makeBundle(),
      makePreferences(),
      []
    );

    expect(userContent).toContain('--- DA COSA VIENE LA VARIAZIONE DEL PATRIMONIO (calcolato, come il Driver dello Storico) ---');
    const flat = userContent.replace(/\u00a0/g, ' ');
    expect(flat).toContain('Mercato: −1.063 €');
    expect(flat).toContain('Versamenti al fondo pensione: +2.177 €');
    expect(flat).toContain('Crescita del patrimonio: +5.000 €');
    expect(userContent).toContain('Il mercato è MISURATO strumento per strumento');
    expect(userContent).not.toContain('EFFETTO MERCATO');
    expect(userContent).not.toContain('Variazione di mercato/valutativa');
  });

  it('says the market is a remainder when the period is not measured per instrument', () => {
    const data = makeMonthlyData();
    const { userContent } = buildEmailAiPrompt(
      { ...data, drivers: { ...data.drivers!, isMarketMeasured: false }, classMoves: null },
      makeComparison(),
      makeBundle(),
      makePreferences(),
      []
    );
    expect(userContent).toContain('Il mercato NON è misurato strumento per strumento');
    expect(userContent).toContain('non attribuire a una classe una variazione di mercato');
  });

  it('says the split is not computable without a starting snapshot', () => {
    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData({ previousNetWorth: 0, drivers: null }),
      makeComparison(),
      makeBundle({ netWorth: { start: null, end: 200000, delta: null, deltaPct: null } }),
      makePreferences(),
      []
    );
    expect(userContent).toMatch(/DA COSA VIENE LA VARIAZIONE[^\n]*\nNon calcolabile/);
  });

  it('omits the bundle’s whole-net-worth allocation blocks and prints the page’s own', () => {
    const { userContent } = buildEmailAiPrompt(makeMonthlyData(), makeComparison(), makeBundle(), makePreferences(), []);
    expect(userContent).not.toContain('--- ALLOCAZIONE CORRENTE (tutte le classi) ---');
    expect(userContent).not.toContain('--- ALLOCAZIONE TARGET vs CORRENTE ---');
    expect(userContent).not.toContain('--- VARIAZIONI ALLOCAZIONE');
    expect(userContent).toContain('--- COMPOSIZIONE DEL PATRIMONIO A FINE PERIODO (patrimonio intero, tutte le classi) ---');
    expect(userContent).toContain('--- ALLOCAZIONE vs TARGET (come la pagina Allocazione) ---');
  });

  it('declares the category-delta cap in the text the model reads', () => {
    const categoryDeltas = Array.from({ length: MAX_CATEGORY_DELTAS }, (_, i) => ({
      name: `Categoria ${i}`,
      current: 100 - i,
      vsPrevious: null,
      vsYoy: null,
    }));
    const topExpenseCategories = Array.from({ length: MAX_CATEGORY_DELTAS + 3 }, (_, i) => ({
      key: `cat-${i}`,
      name: `Categoria ${i}`,
      amount: 100 - i,
    }));

    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData({ topExpenseCategories }),
      makeComparison({ categoryDeltas }),
      makeBundle(),
      makePreferences(),
      []
    );

    expect(userContent).toContain(`--- VARIAZIONE SPESE PER CATEGORIA (le prime ${MAX_CATEGORY_DELTAS}`);
    // The omission is stated, with its size: a silent cap is what this replaces.
    expect(userContent).toContain('3 categorie');
    expect(userContent).toContain('omesse');
  });

  it('does not claim an omission when every category fits under the cap', () => {
    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData({ topExpenseCategories: [{ key: 'cat-casa', name: 'Casa', amount: 4000 }] }),
      makeComparison(),
      makeBundle(),
      makePreferences(),
      []
    );

    expect(userContent).not.toContain('omesse');
  });

  it('includes the budget alerts for a monthly email', () => {
    // A warning row alongside the exceeded one: each says the threshold it crossed, never a forecast.
    const warning: BudgetAlert = {
      key: 'cat-casa',
      label: 'Casa',
      level: 'warning',
      period: 'monthly',
      calendarPct: 100,
      aheadOfCalendar: false,
      threshold: 90,
      spent: 460,
      budgetAmount: 500,
      usedRatio: 0.92,
      crossedOn: null,
    };
    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData({ budgetAlerts: [BUDGET_ALERT, warning] }),
      makeComparison(),
      makeBundle(),
      makePreferences(),
      []
    );

    expect(userContent).toContain('--- AVVISI BUDGET DEL MESE ---');
    expect(userContent).toContain('Cibo');
    expect(userContent).toContain('124%');
    expect(userContent).toContain('budget superato');
    expect(userContent).toContain('soglia 90% superata');
    expect(userContent).not.toContain('sforamento previsto');
  });

  it('omits the budget alerts on a non-monthly period even if some are attached', () => {
    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData({ periodType: 'quarterly', quarter: 3, month: 9, budgetAlerts: [BUDGET_ALERT] }),
      makeComparison(),
      makeBundle(),
      makePreferences(),
      []
    );

    expect(userContent).not.toContain('AVVISI BUDGET');
  });

  it('omits the YoY block when it coincides with the previous period', () => {
    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData({ periodType: 'yearly', month: 12, year: 2025 }),
      makeComparison({ previousEqualsYoy: true }),
      makeBundle(),
      makePreferences(),
      []
    );

    expect(userContent).toContain('--- CONFRONTO COL PERIODO PRECEDENTE');
    expect(userContent).not.toContain("ANNO PRECEDENTE");
  });

  it('renders both comparison axes when they differ', () => {
    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData(),
      makeComparison(),
      makeBundle(),
      makePreferences(),
      []
    );

    expect(userContent).toContain('--- CONFRONTO COL PERIODO PRECEDENTE (Q2 2026) ---');
    expect(userContent).toContain('Q3 2025');
  });

  it('reports the Hall of Fame standing when the period has one', () => {
    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData({
        hallOfFameRank: { rank: 2, total: 14, trend: 'growth', scope: 'month' },
      }),
      makeComparison(),
      makeBundle(),
      makePreferences(),
      []
    );

    expect(userContent).toContain('--- HALL OF FAME ---');
    // The verdict's sentence, and what it is not: a ranking, never a streak (F1b).
    expect(userContent).toContain('È il 2° mese per crescita tra i 14 mesi in crescita registrati.');
    expect(userContent).toContain('non una serie di periodi consecutivi');
  });

  it('says where a Hall of Fame standing falls, so 18th of 19 never reads as a streak', () => {
    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData({ hallOfFameRank: { rank: 18, total: 19, trend: 'growth', scope: 'month' } }),
      makeComparison(),
      makeBundle(),
      makePreferences(),
      []
    );
    expect(userContent).toContain('In altre parole: tra le crescite più deboli.');
  });

  it('prints each comparison from and to, a zero baseline as «nessuna spesa», and the categories gone to zero', () => {
    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData(),
      makeComparison({
        vsPrevious: {
          baselineLabel: 'Q2 2026',
          netWorth: { absChange: 516, pctChange: 0.4, previous: 126655 },
          income: { absChange: 172, pctChange: 8.6, previous: 2014 },
          expenses: { absChange: -319, pctChange: -12.8, previous: 2496 },
          savings: { absChange: 492, pctChange: 101.9, previous: -483 },
        },
        categoryDeltas: [{ name: 'Shopping', current: 864, vsPrevious: { absChange: 864, pctChange: null, previous: 0 }, vsYoy: null }],
        droppedCategories: [{ name: 'Viaggi', previous: 968 }],
      }),
      makeBundle(),
      makePreferences(),
      []
    );
    expect(userContent.replace(/\u00a0/g, ' ')).toContain('Risparmio netto: +492 € (+101,9%), da −483 € a +9 €');
    expect(userContent.replace(/\u00a0/g, ' ')).toContain('vs periodo prec.: +864 €, nessuna spesa nel periodo prec.');
    expect(userContent.replace(/\u00a0/g, ' ')).toContain('Scese a zero (spesa nel periodo prec., nessuna in questo): Viaggi (968 € nel periodo prec.).');
  });

  it('names each traded instrument’s class and gives the period’s totals', () => {
    const trade = (name: string, invested: number, legs: EmailInstrumentTrades['legs'], leverageRatio = 1): EmailInstrumentTrades => ({
      assetId: name, name, buys: 1, sells: 0, boughtQuantity: 1, soldQuantity: 0, invested, proceeds: 0, estimatedTax: null, legs, leverageRatio,
    });
    const { userContent } = buildEmailAiPrompt(
      makeMonthlyData({
        trades: [
          trade('XDEM', 1127, [{ assetClass: 'equity', percentage: 100, subCategory: 'Momentum' }]),
          trade('CL2', 451, [{ assetClass: 'equity', percentage: 100, subCategory: 'Market' }], 2),
          trade('MIX', 300, [{ assetClass: 'equity', percentage: 60 }, { assetClass: 'bonds', percentage: 40 }]),
        ],
      }),
      makeComparison(),
      makeBundle(),
      makePreferences(),
      []
    );
    expect(userContent).toContain('- XDEM (Azioni › Momentum): 1 acquisto');
    expect(userContent).toContain('- CL2 (Azioni › Market, leva 2×): 1 acquisto');
    expect(userContent).toContain('- MIX (Azioni 60% · Obbligazioni 40%): 1 acquisto');
    expect(userContent.replace(/\u00a0/g, ' ')).toContain('Totale del periodo: 1.878 € investiti in 3 acquisti.');
  });

  it('injects memory only when the preference allows it', () => {
    const items: AssistantMemoryItem[] = [
      {
        id: 'm1',
        userId: 'user-1',
        category: 'goal',
        text: 'Vuole comprare casa entro il 2032',
        createdAt: new Date(),
        updatedAt: new Date(),
        status: 'active',
      },
    ];

    const withMemory = buildEmailAiPrompt(
      makeMonthlyData(),
      makeComparison(),
      makeBundle(),
      makePreferences({ memoryEnabled: true }),
      items
    ).userContent;
    const withoutMemory = buildEmailAiPrompt(
      makeMonthlyData(),
      makeComparison(),
      makeBundle(),
      makePreferences({ memoryEnabled: false }),
      items
    ).userContent;

    expect(withMemory).toContain('comprare casa');
    expect(withoutMemory).not.toContain('comprare casa');
  });

  it('scales the word ceiling with the period and states the new patrimony section', () => {
    const cases: Array<[MonthlyEmailData['periodType'], number]> = [
      ['monthly', 500],
      ['quarterly', 650],
      ['semiannual', 650],
      ['yearly', 800],
    ];

    for (const [periodType, words] of cases) {
      const { system } = buildEmailAiPrompt(
        makeMonthlyData({ periodType, month: periodType === 'monthly' ? 3 : 12 }),
        makeComparison(),
        makeBundle(),
        makePreferences(),
        []
      );
      expect(system).toContain(`Massimo ${words} parole.`);
      // The narrative contract (F6b): prose under the model's own headings, the person before the world.
      expect(system).toContain('Niente elenchi puntati o numerati');
      expect(system.indexOf('La vita dietro i numeri')).toBeLessThan(system.indexOf('Il mondo dentro il portafoglio'));
      expect(system.includes('cambia la scala')).toBe(periodType !== 'monthly');
    }
  });

  it('gives the email its own system block, not the Assistant’s', () => {
    const { system } = buildEmailAiPrompt(makeMonthlyData(), makeComparison(), makeBundle(), makePreferences(), []);
    expect(system.startsWith('# Il tuo compito')).toBe(true);
    expect(system).toContain('**TWR (Time-Weighted Return)**');
    expect(system).toContain('non dedurla dal nome o dal ticker');
    expect(system).not.toContain('goal-proposal');
    expect(system).not.toContain('elenchi puntati per le liste');
    expect(system).not.toContain('Ricerca web');
  });

  it('keeps the system block free of per-request data', () => {
    const a = buildEmailAiPrompt(
      makeMonthlyData({ currentNetWorth: 1 }),
      makeComparison(),
      makeBundle(),
      makePreferences({ responseStyle: 'concise' }),
      []
    ).system;
    const b = buildEmailAiPrompt(
      makeMonthlyData({ currentNetWorth: 999999, year: 2019, month: 11 }),
      makeComparison({ previousEqualsYoy: true }),
      makeBundle({ netWorth: { start: null, end: null, delta: null, deltaPct: null } }),
      makePreferences({ responseStyle: 'deep', memoryEnabled: true }),
      []
    ).system;

    // Same period type → byte-identical system, so the prefix never varies per user.
    expect(a).toBe(b);
  });

  // F5 (doc/ai-open-models-wiki.md § 5.4): the Wiki closes both blocks, and is absent without it.
  describe('with the Wiki', () => {
    const wiki = {
      principles: '## Allocazione e leva\n\n- Mai spostare pesi per motivi di mercato, regola del fenicottero.',
      months: [{ month: '2026-09', page: '## Fatti\n\n### Tassi\n\n- Un fatto da ornitorinco. (W39)' }],
      missingMonths: [],
      depth: 'full' as const,
    };
    const prompt = (w: typeof wiki | null) =>
      buildEmailAiPrompt(makeMonthlyData({ month: 9, year: 2026 }), makeComparison(), makeBundle(), makePreferences(), [], w);

    it('puts the rules and the digest at the END of the system block, after the format contract', () => {
      const { system } = prompt(wiki);
      expect(system.startsWith(prompt(null).system)).toBe(true);
      expect(system).toContain("# Contesto macro e principi dell'investitore");
      expect(system).toContain('orientano il GIUDIZIO, non i NUMERI');
      expect(system).toContain('fenicottero');
      expect(system).not.toContain('ornitorinco');
    });

    it('puts the macro AFTER the period data in the user message, never in the data sections', () => {
      const { userContent } = prompt(wiki);
      const macroAt = userContent.indexOf('--- CONTESTO MACRO (newsletter TheBull, settembre 2026) ---');
      expect(macroAt).toBeGreaterThan(userContent.indexOf('=== DATI FINANZIARI'));
      expect(macroAt).toBeGreaterThan(userContent.indexOf('--- CONFRONTO COL PERIODO PRECEDENTE'));
      expect(userContent).toContain('ornitorinco');
      expect(userContent).not.toContain('fenicottero');
    });

    it('without the Wiki promises nothing: no rule, no block — only the conditional line of the contract', () => {
      const { system, userContent } = prompt(null);
      expect(system).not.toContain('PRINCIPI');
      expect(system).not.toContain('# Contesto macro');
      expect(system).toContain('se ricevi il contesto macro');
      expect(userContent).not.toContain('CONTESTO MACRO');
    });
  });

  it('with the 50/30/20 roles reads them on income, Risparmi named, INSTEAD of the types', () => {
    const roles = {
      base: 2441,
      income: 2441,
      rows: [
        { bucket: 'need' as const, label: 'Necessità', amount: 1310, percentage: 54 },
        { bucket: 'want' as const, label: 'Desideri', amount: 740, percentage: 30 },
        { bucket: 'saving' as const, label: 'Risparmi', amount: 391, percentage: 16 },
      ],
      saved: 0,
      surplus: 391,
      deficit: 0,
    };
    const withRoles = buildEmailAiPrompt(makeMonthlyData({ expensesByRole: roles }), makeComparison(), makeBundle(), makePreferences(), []);
    const text = withRoles.userContent.replace(/\u00a0/g, ' ');
    expect(text).toContain('--- 50/30/20 SULLE ENTRATE (come il Flusso di Analisi) ---');
    expect(text).toContain('La regola indica 50% Necessità, 30% Desideri, 20% Risparmi, sulle entrate.');
    expect(text).toContain('Risparmi: 391 € (16%): 0 € di spese classificate come risparmio + 391 € di avanzo');
    expect(text).not.toContain('--- SPESE PER TIPO ---');

    const deficit = buildEmailAiPrompt(
      makeMonthlyData({
        expensesByRole: { base: 2496, income: 2014, rows: [{ bucket: 'need' as const, label: 'Necessità', amount: 2496, percentage: 100 }], saved: 0, surplus: 0, deficit: 482 },
      }),
      makeComparison(),
      makeBundle(),
      makePreferences(),
      []
    ).userContent.replace(/\u00a0/g, ' ');
    expect(deficit).toContain("hanno superato le entrate (2.014 €) di 482 €: quella parte l'ha coperta il patrimonio");
    expect(deficit).toContain('Risparmi: nessuno nel periodo');

    const without = buildEmailAiPrompt(makeMonthlyData({ expensesByRole: null }), makeComparison(), makeBundle(), makePreferences(), []);
    expect(without.userContent).toContain('--- SPESE PER TIPO ---');
    expect(without.userContent).not.toContain('50/30/20');
  });
});

// ─── resolveEmailPeriodRange ──────────────────────────────────────────────────

describe('resolveEmailPeriodRange', () => {
  it('maps each period type onto the months the email figures already cover', () => {
    expect(resolveEmailPeriodRange(makeMonthlyData({ year: 2026, month: 7 }))).toEqual({
      year: 2026,
      startMonth: 7,
      endMonth: 7,
      label: 'Luglio 2026',
    });
    expect(
      resolveEmailPeriodRange(makeMonthlyData({ periodType: 'quarterly', quarter: 3, year: 2026, month: 9 }))
    ).toEqual({ year: 2026, startMonth: 7, endMonth: 9, label: 'Q3 2026' });
    expect(
      resolveEmailPeriodRange(makeMonthlyData({ periodType: 'semiannual', semester: 2, year: 2026, month: 12 }))
    ).toEqual({ year: 2026, startMonth: 7, endMonth: 12, label: '2° Semestre 2026' });
    expect(
      resolveEmailPeriodRange(makeMonthlyData({ periodType: 'yearly', year: 2025, month: 12 }))
    ).toEqual({ year: 2025, startMonth: 1, endMonth: 12, label: 'Anno 2025' });
  });
});

// ─── isLastDayOfMonthItaly ────────────────────────────────────────────────────

describe('isLastDayOfMonthItaly', () => {
  it('returns true on January 31', () => {
    expect(isLastDayOfMonthItaly(new Date('2025-01-31T10:00:00Z'))).toBe(true);
  });

  it('returns false on January 30', () => {
    expect(isLastDayOfMonthItaly(new Date('2025-01-30T10:00:00Z'))).toBe(false);
  });

  it('returns true on December 31', () => {
    expect(isLastDayOfMonthItaly(new Date('2025-12-31T10:00:00Z'))).toBe(true);
  });

  it('returns false on December 30', () => {
    expect(isLastDayOfMonthItaly(new Date('2025-12-30T10:00:00Z'))).toBe(false);
  });

  it('returns true on April 30 (30-day month)', () => {
    expect(isLastDayOfMonthItaly(new Date('2025-04-30T10:00:00Z'))).toBe(true);
  });

  it('returns false on April 29', () => {
    expect(isLastDayOfMonthItaly(new Date('2025-04-29T10:00:00Z'))).toBe(false);
  });

  it('returns true on Feb 28 in non-leap year', () => {
    expect(isLastDayOfMonthItaly(new Date('2025-02-28T10:00:00Z'))).toBe(true);
  });

  it('returns true on Feb 29 in leap year', () => {
    expect(isLastDayOfMonthItaly(new Date('2024-02-29T10:00:00Z'))).toBe(true);
  });

  it('returns false on Feb 28 in leap year', () => {
    expect(isLastDayOfMonthItaly(new Date('2024-02-28T10:00:00Z'))).toBe(false);
  });
});

// ─── isLastDayOfQuarterItaly ──────────────────────────────────────────────────

describe('isLastDayOfQuarterItaly', () => {
  it('returns true on March 31 (end of Q1)', () => {
    expect(isLastDayOfQuarterItaly(new Date('2026-03-31T10:00:00Z'))).toBe(true);
  });

  it('returns false on March 30', () => {
    expect(isLastDayOfQuarterItaly(new Date('2026-03-30T10:00:00Z'))).toBe(false);
  });

  it('returns true on June 30 (end of Q2)', () => {
    expect(isLastDayOfQuarterItaly(new Date('2026-06-30T10:00:00Z'))).toBe(true);
  });

  it('returns true on September 30 (end of Q3)', () => {
    expect(isLastDayOfQuarterItaly(new Date('2026-09-30T10:00:00Z'))).toBe(true);
  });

  it('returns true on December 31 (end of Q4)', () => {
    expect(isLastDayOfQuarterItaly(new Date('2026-12-31T10:00:00Z'))).toBe(true);
  });

  it('returns false on January 31 (last day of month but not quarter)', () => {
    expect(isLastDayOfQuarterItaly(new Date('2026-01-31T10:00:00Z'))).toBe(false);
  });

  it('returns false on February 28', () => {
    expect(isLastDayOfQuarterItaly(new Date('2026-02-28T10:00:00Z'))).toBe(false);
  });
});

// ─── isLastDayOfYearItaly ─────────────────────────────────────────────────────

describe('isLastDayOfYearItaly', () => {
  it('returns true on December 31', () => {
    expect(isLastDayOfYearItaly(new Date('2025-12-31T10:00:00Z'))).toBe(true);
  });

  it('returns false on December 30', () => {
    expect(isLastDayOfYearItaly(new Date('2025-12-30T10:00:00Z'))).toBe(false);
  });

  it('returns false on November 30', () => {
    expect(isLastDayOfYearItaly(new Date('2025-11-30T10:00:00Z'))).toBe(false);
  });

  it('returns false on January 1', () => {
    expect(isLastDayOfYearItaly(new Date('2025-01-01T10:00:00Z'))).toBe(false);
  });
});

// ─── monthToQuarter ───────────────────────────────────────────────────────────

describe('monthToQuarter', () => {
  it.each([
    [1, 1], [2, 1], [3, 1],
    [4, 2], [5, 2], [6, 2],
    [7, 3], [8, 3], [9, 3],
    [10, 4], [11, 4], [12, 4],
  ])('month %i → Q%i', (month, expectedQuarter) => {
    expect(monthToQuarter(month)).toBe(expectedQuarter);
  });
});

// ─── getQuarterStartMonth ─────────────────────────────────────────────────────

describe('getQuarterStartMonth', () => {
  it.each([
    [3, 1], [6, 4], [9, 7], [12, 10],
  ])('end month %i → start month %i', (end, start) => {
    expect(getQuarterStartMonth(end)).toBe(start);
  });
});

// ─── getPreviousQuarterEnd ────────────────────────────────────────────────────

describe('getPreviousQuarterEnd', () => {
  it('Q2 (month 6) → Q1 same year (month 3)', () => {
    expect(getPreviousQuarterEnd(2026, 6)).toEqual({ year: 2026, month: 3 });
  });

  it('Q1 (month 3) → Q4 previous year (month 12)', () => {
    expect(getPreviousQuarterEnd(2026, 3)).toEqual({ year: 2025, month: 12 });
  });

  it('Q4 (month 12) → Q3 same year (month 9)', () => {
    expect(getPreviousQuarterEnd(2026, 12)).toEqual({ year: 2026, month: 9 });
  });
});

// ─── getMostRecentCompletedQuarterEnd ─────────────────────────────────────────

describe('getMostRecentCompletedQuarterEnd', () => {
  it('April 19 2026 → March 2026 (Q1 completed)', () => {
    const result = getMostRecentCompletedQuarterEnd(new Date('2026-04-19T10:00:00Z'));
    expect(result).toEqual({ year: 2026, month: 3 });
  });

  it('January 5 2026 → December 2025 (Q4 previous year)', () => {
    const result = getMostRecentCompletedQuarterEnd(new Date('2026-01-05T10:00:00Z'));
    expect(result).toEqual({ year: 2025, month: 12 });
  });

  it('July 1 2026 → June 2026 (Q2 completed)', () => {
    const result = getMostRecentCompletedQuarterEnd(new Date('2026-07-01T10:00:00Z'));
    expect(result).toEqual({ year: 2026, month: 6 });
  });

  it('October 15 2026 → September 2026 (Q3 completed)', () => {
    const result = getMostRecentCompletedQuarterEnd(new Date('2026-10-15T10:00:00Z'));
    expect(result).toEqual({ year: 2026, month: 9 });
  });
});

// ─── getMostRecentCompletedYearEnd ───────────────────────────────────────────

describe('getMostRecentCompletedYearEnd', () => {
  it('April 19 2026 → December 2025', () => {
    const result = getMostRecentCompletedYearEnd(new Date('2026-04-19T10:00:00Z'));
    expect(result).toEqual({ year: 2025, month: 12 });
  });

  it('January 1 2026 → December 2025', () => {
    const result = getMostRecentCompletedYearEnd(new Date('2026-01-01T10:00:00Z'));
    expect(result).toEqual({ year: 2025, month: 12 });
  });
});

// ─── Semi-annual period helpers ──────────────────────────────────────────────

describe('isLastDayOfHalfYearItaly', () => {
  it('returns true on June 30 (end of H1)', () => {
    expect(isLastDayOfHalfYearItaly(new Date('2026-06-30T10:00:00Z'))).toBe(true);
  });

  it('returns true on December 31 (end of H2)', () => {
    expect(isLastDayOfHalfYearItaly(new Date('2026-12-31T10:00:00Z'))).toBe(true);
  });

  it('returns false on June 29', () => {
    expect(isLastDayOfHalfYearItaly(new Date('2026-06-29T10:00:00Z'))).toBe(false);
  });

  it('returns false on March 31 (quarter end, not half-year end)', () => {
    expect(isLastDayOfHalfYearItaly(new Date('2026-03-31T10:00:00Z'))).toBe(false);
  });

  it('returns false on September 30 (quarter end, not half-year end)', () => {
    expect(isLastDayOfHalfYearItaly(new Date('2026-09-30T10:00:00Z'))).toBe(false);
  });

  it('returns false on July 31 (last day of month but not half-year)', () => {
    expect(isLastDayOfHalfYearItaly(new Date('2026-07-31T10:00:00Z'))).toBe(false);
  });
});

describe('monthToSemester', () => {
  it('maps June (6) to H1', () => {
    expect(monthToSemester(6)).toBe(1);
  });
  it('maps December (12) to H2', () => {
    expect(monthToSemester(12)).toBe(2);
  });
});

describe('getSemesterStartMonth', () => {
  it('H1 (end month 6) starts in January (1)', () => {
    expect(getSemesterStartMonth(6)).toBe(1);
  });
  it('H2 (end month 12) starts in July (7)', () => {
    expect(getSemesterStartMonth(12)).toBe(7);
  });
});

describe('getPreviousHalfEnd', () => {
  it('H1 (June) → H2 of the previous year (December)', () => {
    expect(getPreviousHalfEnd(2026, 6)).toEqual({ year: 2025, month: 12 });
  });
  it('H2 (December) → H1 of the same year (June)', () => {
    expect(getPreviousHalfEnd(2026, 12)).toEqual({ year: 2026, month: 6 });
  });
});

describe('getMostRecentCompletedHalfYearEnd', () => {
  it('July 1 2026 → June 2026 (H1 completed)', () => {
    expect(getMostRecentCompletedHalfYearEnd(new Date('2026-07-01T10:00:00Z'))).toEqual({
      year: 2026,
      month: 6,
    });
  });
  it('February 2 2026 → December 2025 (H2 previous year)', () => {
    expect(getMostRecentCompletedHalfYearEnd(new Date('2026-02-02T10:00:00Z'))).toEqual({
      year: 2025,
      month: 12,
    });
  });
  // Consistent with getMostRecentCompletedQuarterEnd: a period counts as completed once the
  // current Italy time is past midnight of its last day (so on June 30 daytime, H1 is complete).
  it('June 30 2026 daytime → June 2026 (H1 just completed)', () => {
    expect(getMostRecentCompletedHalfYearEnd(new Date('2026-06-30T10:00:00Z'))).toEqual({
      year: 2026,
      month: 6,
    });
  });

  it('June 15 2026 → December 2025 (H1 still in progress)', () => {
    expect(getMostRecentCompletedHalfYearEnd(new Date('2026-06-15T10:00:00Z'))).toEqual({
      year: 2025,
      month: 12,
    });
  });
});

// ─── aggregateExpenses ────────────────────────────────────────────────────────

// Minimal QueryDocumentSnapshot stub — aggregateExpenses only reads doc.data().
function makeExpenseDoc(data: Record<string, unknown>) {
  return { data: () => data } as unknown as FirebaseFirestore.QueryDocumentSnapshot;
}

describe('aggregateExpenses', () => {
  it('classifies by type, not by amount sign, so a positive-amount refund still counts as expense', () => {
    // A refund booked inside an expense category: expense type but POSITIVE amount.
    // It must land in totalExpenses (matching the in-app Cashflow total), NOT in income.
    const docs = [
      makeExpenseDoc({ amount: -100, type: 'variable', categoryName: 'Alimentari' }),
      makeExpenseDoc({ amount: 76, type: 'variable', categoryName: 'Alimentari' }), // refund
      makeExpenseDoc({ amount: 2000, type: 'income', categoryName: 'Stipendio' }),
    ];

    const { totalIncome, totalExpenses } = aggregateExpenses(docs);

    expect(totalExpenses).toBe(176); // 100 + 76 (refund counted as spending via Math.abs)
    expect(totalIncome).toBe(2000); // refund must NOT inflate income
  });

  it('skips transfers on both signs', () => {
    const docs = [
      makeExpenseDoc({ amount: 500, type: 'transfer', categoryName: 'Giroconto' }),
      makeExpenseDoc({ amount: -500, type: 'transfer', categoryName: 'Giroconto' }),
      makeExpenseDoc({ amount: -50, type: 'debt', categoryName: 'Affitto' }),
    ];

    const { totalIncome, totalExpenses } = aggregateExpenses(docs);

    expect(totalIncome).toBe(0);
    expect(totalExpenses).toBe(50);
  });
});

// ─── generateEmailHtml ────────────────────────────────────────────────────────

describe('generateEmailHtml', () => {
  it('says each portfolio\'s return over the period beside its value, and nothing where it was not measured', () => {
    const row = (name: string, over: object) => ({ name, value: 1000, cashValue: 0, status: 'in linea', unclassifiedValue: 0, lines: [], ...over });
    const html = generateEmailHtml(
      makeMonthlyData({ allocation: null, portfolios: { outsideValue: 0, rows: [row('Lungo termine', { returnPct: 1.84, gain: 320 }), row('Medio termine', { returnPct: -0.52, gain: -40.4 }), row('Nuovo', { returnPct: null, gain: 0 })] } })
    ).replaceAll('\u00a0', ' ');
    expect(html).toContain('+1,8%');
    expect(html).toContain('in linea · guadagno 320 €');
    expect(html).toContain('−0,5%');
    expect(html).toContain('in linea · perdita 40 €');
    expect(html).toContain('A destra, il rendimento dei suoi strumenti nel periodo.');
    const before = generateEmailHtml(makeMonthlyData({ allocation: null, portfolios: { outsideValue: 0, rows: [row('Lungo termine', {})] } }));
    expect(before).not.toContain('A destra, il rendimento');
  });

  it('opens on the verdict, not on a number', () => {
    // The fixture grew by 5.000 € while saving 1.500 €, so the residual is +3.500 €: the
    // market moved it, and the headline is allowed to say so.
    const html = generateEmailHtml(makeMonthlyData());
    expect(html).toContain('Marzo è cresciuto: il mercato ha spinto');
    expect(html).toContain('Marzo 2025');
  });

  it('puts the verdict in the inbox preview, so the reader knows before opening', () => {
    const html = generateEmailHtml(makeMonthlyData());
    const preheader = html.slice(html.indexOf('<div style="display:none'), html.indexOf('</div>'));
    expect(preheader).toContain('Marzo è cresciuto');
  });

  it('never blames the market when the market did not lose', () => {
    // Δ −3.000 € with +1.500 € saved ⇒ the residual is −4.500 €: the market did lose.
    expect(generateEmailHtml(makeMonthlyData({ netWorthDelta: -3000, netWorthDeltaPct: -2 }))).toContain(
      'Marzo è in calo: il mercato ha pesato',
    );
    // The same fall with 5.000 € overspent leaves a POSITIVE residual (−3.000 − (−5.000) =
    // +2.000): the market gained and the flows are what pulled the total down.
    expect(
      generateEmailHtml(makeMonthlyData({ netWorthDelta: -3000, netWorthDeltaPct: -2, totalExpenses: 8500 })),
    ).toContain('nonostante il mercato');
  });

  it('takes the estimated tax on a sale out of the «mercato» residual and names it', () => {
    // Δ −3.000 € with +1.500 € saved and 4.000 € withheld on a sale: the residual net of the tax
    // is −500 € (−3.000 − 1.500 + 4.000), so the market lost a little and the tax a lot more.
    const html = generateEmailHtml(
      makeMonthlyData({
        netWorthDelta: -3000,
        netWorthDeltaPct: -2,
        periodSales: {
          proceeds: 20000,
          realizedGain: 15384.62,
          estimatedTax: 4000,
          instruments: [{ id: 'vwce', name: 'VWCE', proceeds: 20000, realizedGain: 15384.62, estimatedTax: 4000 }],
          brokenLedgers: 0,
        },
      }),
    );
    expect(html).toContain('Marzo è in calo: il mercato ha pesato, le tasse sulle vendite di più');
    // The Driver names the tax as its own part: in the verdict's rest and in the ledger.
    expect(textOf(html)).toContain('Il resto: −4.000 € di tasse stimate sulle vendite.');
    expect(html).toContain('Hai venduto VWCE per');
    expect(html).toContain('Tasse sulle vendite');
  });

  it('carries no arrow glyphs: the sign is the colour and the sign of the figure', () => {
    const html = generateEmailHtml(makeMonthlyData());
    expect(html).not.toContain('▲');
    expect(html).not.toContain('▼');
  });

  it('shows the expense categories with it-IT percentages', () => {
    // Alimentari 800/2000 = 40%, Trasporti 600/2000 = 30% — commas, never dots (The Comma Rule).
    const html = generateEmailHtml(makeMonthlyData());
    expect(html).toContain('Alimentari');
    expect(html).toContain('Trasporti');
    expect(html).toContain('40,0%');
    expect(html).toContain('30,0%');
    expect(html).not.toContain('40.0%');
  });

  it('closes a long category list on a residual row, so the shares reach 100%', () => {
    const html = generateEmailHtml(
      makeMonthlyData({
        totalExpenses: 2000,
        topExpenseCategories: Array.from({ length: 9 }, (_, index) => ({
          key: `cat-${index}`,
          name: `Categoria ${index}`,
          amount: 400 - index * 40,
        })),
      }),
    );
    expect(html).toContain('Altre 3 categorie');
  });

  it('shows the composition with the app’s own class labels', () => {
    // equity = 90000 / 150000 = 60%. The label comes from ASSET_CLASS_LABELS, so the email
    // cannot call a class something no screen calls it.
    const html = generateEmailHtml(makeMonthlyData());
    expect(html).toContain('Azioni');
    expect(html).toContain('60,0%');
  });

  it('reads each class with the market apart from what was bought (F1b)', () => {
    // Agosto 2026's shape: the PAC bought 3.702 € of equity, the market added 819 €.
    const html = generateEmailHtml(
      makeMonthlyData({
        classMoves: {
          rows: [
            { band: 'equity', label: 'Azioni', market: 819, traded: 3702, paidIn: 0, other: 0, valueChange: 4521 },
            { band: 'cash', label: 'Liquidità', market: 0, traded: 0, paidIn: 0, other: -5119, valueChange: -5119 },
          ],
          unassigned: null,
        },
      }),
    );
    expect(html).toContain('Andamento per classe');
    expect(html).toContain('hai comprato soprattutto');
    expect(html).toContain('acquisti e vendite +3.702');
    expect(html).toContain('altri movimenti −5.119');
    // Cash has no market: «0 €», never a green «+0 €».
    expect(textOf(html)).not.toContain('+0 €');
    expect(html).not.toContain('migliore in percentuale');
  });

  it('omits the class-move tile when the period is not measured per instrument', () => {
    expect(generateEmailHtml(makeMonthlyData())).not.toContain('Andamento per classe');
    expect(generateEmailHtml(makeMonthlyData({ classMoves: null }))).not.toContain('Andamento per classe');
  });

  it('prints the Driver as a ledger under the Patrimonio hero, adding up to the growth', () => {
    const html = generateEmailHtml(
      makeMonthlyData({
        drivers: { netWorthGrowth: 5000, netSavings: 1500, market: -1063, taxes: 0, debtRepaid: 0, pensionContributions: 2177, other: 2386, isMarketMeasured: true },
      }),
    );
    expect(html).toContain('Versamenti al fondo pensione');
    expect(html).toContain('Crescita del patrimonio');
    expect(html).toContain('misurato strumento per strumento');
    expect(html).not.toContain('residuo strutturale');
  });

  it('adds an Allocazione tile on the allocated base, with the 5/25 band', () => {
    const gap = (assetClass: string, label: string, current: number, target: number, action: 'OK' | 'COMPRA' | 'VENDI') => ({
      assetClass,
      label,
      currentPercentage: current,
      targetPercentage: target,
      differencePp: current - target,
      differenceValue: (current - target) * 1000,
      currentValue: current * 1000,
      action,
      dormant: false,
    });
    const empty = { count: 0, total: 0, holdings: [], rows: [] };
    const classes = [gap('equity', 'Azioni', 69.6, 70, 'OK'), gap('bonds', 'Obbligazioni', 24, 30, 'COMPRA')];
    const html = generateEmailHtml(
      makeMonthlyData({
        allocation: {
          marketValue: 100000,
          leverageRatio: 1,
          hasLeveragedExposure: false,
          fromGoals: false,
          band: { type: 'rule525' },
          classes,
          offTarget: [classes[1]],
          subCategories: [],
          frozen: empty,
          excluded: empty,
          unmatched: [],
        },
      }),
    );
    expect(html).toContain('>Allocazione<');
    expect(textOf(html)).toContain('100.000 € allocati');
    expect(html).toContain('69,6%');
    expect(html).toContain('fuori dalla regola 5/25');
    // The verdict names the class out of band in the Allocazione page's words.
    expect(textOf(html)).toContain('Le obbligazioni pesano 6,0 pp meno del target, fuori dalla regola 5/25.');
  });

  // AR4 (D-RA3): the footer names the band the classes were measured on — the account's saved rule.
  it.each([
    [{ type: 'rule525' as const }, 'banda 5/25'],
    [{ type: 'fixed' as const, pp: 2 }, 'banda ±2%'],
    [{ type: 'fixed' as const, pp: 5 }, 'banda ±5%'],
  ])('writes the band of the rebalance rule in the Allocazione footer (%j)', (band, words) => {
    const empty = { count: 0, total: 0, holdings: [], rows: [] };
    const html = generateEmailHtml(
      makeMonthlyData({
        allocation: {
          marketValue: 100000,
          leverageRatio: 1,
          hasLeveragedExposure: false,
          fromGoals: false,
          band,
          classes: [
            { assetClass: 'equity', label: 'Azioni', currentPercentage: 70, targetPercentage: 70, differencePp: 0, differenceValue: 0, currentValue: 70000, action: 'OK' as const, dormant: false },
          ],
          offTarget: [],
          subCategories: [],
          frozen: empty,
          excluded: empty,
          unmatched: [],
        },
      }),
    );
    expect(textOf(html)).toContain(words);
  });

  it('states the savings rate and what net savings means', () => {
    // saved = 3500 − 2000 = 1500; rate = 1500/3500 ≈ 42,9%
    const html = generateEmailHtml(makeMonthlyData());
    expect(html).toContain('42,9%');
    expect(html).toContain('Risparmio netto = entrate − uscite');
  });

  it('shows the income categories when there are any', () => {
    const html = generateEmailHtml(
      makeMonthlyData({
        allIncomeCategories: [
          { key: 'cat-stipendio', name: 'Stipendio', amount: 3000 },
          { key: 'cat-freelance', name: 'Freelance', amount: 500 },
        ],
      }),
    );
    expect(html).toContain('Entrate per categoria');
    expect(html).toContain('Stipendio');
    expect(html).toContain('85,7%');
  });

  it('omits the income tile when nothing came in by category', () => {
    expect(generateEmailHtml(makeMonthlyData({ allIncomeCategories: [] }))).not.toContain('Entrate per categoria');
  });

  it('omits the expense tile when there was no spending', () => {
    const html = generateEmailHtml(makeMonthlyData({ totalExpenses: 0, topExpenseCategories: [] }));
    expect(html).not.toContain('Spese per categoria');
  });

  it('shows the largest single expenses, with the note under the category', () => {
    const html = generateEmailHtml(
      makeMonthlyData({
        topIndividualExpenses: [
          { description: 'Affitto', categoryName: 'Casa', amount: 1200 },
          { description: 'Spesa settimanale', categoryName: 'Alimentari', amount: 250 },
        ],
      }),
    );
    expect(html).toContain('Spese maggiori');
    expect(html).toContain('Affitto');
    expect(html).toContain('Spesa settimanale');
  });

  it('shows the dividends tile only when something was received', () => {
    expect(generateEmailHtml(makeMonthlyData())).toContain('Dividendi e cedole');
    expect(generateEmailHtml(makeMonthlyData({ dividendCount: 0, dividendTotal: 0 }))).not.toContain(
      'Dividendi e cedole',
    );
  });

  it('speaks each period in its own words', () => {
    const quarterly = generateEmailHtml(makeMonthlyData({ periodType: 'quarterly', quarter: 1, month: 3, year: 2026 }));
    expect(quarterly).toContain('Q1 2026');
    expect(quarterly).toContain('Riepilogo trimestrale');
    expect(quarterly).toContain('Il primo trimestre');

    const yearly = generateEmailHtml(makeMonthlyData({ periodType: 'yearly', month: 12, year: 2025 }));
    expect(yearly).toContain('Anno 2025');
    expect(yearly).toContain('Riepilogo annuale');

    const semiannual = generateEmailHtml(makeMonthlyData({ periodType: 'semiannual', semester: 1, month: 6, year: 2026 }));
    expect(semiannual).toContain('1° Semestre 2026');
    expect(semiannual).toContain('Riepilogo semestrale');
  });

  it('renders the year-earlier tile when the two baselines are different windows', () => {
    const comparison: PeriodComparison = {
      previousEqualsYoy: false,
      vsPrevious: {
        baselineLabel: 'mese precedente',
        netWorth: { absChange: 5000, pctChange: 3.4, previous: 147059 },
        income: { absChange: 500, pctChange: 16.7, previous: 2994 },
        expenses: { absChange: 800, pctChange: 66.7, previous: 1199 },
        savings: { absChange: -300, pctChange: -16.7, previous: 1796 },
      },
      vsYoy: {
        baselineLabel: 'Marzo 2024',
        netWorth: { absChange: 20000, pctChange: 15.4, previous: 129870 },
        income: null,
        expenses: { absChange: -200, pctChange: -9.1, previous: 2198 },
        savings: null,
      },
      categoryDeltas: [],
      droppedCategories: [],
    };
    const html = generateEmailHtml(makeMonthlyData(), comparison);
    expect(html).toContain('Rispetto a un anno fa');
    expect(html).toContain('Marzo 2024');
    // A metric without a baseline is unknowable, not zero.
    expect(html).toContain('N/D');
    expect(html).toContain('confronta due snapshot di fine periodo');
  });

  it('drops the year-earlier tile entirely when it would repeat the period tiles', () => {
    // On a yearly email the previous period IS the previous year (`previousEqualsYoy`), so
    // every figure in the tile is already printed by Patrimonio and Cashflow above it:
    // The One-Tile-One-Question Rule. The old «Confronti» table printed it anyway.
    const identical = {
      baselineLabel: '2024',
      netWorth: { absChange: 12000, pctChange: 9.1, previous: 131868 },
      income: { absChange: 1000, pctChange: 2.5, previous: 40000 },
      expenses: { absChange: 500, pctChange: 1.8, previous: 27778 },
      savings: { absChange: 500, pctChange: 5.0, previous: 10000 },
    };
    const html = generateEmailHtml(
      makeMonthlyData({ periodType: 'yearly', month: 12, year: 2025 }),
      { previousEqualsYoy: true, vsPrevious: identical, vsYoy: identical, categoryDeltas: [], droppedCategories: [] } as PeriodComparison,
    );
    expect(html).not.toContain('Rispetto a un anno fa');
  });

  it('omits the year-earlier tile when no comparison was built', () => {
    expect(generateEmailHtml(makeMonthlyData())).not.toContain('Rispetto a un anno fa');
  });

  it('names the untyped residual so the type shares reach 100', () => {
    // 2.000 € of spending, of which only 1.500 € carries a type: the missing 500 € used to be
    // dropped from the table while still counting in the total.
    const html = generateEmailHtml(
      makeMonthlyData({
        totalExpenses: 2000,
        expensesByType: [
          { type: 'debt', label: 'Debiti', amount: 1000 },
          { type: 'variable', label: 'Spese', amount: 500 },
        ],
      }),
    );
    expect(html).toContain('Non classificate');
    expect(html).toContain('25,0%');
  });

  it('omits the untyped row when every expense carries a type', () => {
    const html = generateEmailHtml(
      makeMonthlyData({
        totalExpenses: 2000,
        expensesByType: [
          { type: 'debt', label: 'Debiti', amount: 1200 },
          { type: 'variable', label: 'Spese', amount: 800 },
        ],
      }),
    );
    expect(html).toContain('Debiti');
    expect(html).not.toContain('Non classificate');
  });

  it('with the 50/30/20 roles the expense footer reads the roles on income instead of the types', () => {
    const html = textOf(
      generateEmailHtml(
        makeMonthlyData({
          totalExpenses: 2000,
          expensesByType: [{ type: 'debt', label: 'Debiti', amount: 1500 }],
          expensesByRole: {
            base: 2500,
            income: 2500,
            rows: [
              { bucket: 'need', label: 'Necessità', amount: 1200, percentage: 48 },
              { bucket: 'unclassified', label: 'Da classificare', amount: 800, percentage: 32 },
              { bucket: 'saving', label: 'Risparmi', amount: 500, percentage: 20 },
            ],
            saved: 0,
            surplus: 500,
            deficit: 0,
          },
        }),
      ),
    );
    expect(html).toContain('Necessità');
    expect(html).toContain('Da classificare');
    expect(html).toContain('Sulle entrate: Necessità');
    expect(html).toContain('Risparmi');
    expect(html).toContain('20%');
    expect(html).not.toContain('Debiti');
    expect(html).not.toContain('Non classificate');
  });

  it('places the AI comment second — under the verdict, never in its place', () => {
    const html = generateEmailHtml(makeMonthlyData({ aiComment: 'Il mese chiude con un fenicottero.' }));
    const verdictAt = html.indexOf('Marzo è cresciuto');
    const commentAt = html.indexOf('Commento AI');
    const patrimonioAt = html.indexOf('>Patrimonio<');
    expect(verdictAt).toBeLessThan(commentAt);
    expect(commentAt).toBeLessThan(patrimonioAt);
  });

  it('still opens on a verdict when the AI comment is missing', () => {
    // Generation is non-blocking, so the comment can simply be absent — which is exactly why
    // the opening sentence cannot be the comment.
    const html = generateEmailHtml(makeMonthlyData());
    expect(html).not.toContain('Commento AI');
    expect(html).toContain('Marzo è cresciuto');
  });

  it('carries no colour that is not a token', () => {
    // Every hex in the message must come from `printTokens`; the slate ramp the email used to
    // run on (#0f172a, #64748b, #94a3b8, #16a34a, #dc2626) is gone.
    const html = generateEmailHtml(makeMonthlyData());
    for (const stale of ['#0f172a', '#64748b', '#94a3b8', '#16a34a', '#dc2626', '#f1f5f9', '#f8fafc']) {
      expect(html).not.toContain(stale);
    }
    expect(html).toContain(PRINT_COLORS.foreground);
    expect(html).toContain(PRINT_COLORS.positive);
  });
});

// ─── buildMonthlyEmailData ────────────────────────────────────────────────────

describe('buildMonthlyEmailData', () => {
  beforeEach(() => {
    Object.keys(collectionMocks).forEach((k) => delete collectionMocks[k]);
    mockBudgetDoc = { exists: false };
  });

  it('attaches budget alerts for an exceeded expense budget', async () => {
    collectionMocks['monthly-snapshots'] = {
      empty: false,
      docs: [{ data: () => ({ totalNetWorth: 100, liquidNetWorth: 50, byAssetClass: {} }) }],
    };
    // March 2025 has 31 days; the period-end forecast collapses to actuals.
    collectionMocks['expenses'] = {
      docs: [{ data: () => ({ amount: -600, categoryId: 'c1', categoryName: 'Spesa', date: new Date(2025, 2, 10) }) }],
    };
    collectionMocks['dividends'] = { docs: [] };
    mockBudgetDoc = {
      exists: true,
      data: () => ({
        items: [{ id: 'g', kind: 'expense', scope: 'category', categoryId: 'c1', categoryName: 'Spesa', monthlyAmount: 400, order: 0 }],
        alertsEnabled: true,
      }),
    };

    const result = await buildMonthlyEmailData('user-1', 2025, 3);
    expect(result!.budgetAlerts).toBeDefined();
    expect(result!.budgetAlerts!.some((a) => a.label === 'Spesa' && a.level === 'exceeded')).toBe(true);
  });

  it('returns null when no current snapshot exists', async () => {
    collectionMocks['monthly-snapshots'] = { empty: true, docs: [] };
    const result = await buildMonthlyEmailData('user-1', 2025, 3);
    expect(result).toBeNull();
  });

  it('reads the 50/30/20 only with spendingRolesEnabled, from the categories', async () => {
    collectionMocks['monthly-snapshots'] = {
      empty: false,
      docs: [{ data: () => ({ totalNetWorth: 100, liquidNetWorth: 50, byAssetClass: {} }) }],
    };
    collectionMocks['expenses'] = {
      docs: [
        { id: 'e1', data: () => ({ amount: -600, type: 'debt', categoryId: 'c-casa', categoryName: 'Casa' }) },
        { id: 'e2', data: () => ({ amount: -100, type: 'variable', categoryId: 'c-cene', categoryName: 'Cene' }) },
        { id: 'e3', data: () => ({ amount: -50, categoryName: 'Importata' }) },
      ],
    };
    collectionMocks['dividends'] = { docs: [] };
    collectionMocks['expenseCategories'] = {
      docs: [
        { id: 'c-casa', data: () => ({ type: 'debt', spendingRole: 'need', subCategories: [] }) },
        { id: 'c-cene', data: () => ({ type: 'variable', spendingRole: 'want' }) },
      ],
    };

    // The roles off: the type split only.
    expect((await buildMonthlyEmailData('user-1', 2025, 3))!.expensesByRole).toBeNull();

    // `mockBudgetDoc` answers every `.doc().get()`, the settings document included.
    mockBudgetDoc = { exists: true, data: () => ({ spendingRolesEnabled: true }) };
    const result = await buildMonthlyEmailData('user-1', 2025, 3);
    // No income in the window: the base is the outflows and the wealth covered all of them.
    expect(result!.expensesByRole).toEqual({
      base: 750,
      income: 0,
      rows: [
        { bucket: 'need', label: 'Necessità', amount: 600, percentage: 80 },
        { bucket: 'want', label: 'Desideri', amount: 100, percentage: 13 },
        // The untyped imported row has no role either.
        { bucket: 'unclassified', label: 'Da classificare', amount: 50, percentage: 7 },
      ],
      saved: 0,
      surplus: 0,
      deficit: 750,
    });
  });

  it('returns aggregated data when snapshot exists', async () => {
    collectionMocks['monthly-snapshots'] = {
      empty: false,
      docs: [
        {
          data: () => ({
            totalNetWorth: 150000,
            liquidNetWorth: 30000,
            byAssetClass: { equity: 120000, cash: 30000 },
          }),
        },
      ],
    };
    collectionMocks['expenses'] = { docs: [] };
    collectionMocks['dividends'] = { docs: [] };

    const result = await buildMonthlyEmailData('user-1', 2025, 3);
    expect(result).not.toBeNull();
    expect(result!.currentNetWorth).toBe(150000);
    expect(result!.liquidNetWorth).toBe(30000);
    expect(result!.periodType).toBe('monthly');
  });

  it('sums income and expense amounts correctly', async () => {
    collectionMocks['monthly-snapshots'] = {
      empty: false,
      docs: [{ data: () => ({ totalNetWorth: 100, liquidNetWorth: 50, byAssetClass: {} }) }],
    };
    collectionMocks['expenses'] = {
      docs: [
        { data: () => ({ amount: 3000, type: 'income', categoryName: 'Stipendio', categoryId: 'cat1' }) },
        { data: () => ({ amount: -500, type: 'variable', categoryName: 'Alimentari', categoryId: 'cat2' }) },
        { data: () => ({ amount: -300, type: 'variable', categoryName: 'Trasporti', categoryId: 'cat3' }) },
      ],
    };
    collectionMocks['dividends'] = { docs: [] };

    const result = await buildMonthlyEmailData('user-1', 2025, 3);
    expect(result!.totalIncome).toBe(3000);
    expect(result!.totalExpenses).toBe(800);
    expect(result!.topExpenseCategories).toHaveLength(2);
    expect(result!.topExpenseCategories[0].name).toBe('Alimentari');
    expect(result!.allIncomeCategories).toHaveLength(1);
    expect(result!.allIncomeCategories[0].name).toBe('Stipendio');
  });

  it('collects top individual expense transactions', async () => {
    collectionMocks['monthly-snapshots'] = {
      empty: false,
      docs: [{ data: () => ({ totalNetWorth: 100, liquidNetWorth: 50, byAssetClass: {} }) }],
    };
    collectionMocks['expenses'] = {
      docs: [
        { data: () => ({ amount: -1200, categoryName: 'Casa', notes: 'Affitto' }) },
        { data: () => ({ amount: -250, categoryName: 'Alimentari', notes: '' }) },
        { data: () => ({ amount: -80, categoryName: 'Trasporti', notes: 'Benzina' }) },
      ],
    };
    collectionMocks['dividends'] = { docs: [] };

    const result = await buildMonthlyEmailData('user-1', 2025, 3);
    expect(result!.topIndividualExpenses).toHaveLength(3);
    // Sorted by amount descending
    expect(result!.topIndividualExpenses[0].amount).toBe(1200);
    expect(result!.topIndividualExpenses[0].description).toBe('Affitto');
  });

  it('sums dividend grossAmountEur', async () => {
    collectionMocks['monthly-snapshots'] = {
      empty: false,
      docs: [{ data: () => ({ totalNetWorth: 100, liquidNetWorth: 50, byAssetClass: {} }) }],
    };
    collectionMocks['expenses'] = { docs: [] };
    collectionMocks['dividends'] = {
      docs: [
        { data: () => ({ grossAmountEur: 200 }) },
        { data: () => ({ grossAmountEur: 150 }) },
      ],
    };

    const result = await buildMonthlyEmailData('user-1', 2025, 3);
    expect(result!.dividendTotal).toBeCloseTo(350);
    expect(result!.dividendCount).toBe(2);
  });

  it('uses grossAmount when grossAmountEur is absent', async () => {
    collectionMocks['monthly-snapshots'] = {
      empty: false,
      docs: [{ data: () => ({ totalNetWorth: 100, liquidNetWorth: 50, byAssetClass: {} }) }],
    };
    collectionMocks['expenses'] = { docs: [] };
    collectionMocks['dividends'] = {
      docs: [{ data: () => ({ grossAmount: 100 }) }],
    };

    const result = await buildMonthlyEmailData('user-1', 2025, 3);
    expect(result!.dividendTotal).toBe(100);
  });
});

// ─── buildPeriodEmailData — quarterly ────────────────────────────────────────

describe('buildPeriodEmailData (quarterly)', () => {
  beforeEach(() => {
    Object.keys(collectionMocks).forEach((k) => delete collectionMocks[k]);
  });

  it('returns null when no end-of-quarter snapshot exists', async () => {
    collectionMocks['monthly-snapshots'] = { empty: true, docs: [] };
    const result = await buildPeriodEmailData('user-1', 2026, 3, 'quarterly');
    expect(result).toBeNull();
  });

  it('returns quarterly data with correct periodType and quarter', async () => {
    collectionMocks['monthly-snapshots'] = {
      empty: false,
      docs: [
        {
          data: () => ({
            totalNetWorth: 200000,
            liquidNetWorth: 50000,
            byAssetClass: { equity: 150000, cash: 50000 },
          }),
        },
      ],
    };
    collectionMocks['expenses'] = { docs: [] };
    collectionMocks['dividends'] = { docs: [] };

    const result = await buildPeriodEmailData('user-1', 2026, 3, 'quarterly');
    expect(result).not.toBeNull();
    expect(result!.periodType).toBe('quarterly');
    expect(result!.quarter).toBe(1);
  });

  it('aggregates dividends across the full quarter', async () => {
    collectionMocks['monthly-snapshots'] = {
      empty: false,
      docs: [{ data: () => ({ totalNetWorth: 100, liquidNetWorth: 50, byAssetClass: {} }) }],
    };
    collectionMocks['expenses'] = { docs: [] };
    collectionMocks['dividends'] = {
      docs: [
        { data: () => ({ grossAmountEur: 300 }) },
        { data: () => ({ grossAmountEur: 200 }) },
      ],
    };

    const result = await buildPeriodEmailData('user-1', 2026, 3, 'quarterly');
    expect(result!.dividendTotal).toBe(500);
    expect(result!.dividendCount).toBe(2);
  });
});

// ─── buildPeriodEmailData — yearly ───────────────────────────────────────────

describe('buildPeriodEmailData (yearly)', () => {
  beforeEach(() => {
    Object.keys(collectionMocks).forEach((k) => delete collectionMocks[k]);
  });

  it('returns null when no December snapshot exists', async () => {
    collectionMocks['monthly-snapshots'] = { empty: true, docs: [] };
    const result = await buildPeriodEmailData('user-1', 2025, 12, 'yearly');
    expect(result).toBeNull();
  });

  it('returns yearly data with correct periodType', async () => {
    collectionMocks['monthly-snapshots'] = {
      empty: false,
      docs: [
        {
          data: () => ({
            totalNetWorth: 300000,
            liquidNetWorth: 80000,
            byAssetClass: { equity: 220000, cash: 80000 },
          }),
        },
      ],
    };
    collectionMocks['expenses'] = { docs: [] };
    collectionMocks['dividends'] = { docs: [] };

    const result = await buildPeriodEmailData('user-1', 2025, 12, 'yearly');
    expect(result).not.toBeNull();
    expect(result!.periodType).toBe('yearly');
    expect(result!.month).toBe(12);
    expect(result!.quarter).toBeUndefined();
  });
});

// ─── sendMonthlyEmail ─────────────────────────────────────────────────────────

describe('sendMonthlyEmail', () => {
  beforeEach(() => {
    resendSendMock.mockResolvedValue({ data: {}, error: null });
  });

  it('calls Resend with correct subject and recipients (monthly)', async () => {
    await sendMonthlyEmail(['a@b.com', 'c@d.com'], makeMonthlyData({ year: 2025, month: 4 }));
    expect(resendSendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ['a@b.com', 'c@d.com'],
        subject: expect.stringContaining('Aprile 2025'),
      })
    );
  });

  it('uses "Riepilogo Trimestrale" subject for quarterly', async () => {
    await sendMonthlyEmail(
      ['a@b.com'],
      makeMonthlyData({ periodType: 'quarterly', quarter: 1, month: 3, year: 2026 })
    );
    expect(resendSendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: expect.stringContaining('Riepilogo Trimestrale'),
      })
    );
  });

  it('uses "Riepilogo Annuale" subject for yearly', async () => {
    await sendMonthlyEmail(
      ['a@b.com'],
      makeMonthlyData({ periodType: 'yearly', month: 12, year: 2025 })
    );
    expect(resendSendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: expect.stringContaining('Riepilogo Annuale'),
      })
    );
  });

  it('throws when Resend returns an error', async () => {
    resendSendMock.mockResolvedValue({ data: null, error: { message: 'rate limited' } });
    await expect(sendMonthlyEmail(['a@b.com'], makeMonthlyData())).rejects.toThrow('Resend error');
  });
});

describe('buildExpenseSplitTile', () => {
  /**
   * The email and Cashflow › Divisione read the same two modules precisely so they can never
   * print two different splits. The trap is subtler than a different total: the row's AMOUNT and
   * the caption under it come from different calls, so an amount taken from the period's residual
   * beside a caption built on the booked one would contradict itself two lines apart.
   */
  const member = (
    name: string,
    remaining: number,
    remainingBooked: number
  ) => ({
    member: { id: `m-${name.toLowerCase()}`, name },
    income: 2000,
    share: 0.5,
    commonShare: 500,
    personalSpending: 100,
    remaining,
    remainingBooked,
  });

  /** Only `expenseSplit` and the period fields are read; the rest of the payload is not. */
  const dataWith = (members: ReturnType<typeof member>[], commonIncome = 0) =>
    ({
      periodType: 'monthly',
      year: 2026,
      month: 8,
      expenseSplit: {
        basis: {
          kind: 'computed',
          totalIncome: 4000,
          unattributedIncome: 0,
          members: members.map((entry) => ({ member: entry.member, income: entry.income, share: entry.share! })),
        },
        common: {
          total: 1000,
          rowCount: 4,
          income: commonIncome,
          incomeRowCount: commonIncome > 0 ? 1 : 0,
          toSplit: Math.max(0, 1000 - commonIncome),
          surplus: Math.max(0, commonIncome - 1000),
          scheduled: { expenses: 400, income: 0, count: 1, throughMonth: null },
        },
        members,
        unassigned: { total: 0, rowCount: 0, income: 0, incomeRowCount: 0 },
        commonExpenses: [],
      },
    }) as unknown as MonthlyEmailData;

  /**
   * Read the AMOUNT CELLS, not the whole tile. A `toContain('1400')` over the HTML is green
   * whatever the amount is, because the caption prints the same figure two lines below — the
   * first version of this test passed with the amount reverted to the period residual, which is
   * the defect it was written to catch.
   */
  const amountCells = (html: string) =>
    [...html.matchAll(/<td align="right"[^>]*>([^<]*)<\/td>/g)]
      .map((match) => match[1].replace(/\u00a0/g, ' '))
      // The first right-aligned cell is the tile's scope label, not a figure.
      .filter((text) => /[+−]/.test(text));

  it('leads with the booked residual and carries the calendar in the caption', () => {
    const html = buildExpenseSplitTile(dataWith([member('Ghiandaia', 1200, 1400), member('Nibbio', -100, 100)]));

    // Both amounts are the BOOKED ones: Nibbio is +100 today, not the −100 the month ends on.
    expect(amountCells(html)).toEqual(['+1.400 €', '+100 €']);
    // Where the month takes them is said, not printed as a second figure.
    expect(html).toContain('Con le spese ancora in calendario');
  });

  /**
   * Seen in a render on 2026-09-22: the amounts came out in the plain foreground whatever the sign,
   * because the row's `trailingSign` colours the optional THIRD column and this list has none. A
   * person who came up short printed the same ink as one who did not.
   */
  it('colours the amount by the sign of the booked residual', () => {
    const short = buildExpenseSplitTile(dataWith([member('Ghiandaia', 1400, 1400), member('Nibbio', -400, -200)]));
    expect(short).toContain(PRINT_COLORS.negative);
    expect(short).toContain(PRINT_COLORS.positive);

    // And a row that is short only on the CALENDAR keeps the positive ink: the colour follows what
    // has happened, exactly as the tile on the page does.
    const calendarOnly = buildExpenseSplitTile(dataWith([member('Ghiandaia', 1400, 1400), member('Nibbio', -100, 100)]));
    expect(calendarOnly).not.toContain(PRINT_COLORS.negative);
  });

  it('adds no calendar sentence when nothing is scheduled', () => {
    const html = buildExpenseSplitTile(dataWith([member('Ghiandaia', 1400, 1400), member('Nibbio', 100, 100)]));
    expect(html).not.toContain('Con le spese ancora in calendario');
  });

  // The page shows the net under its hero; the email has no hero, so the reading carries it
  // (2026-09-27) — and says nothing when no income was left in comune.
  it('says how the common income reduced the pool, in the reading', () => {
    // The figures sit in their own mono `<span>`s: read the text, not the markup.
    const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/ /g, ' ');
    const netted = buildExpenseSplitTile(dataWith([member('Ghiandaia', 1400, 1400), member('Nibbio', 100, 100)], 300));
    expect(plain(netted)).toContain('Spese in comune 1.000 €, meno 300 € di entrate in comune: 700 € da dividere.');

    const gross = buildExpenseSplitTile(dataWith([member('Ghiandaia', 1400, 1400), member('Nibbio', 100, 100)]));
    expect(plain(gross)).not.toContain('da dividere');
  });
});

// ─── buildAndSendForPeriod — the AI comment never blocks the email ───────────
//
// The comment goes through the provider layer (lib/server/llm) to OpenRouter; `fetch` is the only
// thing simulated past the comparison and the bundle. The email leaves in EVERY case.

describe('buildAndSendForPeriod — AI comment through the provider layer', () => {
  const fetchMock = vi.fn();

  function htmlSent(): string {
    return resendSendMock.mock.calls.at(-1)![0].html;
  }

  beforeEach(() => {
    Object.keys(collectionMocks).forEach((k) => delete collectionMocks[k]);
    collectionMocks['monthly-snapshots'] = {
      empty: false,
      docs: [{ data: () => ({ totalNetWorth: 150000, liquidNetWorth: 30000, byAssetClass: { equity: 120000, cash: 30000 } }) }],
    };
    collectionMocks['expenses'] = { docs: [] };
    collectionMocks['dividends'] = { docs: [] };
    resendSendMock.mockClear();
    resendSendMock.mockResolvedValue({ data: {}, error: null });
    vi.mocked(buildPeriodComparison).mockResolvedValueOnce(makeComparison());
    vi.mocked(buildAssistantPeriodRangeContext).mockClear();
    vi.mocked(buildAssistantPeriodRangeContext).mockResolvedValueOnce(makeBundle());
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    delete process.env.OPENROUTER_API_KEY;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('without OPENROUTER_API_KEY sends the email, and builds no bundle for a call that cannot happen', async () => {
    expect(await buildAndSendForPeriod('user-1', ['a@b.com'], 'monthly', 2025, 3)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(buildAssistantPeriodRangeContext).not.toHaveBeenCalled();
    expect(htmlSent()).not.toContain('Commento AI');
  });

  it("with a key sends the monthly token budget and puts the model's comment in the email", async () => {
    process.env.OPENROUTER_API_KEY = 'or-test';
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: 'Un mese da **fenicottero**.' } }],
          usage: { prompt_tokens: 5100, completion_tokens: 800 },
        }),
        { status: 200 }
      )
    );
    expect(await buildAndSendForPeriod('user-1', ['a@b.com'], 'monthly', 2025, 3)).toBe(true);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    // 6000 of reasoning + 500 words × 1,8 × 2 of text (lib/server/llm/budget.ts): the total is the
    // cap; Sol's effort level takes the place of the reasoning ceiling (2026-10-07, spec § 7.7).
    expect(body.max_tokens).toBe(7800);
    expect(body.reasoning).toEqual({ exclude: true, effort: 'high' });
    expect(body.model).toBe('openai/gpt-6.1-sol');
    expect(body.messages[0].role).toBe('system');
    expect(htmlSent()).toContain('Commento AI');
    expect(htmlSent()).toContain('fenicottero');
  });

  // CS4 (doc/cron-serale § 5.4, UC6): the paid comment is kept BEFORE the send and reused after a failure.
  it('keeps a newly paid comment through onAiComment before it sends', async () => {
    process.env.OPENROUTER_API_KEY = 'or-test';
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: 'Commento ornitorinco.' } }],
          usage: { prompt_tokens: 10, completion_tokens: 10 },
        }),
        { status: 200 }
      )
    );
    const order: string[] = [];
    resendSendMock.mockImplementation(async () => {
      order.push('send');
      return { data: {}, error: null };
    });
    const onAiComment = vi.fn(async () => {
      order.push('keep');
    });
    expect(await buildAndSendForPeriod('user-1', ['a@b.com'], 'monthly', 2025, 3, { onAiComment })).toBe(true);
    expect(onAiComment).toHaveBeenCalledWith(expect.stringContaining('ornitorinco'));
    expect(order).toEqual(['keep', 'send']);
  });

  it('a stored comment is sent as it is and the model is not called again', async () => {
    process.env.OPENROUTER_API_KEY = 'or-test';
    expect(
      await buildAndSendForPeriod('user-1', ['a@b.com'], 'monthly', 2025, 3, { storedAiComment: 'Commento già pagato.' })
    ).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(htmlSent()).toContain('già pagato');
  });

  describe("the Wiki for the vault's owner (F5)", () => {
    const vaultFile = (text: string) =>
      new Response(JSON.stringify({ encoding: 'base64', content: Buffer.from(text).toString('base64') }), { status: 200 });
    const comment = () =>
      new Response(
        JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'Commento.' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }),
        { status: 200 }
      );
    const providerBody = () => JSON.parse(fetchMock.mock.calls.find(([url]) => String(url).includes('openrouter'))![1].body);

    beforeEach(() => {
      process.env.OPENROUTER_API_KEY = 'or-test';
      process.env.WIKI_EXPORT_UID = 'user-1';
      process.env.WIKI_GITHUB_TOKEN = 'gh-test';
      process.env.WIKI_GITHUB_REPO = 'owner/finance-wiki';
      vi.spyOn(console, 'log').mockImplementation(() => {});
    });
    afterEach(() => {
      delete process.env.WIKI_EXPORT_UID;
      delete process.env.WIKI_GITHUB_TOKEN;
      delete process.env.WIKI_GITHUB_REPO;
    });

    it('reads the month page and the digest by date, and both reach the model', async () => {
      fetchMock.mockImplementation(async (url: string) => {
        if (url.includes('/contents/wiki/principi/_digest.md')) return vaultFile('# Principi\n\n## Tema\n\n- Regola del fenicottero.\n');
        if (url.includes('/contents/wiki/macro/mesi/2025-03.md')) return vaultFile('# Macro — 2025-03\n\n## Fatti\n\n### Tassi\n\n- Fatto da ornitorinco. (W10)\n');
        if (url.includes('api.github.com')) return new Response('', { status: 404 });
        return comment();
      });
      expect(await buildAndSendForPeriod('user-1', ['a@b.com'], 'monthly', 2025, 3)).toBe(true);
      const gets = fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('api.github.com'));
      expect(gets).toHaveLength(2);
      const body = providerBody();
      expect(body.messages[0].content).toContain('Regola del fenicottero.');
      expect(body.messages[1].content).toContain('--- CONTESTO MACRO (newsletter TheBull, marzo 2025) ---');
      expect(body.messages[1].content).toContain('Fatto da ornitorinco.');
      expect(htmlSent()).toContain('Commento AI');
    });

    it('a vault that does not answer costs the block, never the comment', async () => {
      fetchMock.mockImplementation(async (url: string) => (url.includes('api.github.com') ? new Response('boom', { status: 500 }) : comment()));
      expect(await buildAndSendForPeriod('user-1', ['a@b.com'], 'monthly', 2025, 3)).toBe(true);
      const body = providerBody();
      expect(body.messages[0].content).not.toContain('PRINCIPI');
      expect(body.messages[1].content).not.toContain('CONTESTO MACRO');
      expect(htmlSent()).toContain('Commento AI');
    });

    it("another user's email never reads the vault", async () => {
      fetchMock.mockImplementation(async () => comment());
      expect(await buildAndSendForPeriod('user-2', ['a@b.com'], 'monthly', 2025, 3)).toBe(true);
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes('api.github.com'))).toBe(false);
    });
  });

  it('a provider error still sends the email, without the comment', async () => {
    process.env.OPENROUTER_API_KEY = 'or-test';
    fetchMock.mockResolvedValue(new Response('down', { status: 400 }));
    expect(await buildAndSendForPeriod('user-1', ['a@b.com'], 'monthly', 2025, 3)).toBe(true);
    expect(resendSendMock).toHaveBeenCalledTimes(1);
    expect(htmlSent()).not.toContain('Commento AI');
  });
});
