import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/config', () => ({ auth: { currentUser: null }, db: {} }));
vi.mock('@/lib/firebase/admin', async () => (await import('./helpers/adminFake')).adminModule);
vi.mock('@/lib/services/dashboardOverviewInvalidation.server', () => ({ invalidateDashboardOverviewSummaryServer: vi.fn(async () => undefined) }));

import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import { fake } from './helpers/adminFake';
import { changeSavingsJars, getSavingsJars } from '@/lib/server/savingsJars';
import { savingsJarsChangeSchema } from '@/lib/server/validation';
import { describeDayTotal } from '@/lib/utils/movementGroups';
import { buildReturnFlowAdjustments, returnFlowTokens } from '@/lib/utils/returnFlows';
import { groupExpensesByCostCenter } from '@/lib/utils/costCenterUtils';
import { isJarRow, jarChip, jarWithdrawals, summarizeJars, toCenterJarRows, toJarRows, withCostCenter } from '@/lib/utils/savingsJars';
import type { CostCenter } from '@/types/costCenters';
import type { JarMovementInput, NewJarMovementKind, SavingsJarsDocument } from '@/types/savingsJars';

const OWNER = 'owner';
type NewMovement = Omit<JarMovementInput, 'jarId' | 'kind'> & { kind: NewJarMovementKind };
const movement = (over: Partial<NewMovement> = {}): NewMovement => ({ kind: 'income', amount: 50, date: '2026-03-10', ...over });
const savings = (over: Partial<JarMovementInput> = {}) => ({ kind: 'savings' as const, amount: 200, date: '2026-03-10', accountId: 'conto', ...over });
const create = (over: Parameters<typeof movement>[0] | null = null, opening = 1000) =>
  changeSavingsJars(OWNER, { action: 'add', jar: { create: { name: 'Viaggio', opening } }, movement: over ? movement(over) : null });
const add = (id: string, over: Parameters<typeof movement>[0]) => changeSavingsJars(OWNER, { action: 'add', jar: { id }, movement: movement(over) });
/** A «Dai risparmi» movement recorded before D-CF60: no write makes a new one. */
const plantSavings = async (amount: number, date = '2026-03-10') => {
  const document = await getSavingsJars(OWNER);
  fake.set(`savingsJars/${OWNER}`, { ...document, movements: [...document.movements, { id: 'vecchio', jarId: document.jars[0].id, kind: 'savings', amount, date, accountId: 'conto', createdAt: '2026-03-10T10:00:00.000Z' }] });
  fake.set('assets/conto', { userId: OWNER, type: 'cash', currency: 'EUR', quantity: 2000 - amount });
  return getSavingsJars(OWNER);
};
const balanceOf = (document: SavingsJarsDocument) => summarizeJars(document)[0].balance;
const account = () => fake.get('assets/conto')?.quantity;

beforeEach(() => {
  fake.reset();
  fake.set('assets/conto', { userId: OWNER, type: 'cash', currency: 'EUR', quantity: 2000 });
});

