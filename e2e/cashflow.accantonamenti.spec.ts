/**
 * Accantonamenti in a real browser (doc/guide/accantonamenti.md, D-CF43), at 1440 on the base account.
 *
 * One life, step by step, each read back from Firestore: 413 € set aside for Casa (no account moves), a 300 €
 * expense that uses them (the account pays 300 €, the month counts nothing) and moves the 113 € left to
 * Alimentari, the refusal to delete what is in use, the moved part turned into savings, and the expense
 * deleted (the account is paid back, the accantonamento is open again). The arithmetic belongs to Vitest
 * (`provisions.test.ts`). Decoy notes, absent from the seed; every row it writes is removed.
 */
import { test, expect, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const ACCOUNT = 'seed-cash';
const ACCRUAL = 'Polizza Fenicottero';
const EXPENSE = 'Premio Fenicottero';

test.describe.configure({ mode: 'serial' });

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app);
}
const planted = async () => {
  const rows = await (await admin()).collection('expenses').where('userId', '==', UID).where('notes', 'in', [ACCRUAL, EXPENSE]).get();
  return rows.docs.map((doc) => ({ id: doc.id, ...doc.data() }) as Record<string, unknown> & { id: string });
};
const balance = async () => (await (await admin()).collection('assets').doc(ACCOUNT).get()).data()!.quantity as number;

let start = 0;
async function cleanup() {
  const db = await admin();
  for (const row of await planted()) await db.collection('expenses').doc(row.id).delete();
}
test.beforeAll(async () => {
  await cleanup();
  start = await balance();
});
test.afterAll(async () => {
  await cleanup();
  await (await admin()).collection('assets').doc(ACCOUNT).update({ quantity: start });
});

const tile = (page: Page) => page.getByRole('region', { name: 'Accantonamenti', exact: true });

async function openTracking(page: Page) {
  await page.goto('/dashboard/cashflow', { waitUntil: 'load' });
  await page.getByRole('region', { name: 'Movimenti' }).waitFor({ timeout: 60_000 });
}

async function openForm(page: Page, type: RegExp) {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('cashflow:add-expense')));
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: type }).click();
  return dialog;
}

/** The category is the app's combobox: its options are plain rows of the dialog, not `option`s. */
async function chooseCategory(page: Page, name: string) {
  const dialog = page.getByRole('dialog');
  await dialog.locator('#categoryId').click();
  await dialog.getByPlaceholder('Cerca...').fill(name);
  await dialog.getByText(name, { exact: true }).last().click();
}

async function choose(page: Page, trigger: string, option: string) {
  await page.getByRole('dialog').locator(trigger).click();
  await page.getByRole('option', { name: option }).first().click();
}

test('setting aside counts in the month and moves no account', async ({ page }) => {
  test.setTimeout(60_000);
  await openTracking(page);
  await expect(tile(page)).toHaveCount(0);
  const dialog = await openForm(page, /^Accantonamento/);
  for (const absent of ['#linkedCashAssetId', '#fee', '#isRecurring', '#isInstallment']) await expect(dialog.locator(absent)).toHaveCount(0);
  await dialog.locator('#amount').fill('413');
  await chooseCategory(page, 'Casa');
  await dialog.locator('#notes').fill(ACCRUAL);
  await dialog.getByRole('button', { name: /^(Salva|Crea|Aggiungi)/ }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });

  await expect(tile(page)).toContainText(ACCRUAL);
  const [row] = await planted();
  expect(row).toMatchObject({ type: 'variable', amount: -413, provision: 'accrual' });
  expect(row).not.toHaveProperty('linkedCashAssetId');
  expect(await balance()).toBeCloseTo(start, 2);
});

