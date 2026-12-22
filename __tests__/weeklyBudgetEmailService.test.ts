/**
 * Tests for the weekly budget email service — Sunday detection, data builder and
 * HTML render. The Admin SDK, Resend and firebase-admin Timestamp are mocked;
 * the budget maths is the real pure layer (budgetUtils).
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Mock state, filled per test (mock-prefixed so it can be referenced in factories).
let mockBudgetDoc: { exists: boolean; data?: () => unknown } = { exists: false };
let mockExpenseDocs: Array<{ data: () => unknown }> = [];

// The provider layer (lib/server/llm) is server-only.
vi.mock('server-only', () => ({}));
// allocazioneNarrative (read by the email narrative) reaches the client SDK through allocazioneSummary.
vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('firebase-admin/firestore', () => ({ Timestamp: { fromDate: (d: Date) => d } }));
// Every sent email lands here, so a test can check it left WITHOUT the AI comment.
const { mockSentEmails } = vi.hoisted(() => ({ mockSentEmails: [] as Array<{ html: string }> }));
vi.mock('resend', () => ({
  Resend: class {
    emails = {
      send: async (message: { html: string }) => {
        mockSentEmails.push(message);
        return { error: null };
      },
    };
  },
}));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: {
    collection: () => {
      const chain: Record<string, unknown> = {
        doc: () => ({ get: () => Promise.resolve(mockBudgetDoc) }),
        where: () => chain,
        get: () => Promise.resolve({ docs: mockExpenseDocs }),
      };
      return chain;
    },
  },
}));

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

import {
  isWeeklyBudgetDayItaly,
  buildWeeklyBudgetData,
  buildWeeklyBudgetEmailHtml,
  buildCommentContext,
  buildWeeklyBudgetPrompt,
  buildAndSendWeeklyBudget,
} from '@/lib/server/weeklyBudgetEmailService';

function expenseDoc(
  amount: number,
  date: Date,
  categoryId = 'c1',
  type = 'fixed',
  notes?: string,
  subCategoryName?: string
) {
  return { data: () => ({ type, categoryId, amount, notes, subCategoryName, date: { toDate: () => date } }) };
}

describe('isWeeklyBudgetDayItaly', () => {
  it('is true on a Sunday and false otherwise', () => {
    expect(isWeeklyBudgetDayItaly(new Date(2026, 2, 1, 12))).toBe(true); // 2026-03-01 is a Sunday
    expect(isWeeklyBudgetDayItaly(new Date(2026, 2, 2, 12))).toBe(false); // Monday
  });
});

describe('buildWeeklyBudgetData', () => {
  const now = new Date(2026, 5, 15, 12); // June 15 2026 (30-day month)

  beforeEach(() => {
    mockBudgetDoc = { exists: false };
    mockExpenseDocs = [];
  });

  it('returns null when the user has no budget document', async () => {
    expect(await buildWeeklyBudgetData('u1', now)).toBeNull();
  });

  it('builds rows, the overall row and at-risk counts from the pure layer', async () => {
    mockBudgetDoc = {
      exists: true,
      data: () => ({
        items: [{ id: 'g', kind: 'expense', scope: 'category', period: 'monthly', categoryId: 'c1', categoryName: 'Spesa', amount: 400, order: 0 }],
        overallMonthlyAmount: 1000,
      }),
    };
    mockExpenseDocs = [expenseDoc(-360, new Date(2026, 5, 10))];

    const data = await buildWeeklyBudgetData('u1', now);
    expect(data).not.toBeNull();
    expect(data!.rows).toHaveLength(1);
    expect(data!.rows[0].label).toBe('Spesa');
    expect(data!.rows[0].spent).toBeCloseTo(360);
    // 360/400 = 90%: near the limit, not over it — half the month left changes nothing (D-CF41)
    expect(data!.rows[0].status).toBe('warning');
    expect(data!.atRiskCount).toBe(1);
    expect(data!.overall).not.toBeNull();
    expect(data!.overall!.spent).toBeCloseTo(360);
    expect(data!.yearElapsedPct).toBeGreaterThan(0);
  });

  it('R11-S3 — a row marked «fuori dal budget» weighs on neither the category nor the overall ceiling', async () => {
    mockBudgetDoc = {
      exists: true,
      data: () => ({
        items: [{ id: 'g', kind: 'expense', scope: 'category', period: 'monthly', categoryId: 'c1', categoryName: 'Spesa', amount: 1100, order: 0 }],
        overallMonthlyAmount: 1100,
      }),
    };
    const refunded = { data: () => ({ type: 'variable', categoryId: 'c1', amount: -200, excludeFromBudget: true, date: { toDate: () => new Date(2026, 5, 11) } }) };
    mockExpenseDocs = [expenseDoc(-1000, new Date(2026, 5, 10)), refunded];

    const data = await buildWeeklyBudgetData('u1', now);
    expect(data!.rows[0].spent).toBeCloseTo(1000);
    expect(data!.overall!.spent).toBeCloseTo(1000);
  });

  it('attaches the contributing expenses to a category budget that exceeded its limit', async () => {
    mockBudgetDoc = {
      exists: true,
      data: () => ({
        items: [{ id: 'cf', kind: 'expense', scope: 'category', period: 'monthly', categoryId: 'c1', categoryName: 'Cibo fuori', amount: 70, order: 0 }],
      }),
    };
    mockExpenseDocs = [
      expenseDoc(-100, new Date(2026, 5, 10), 'c1', 'variable', 'Cena con amici', 'Ristoranti'),
      expenseDoc(-63, new Date(2026, 5, 12), 'c1', 'variable', undefined, 'Fast food'),
    ];

    const data = await buildWeeklyBudgetData('u1', now);
    const row = data!.rows[0];
    expect(row.ratio).toBeGreaterThan(1); // 163 / 70
    expect(row.overspendExpenses).toHaveLength(2);
    // Sorted by absolute amount descending; note used as description, label as fallback.
    expect(row.overspendExpenses![0]).toMatchObject({ description: 'Cena con amici', subCategory: 'Ristoranti', amount: 100 });
    expect(row.overspendExpenses![1]).toMatchObject({ description: 'Cibo fuori', subCategory: 'Fast food', amount: 63 });

    const html = buildWeeklyBudgetEmailHtml(data!);
    expect(html).toContain('Cena con amici');
    expect(html).toContain('Ristoranti');
  });

  it('omits the subcategory for a subcategory-scoped budget (avoids repeating the budget title)', async () => {
    mockBudgetDoc = {
      exists: true,
      data: () => ({
        items: [{ id: 's', kind: 'expense', scope: 'subcategory', period: 'monthly', categoryId: 'c1', categoryName: 'Cibo', subCategoryId: 's1', subCategoryName: 'Ristoranti', amount: 50, order: 0 }],
      }),
    };
    mockExpenseDocs = [
      { data: () => ({ type: 'variable', categoryId: 'c1', subCategoryId: 's1', subCategoryName: 'Ristoranti', amount: -80, notes: 'Cena', date: { toDate: () => new Date(2026, 5, 10) } }) },
    ];

    const data = await buildWeeklyBudgetData('u1', now);
    expect(data!.rows[0].overspendExpenses![0]).toMatchObject({ description: 'Cena', amount: 80 });
    expect(data!.rows[0].overspendExpenses![0].subCategory).toBeUndefined();
  });

  it('does not attach expenses to a row that is only near its limit (ratio ≤ 1)', async () => {
    mockBudgetDoc = {
      exists: true,
      data: () => ({
        items: [{ id: 'g', kind: 'expense', scope: 'category', period: 'monthly', categoryId: 'c1', categoryName: 'Spesa', amount: 400, order: 0 }],
      }),
    };
    mockExpenseDocs = [expenseDoc(-360, new Date(2026, 5, 10))];

    const data = await buildWeeklyBudgetData('u1', now);
    expect(data!.rows[0].status).toBe('warning');
    expect(data!.rows[0].ratio).toBeLessThanOrEqual(1);
    expect(data!.rows[0].overspendExpenses).toBeUndefined();
  });

  it('never attaches a breakdown to the overall budget', async () => {
    mockBudgetDoc = {
      exists: true,
      data: () => ({ items: [], overallMonthlyAmount: 100 }),
    };
    mockExpenseDocs = [expenseDoc(-500, new Date(2026, 5, 10))];

    const data = await buildWeeklyBudgetData('u1', now);
    expect(data!.overall!.ratio).toBeGreaterThan(1);
    expect(data!.overall!.overspendExpenses).toBeUndefined();
  });

  it('renders an HTML email containing the budget label and header', async () => {
    mockBudgetDoc = {
      exists: true,
      data: () => ({
        items: [{ id: 'a', kind: 'expense', scope: 'category', period: 'annual', categoryId: 'c1', categoryName: 'Vacanze', amount: 2000, order: 0 }],
      }),
    };
    mockExpenseDocs = [expenseDoc(-500, new Date(2026, 4, 10))];

    const data = await buildWeeklyBudgetData('u1', now);
    const html = buildWeeklyBudgetEmailHtml(data!);
    expect(html).toContain('Stato dei budget');
    expect(html).toContain('Vacanze');
    expect(html).toContain('Budget annuali');
    // The email opens on a rule-generated verdict, like every other surface.
    expect(html).toMatch(/budget (è in linea|su \d+ (è|sono) in linea)|tetto del mese/);
  });

  it('states in the email that the amounts are month-to-date, not weekly', async () => {
    mockBudgetDoc = {
      exists: true,
      data: () => ({ items: [], overallMonthlyAmount: 2200 }),
    };
    mockExpenseDocs = [expenseDoc(-1800, new Date(2026, 5, 10))];

    const data = await buildWeeklyBudgetData('u1', now);
    const html = buildWeeklyBudgetEmailHtml(data!);
    // Each tile names its own window in its scope, with the month spelled out.
    expect(html).toMatch(/dal 1° [a-zà-ù]+ a oggi/);
    expect(html).toContain('nessun importo è settimanale');
    expect(html).not.toMatch(/proiezion|ritmo attuale/i);
    // And the verdict states where in the month we are, which is what makes the ceiling legible.
    expect(html).toMatch(/Al giorno/);
  });
});

describe('buildCommentContext', () => {
  const now = new Date(2026, 5, 15, 12); // June 15 2026 (30-day month)

  it('declares the monthly horizon of the overall budget, and no projection', async () => {
    // Reproduces the production error: the model called the overall figure a
    // year-end one because the prompt never said the ceiling was monthly.
    mockBudgetDoc = {
      exists: true,
      data: () => ({ items: [], overallMonthlyAmount: 2200 }),
    };
    mockExpenseDocs = [expenseDoc(-1800, new Date(2026, 5, 10))];

    const data = await buildWeeklyBudgetData('u1', now);
    const context = buildCommentContext(data!);

    expect(context).toContain('tetto MENSILE');
    expect(context).not.toMatch(/proiezion|ritmo/i);
    expect(context).toContain('dal 1° giugno a oggi');
    expect(context).toContain('giorno 15 di 30');
  });

  it('scopes annual budgets to the year and monthly budgets to the month', async () => {
    mockBudgetDoc = {
      exists: true,
      data: () => ({
        items: [
          { id: 'a', kind: 'expense', scope: 'category', period: 'annual', categoryId: 'c1', categoryName: 'Vacanze', amount: 2000, order: 0 },
          { id: 'b', kind: 'expense', scope: 'category', period: 'monthly', categoryId: 'c2', categoryName: 'Tecnologia', amount: 200, order: 1 },
        ],
      }),
    };
    mockExpenseDocs = [
      expenseDoc(-500, new Date(2026, 2, 10), 'c1'),
      expenseDoc(-150, new Date(2026, 5, 10), 'c2'),
    ];

    const data = await buildWeeklyBudgetData('u1', now);
    const context = buildCommentContext(data!);

    expect(context).toContain('Vacanze (budget di spesa ANNUALE): 500€ da inizio anno a oggi');
    expect(context).toContain('Tecnologia (budget di spesa MENSILE): 150€ dal 1° giugno a oggi');
  });
});

// The AI eval (scripts/aiEval.mts) freezes this very request: it must be what production sends.
describe('buildWeeklyBudgetPrompt', () => {
  it('carries the context, the word limit and the output budget of the contract', async () => {
    mockBudgetDoc = { exists: true, data: () => ({ items: [], overallMonthlyAmount: 2200 }) };
    mockExpenseDocs = [expenseDoc(-1800, new Date(2026, 5, 10))];
    const data = await buildWeeklyBudgetData('u1', new Date(2026, 5, 15, 12));

    const prompt = buildWeeklyBudgetPrompt(data!);

    expect(prompt.user).toContain(buildCommentContext(data!));
    expect(prompt.user).toContain('massimo 45 parole');
    expect(prompt.system).toContain('Rispondi solo in italiano');
    // 1500 of reasoning + 45 words × 1,8 × 2 of text (lib/server/llm/budget.ts).
    expect(prompt).toMatchObject({ wordLimit: 45, reasoningMaxTokens: 1500, maxTokens: 1662 });
  });
});

// The AI comment goes through the provider layer (lib/server/llm) to OpenRouter; `fetch` is the
// only thing simulated. What this pins: the email leaves in EVERY case, and the comment is in it
// only when the provider gave a usable answer.
describe('buildAndSendWeeklyBudget — the AI comment never blocks the email', () => {
  const now = new Date(2026, 5, 15, 12);
  const fetchMock = vi.fn();

  function completion(content: string) {
    return new Response(
      JSON.stringify({
        model: 'z-ai/glm-5.3-flash',
        choices: [{ finish_reason: 'stop', message: { content } }],
        usage: { prompt_tokens: 500, completion_tokens: 60, cost: 0.0001 },
      }),
      { status: 200 }
    );
  }

  beforeEach(() => {
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('RESEND_FROM_EMAIL', 'noreply@fenicottero.example');
    mockSentEmails.length = 0;
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockBudgetDoc = {
      exists: true,
      data: () => ({
        items: [{ id: 'g', kind: 'expense', scope: 'category', period: 'monthly', categoryId: 'c1', categoryName: 'Spesa', amount: 400, order: 0 }],
      }),
    };
    mockExpenseDocs = [expenseDoc(-360, new Date(2026, 5, 10))];
  });

  afterEach(() => {
    delete process.env.OPENROUTER_API_KEY;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('without OPENROUTER_API_KEY sends the email with no comment and no call', async () => {
    expect(await buildAndSendWeeklyBudget('u1', ['a@example.com'], now)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockSentEmails).toHaveLength(1);
    expect(mockSentEmails[0].html).not.toContain('Commento AI');
  });

  it("with a key puts the provider's answer in the email", async () => {
    process.env.OPENROUTER_API_KEY = 'or-test';
    fetchMock.mockResolvedValue(completion('La Spesa è al 90% del limite: ornitorinco.'));
    expect(await buildAndSendWeeklyBudget('u1', ['a@example.com'], now)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.model).toBe('z-ai/glm-5.3-flash');
    // 1500 of reasoning + 45 words × 1,8 × 2 of text (lib/server/llm/budget.ts).
    expect(body.max_tokens).toBe(1662);
    expect(body.reasoning).toEqual({ exclude: true, max_tokens: 1500 });
    expect(mockSentEmails[0].html).toContain('Commento AI');
    expect(mockSentEmails[0].html).toContain('ornitorinco');
  });

  it('a provider failure still sends the email, without the comment', async () => {
    process.env.OPENROUTER_API_KEY = 'or-test';
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    expect(await buildAndSendWeeklyBudget('u1', ['a@example.com'], now)).toBe(true);
    expect(mockSentEmails).toHaveLength(1);
    expect(mockSentEmails[0].html).not.toContain('Commento AI');
  });
});