describe('the salvadanai', () => {
  it('start from what was already there, with no movement', async () => {
    const document = await create();
    expect(document.movements).toEqual([]);
    expect(balanceOf(document)).toBe(1000);
    expect(await getSavingsJars(OWNER)).toMatchObject({ jars: [{ name: 'Viaggio', opening: 1000 }] });
  });

  it('an income goes in and a spending comes out, and no account moves', async () => {
    const { jars } = await create({ amount: 50 });
    const document = await add(jars[0].id, { kind: 'spending', amount: 300.1 });
    expect(balanceOf(document)).toBe(749.9);
    expect(account()).toBe(2000);
  });

  it('savings leave their account; an edit moves the difference and a delete gives it back', async () => {
    const { jars } = await create();
    let document = await plantSavings(500);
    expect([balanceOf(document), account()]).toEqual([1500, 1500]);
    const [{ id }] = document.movements;
    document = await changeSavingsJars(OWNER, { action: 'updateMovement', id, movement: { ...savings(), jarId: jars[0].id } });
    expect([balanceOf(document), account()]).toEqual([1200, 1800]);
    document = await changeSavingsJars(OWNER, { action: 'updateMovement', id, movement: { ...movement({ amount: 200 }), jarId: jars[0].id } });
    expect([balanceOf(document), account()]).toEqual([1200, 2000]);
    expect(document.movements[0].accountId).toBeUndefined();
    // An income is never turned into money taken from an account (D-CF60).
    await expect(changeSavingsJars(OWNER, { action: 'updateMovement', id, movement: { ...savings(), jarId: jars[0].id } })).rejects.toMatchObject({ status: 422 });
    await changeSavingsJars(OWNER, { action: 'deleteMovement', id });
    await plantSavings(500);
    document = await changeSavingsJars(OWNER, { action: 'deleteMovement', id });
    expect([balanceOf(document), account()]).toEqual([1000, 2000]);
  });

  it('gives back nothing to an account deleted since, and still lets the movement go', async () => {
    await create();
    const { movements } = await plantSavings(500);
    fake.set('assets/conto', { userId: 'other', type: 'cash', quantity: 7 });
    expect((await changeSavingsJars(OWNER, { action: 'deleteMovement', id: movements[0].id })).movements).toEqual([]);
    expect(account()).toBe(7);
  });

  it('refuses, writing nothing', async () => {
    const { jars } = await create({ amount: 50 });
    const [{ id }] = jars;
    const before = await plantSavings(5);
    fake.set('assets/altrui', { userId: 'other', type: 'cash', quantity: 100 });
    fake.set('assets/dollari', { userId: OWNER, type: 'cash', currency: 'USD', quantity: 100 });
    await expect(add(id, { kind: 'spending', amount: 1055.01 })).rejects.toMatchObject({ status: 422, userMessage: expect.stringMatching(/ci sono 1\.055,00\s€/) });
    for (const accountId of [undefined, 'altrui', 'dollari']) {
      await expect(changeSavingsJars(OWNER, { action: 'updateMovement', id: 'vecchio', movement: { ...savings({ accountId }), jarId: id } })).rejects.toMatchObject({ status: 422 });
    }
    await expect(add(id, { date: '2099-01-01' })).rejects.toMatchObject({ status: 422 });
    await expect(add('manca', {})).rejects.toMatchObject({ status: 404 });
    await expect(create()).rejects.toMatchObject({ status: 422 });
    expect(await getSavingsJars(OWNER)).toEqual(before);
    expect(fake.get('assets/altrui')?.quantity).toBe(100);
  });

  it('an income already spent cannot be taken away', async () => {
    const { jars, movements } = await create({ amount: 50 }, 0);
    await add(jars[0].id, { kind: 'spending', amount: 40 });
    await expect(changeSavingsJars(OWNER, { action: 'deleteMovement', id: movements[0].id })).rejects.toMatchObject({ status: 422 });
  });

  it('a deleted jar takes its movements along and leaves the accounts alone', async () => {
    const { jars } = await create();
    await plantSavings(500);
    expect(await changeSavingsJars(OWNER, { action: 'deleteJar', id: jars[0].id })).toEqual({ jars: [], movements: [] });
    expect(account()).toBe(1500);
  });

  it('the schema takes the writes of the form and nothing else', () => {
    expect(savingsJarsChangeSchema.safeParse({ action: 'add', jar: { id: 'j' }, movement: movement() }).success).toBe(true);
    expect(savingsJarsChangeSchema.safeParse({ action: 'add', jar: { id: 'j' }, movement: { ...movement(), amount: -5 } }).success).toBe(false);
    // An income alone fills a salvadanaio (D-CF60).
    expect(savingsJarsChangeSchema.safeParse({ action: 'add', jar: { id: 'j' }, movement: savings() }).success).toBe(false);
    expect(savingsJarsChangeSchema.safeParse({ action: 'add', jar: { id: 'j' }, movement: { ...movement(), userId: 'x' } }).success).toBe(false);
  });
});

describe('their rows in Movimenti', () => {
  it('are named, marked and worth nothing in any sum of the list', async () => {
    const { jars } = await create({ amount: 50, note: 'Regalo' });
    const rows = toJarRows(await add(jars[0].id, { kind: 'spending', amount: 20 }), OWNER);
    expect(rows.every(isJarRow)).toBe(true);
    expect(rows.map((row) => [row.notes, jarChip(row), row.jarName])).toEqual([
      ['Regalo', 'Nel salvadanaio', 'Viaggio'],
      ['Spesa', 'Dal salvadanaio', 'Viaggio'],
    ]);
    expect(describeDayTotal(rows)).toBe(describeDayTotal([]));
  });
});