test('the expense that arrives pays the whole from the account, counts nothing and moves the rest', async ({ page }) => {
  test.setTimeout(60_000);
  await openTracking(page);
  const dialog = await openForm(page, /^Spesa/);
  await dialog.locator('#amount').fill('300');
  await chooseCategory(page, 'Alimentari');
  await expect(dialog.locator('[data-provision-use]')).toHaveCount(0);
  await chooseCategory(page, 'Casa');
  await choose(page, '#linkedCashAssetId', 'Conto Corrente');
  await dialog.locator('#notes').fill(EXPENSE);
  await dialog.getByRole('checkbox', { name: new RegExp(ACCRUAL) }).check();
  await expect(dialog.locator('[data-provision-summary]')).toContainText('niente conta');
  const leftover = dialog.locator('[data-provision-leftover]');
  await expect(leftover).toContainText(/Avanzano 113/);
  await leftover.getByRole('radio', { name: 'Sposta' }).click();
  await choose(page, '#provisionMoveTarget', 'Alimentari');
  await dialog.getByRole('button', { name: /^(Salva|Crea|Aggiungi)/ }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  await expect(tile(page)).toContainText('Alimentari');

  const rows = await planted();
  const casa = rows.find((row) => row.provision === 'accrual' && row.categoryName === 'Casa')!;
  expect(casa.amount).toBe(-300);
  expect(rows.find((row) => row.provision === 'accrual' && row.categoryName === 'Alimentari')!.amount).toBe(-113);
  expect(rows.find((row) => row.provision === 'use')).toMatchObject({ amount: 0, cashAmount: -300, provisionUses: [{ expenseId: casa.id, amount: 300 }] });
  expect(await balance()).toBeCloseTo(start - 300, 2);

  const feed = page.getByRole('region', { name: 'Movimenti' });
  await expect(feed.getByText(/300\s€ da accantonamento/)).toBeVisible();
});

test('a covered expense opens on its price: a higher one counts the difference and moves the account by it', async ({ page }) => {
  test.setTimeout(60_000);
  await openTracking(page);
  const edit = async (from: string, to: string) => {
    await page.getByRole('region', { name: 'Movimenti' }).getByRole('button', { name: `Modifica ${EXPENSE}` }).click({ force: true });
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('#amount')).toHaveValue(from);
    await expect(dialog.getByRole('checkbox', { name: new RegExp(ACCRUAL) }).first()).toBeChecked();
    await dialog.locator('#amount').fill(to);
    await dialog.getByRole('button', { name: /^(Salva|Aggiorna)/ }).click();
    await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  };
  await edit('300', '350');
  expect((await planted()).find((row) => row.provision === 'use')).toMatchObject({ amount: -50, cashAmount: -350 });
  expect(await balance()).toBeCloseTo(start - 350, 2);
  await edit('350', '300');
  expect((await planted()).find((row) => row.provision === 'use')).toMatchObject({ amount: 0, cashAmount: -300 });
  expect(await balance()).toBeCloseTo(start - 300, 2);
});

test('what is in use is not deleted; the rest becomes savings; the expense deleted opens it again', async ({ page }) => {
  test.setTimeout(60_000);
  await openTracking(page);
  await page.getByRole('region', { name: 'Movimenti' }).getByRole('tab', { name: 'Tabella' }).click();
  const table = page.getByRole('region', { name: 'Movimenti' }).getByRole('table');
  const line = (note: string, category: string) => table.getByRole('row').filter({ hasText: note }).filter({ hasText: category });

  await line(ACCRUAL, 'Casa').getByRole('button', { name: /^Elimina/ }).click();
  await line(ACCRUAL, 'Casa').getByRole('button', { name: /^Premi di nuovo/ }).click();
  await expect(page.getByText(/Lo usa la spesa «Premio Fenicottero»/)).toBeVisible();

  await tile(page).getByRole('button', { name: new RegExp(ACCRUAL) }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: 'Rendi risparmio' }).click();
  await dialog.getByRole('button', { name: 'Rendi risparmio' }).click();
  await expect(tile(page)).toHaveCount(0, { timeout: 20_000 });

  await line(EXPENSE, 'Casa').getByRole('button', { name: /^Elimina/ }).click();
  await line(EXPENSE, 'Casa').getByRole('button', { name: /^Premi di nuovo/ }).click();
  await expect(tile(page)).toContainText(/300/, { timeout: 20_000 });
  expect((await planted()).map((row) => [row.provision, row.amount])).toEqual([['accrual', -300]]);
  expect(await balance()).toBeCloseTo(start, 2);
});