describe('a movement with a cost center', () => {
  it('is an income or a spending of the center, and still nothing in Movimenti', async () => {
    const { jars } = await create({ amount: 50, note: 'Regalo', costCenterId: 'nozze' });
    await plantSavings(500);
    await changeSavingsJars(OWNER, { action: 'updateMovement', id: 'vecchio', movement: { ...savings({ costCenterId: 'nozze' }), jarId: jars[0].id } });
    const document = await add(jars[0].id, { kind: 'spending', amount: 20, costCenterId: 'nozze' });
    // Taken from an account it is neither an income nor a spending: the server stores no center on it.
    expect(document.movements.map((entry) => entry.costCenterId)).toEqual(['nozze', undefined, 'nozze']);

    const center = { id: 'nozze' } as CostCenter;
    const { nozze } = groupExpensesByCostCenter(toCenterJarRows(document, OWNER), [center]);
    expect(nozze.income.map((row) => row.amount)).toEqual([50]);
    expect(nozze.spending.map((row) => [row.amount, row.type, row.subCategoryName])).toEqual([[-20, 'variable', 'Viaggio']]);
    expect(nozze.linkedCount).toBe(2);
    expect(toJarRows(document, OWNER).every((row) => row.type === 'transfer')).toBe(true);
  });

  it('is unlinked and linked back with everything else as it was', async () => {
    const { jars, movements } = await create({ amount: 50, note: 'Regalo', costCenterId: 'nozze' });
    const unlinked = await changeSavingsJars(OWNER, { action: 'updateMovement', id: movements[0].id, movement: withCostCenter(movements[0], undefined) });
    expect(unlinked.movements[0]).toMatchObject({ jarId: jars[0].id, amount: 50, note: 'Regalo' });
    expect(unlinked.movements[0].costCenterId).toBeUndefined();
    const back = await changeSavingsJars(OWNER, { action: 'updateMovement', id: movements[0].id, movement: withCostCenter(unlinked.movements[0], 'nozze') });
    expect(back.movements).toEqual(movements);
    expect(savingsJarsChangeSchema.safeParse({ action: 'updateMovement', id: movements[0].id, movement: withCostCenter(movements[0], 'nozze') }).success).toBe(true);
  });
});

describe('the returns', () => {
  it('read the savings put away as a withdrawal, never as a loss', async () => {
    await create({ amount: 50 });
    const document = await plantSavings(500, '2026-03-12');
    const context = { dividends: [], trades: [], excludedAssetIds: [], jarWithdrawals: jarWithdrawals(document) };
    const adjustments = buildReturnFlowAdjustments([], context, undefined, new Date('2026-01-01'), new Date('2026-12-31'));
    expect([...adjustments]).toEqual([['2026-03', { cashflowAdjustment: -500, measuredAdjustment: 0 }]]);
    expect(returnFlowTokens(context, null)).not.toEqual(returnFlowTokens({ ...context, jarWithdrawals: [] }, null));
  });
});

/** The document is read by these files alone: a total, an email or the FIRE that starts to must be added on purpose. */
const ALLOWED = [
  /^(types|lib\/utils)\/savingsJars\.ts$/,
  /^lib\/server\/(savingsJars|validation)\.ts$/,
  /^lib\/hooks\/(useSavingsJars|usePerformanceData)\.ts$/,
  /^lib\/services\/(savingsJarService|performanceService|pdfDataService)\.ts$/, // the returns: a withdrawal
  /^lib\/server\/monthlyEmailService\.ts$/,
  /^lib\/constants\/persistCache\.ts$/,
  /^lib\/query\/queryKeys\.ts$/,
  /^lib\/utils\/returnFlows\.ts$/, // names it in a comment
  /^app\/api\/savings-jars\//,
  /^components\/savings-jars\//,
  /^components\/expenses\/(ExpenseDialog|ExpenseTable)\.tsx$/,
  /^components\/cashflow\/(ExpenseTrackingTab|TransactionFeed|CompactExpenseRow)\.tsx$/,
  /^components\/cashflow\/(CostCentersTab|CostCenterDetail|cost-centers\/tiles\/MovimentiTile)\.tsx$/, // D-CF59
];
const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return filesUnder(full);
    return /\.tsx?$/.test(entry) ? [relative(join(__dirname, '..'), full)] : [];
  });

it('nothing else reads the salvadanai', () => {
  const readers = ['app', 'components', 'lib', 'types']
    .flatMap((dir) => filesUnder(join(__dirname, '..', dir)))
    .filter((file) => /savingsJars?\b|savings-jars/i.test(readFileSync(join(__dirname, '..', file), 'utf-8')));
  expect(readers.filter((file) => !ALLOWED.some((pattern) => pattern.test(file)))).toEqual([]);
});
