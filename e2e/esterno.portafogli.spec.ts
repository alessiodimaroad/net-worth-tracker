/**
 * A portfolio OUTSIDE the wealth in a real browser (doc/portafogli/README.md § Fase 2), at 1440 on the
 * portfolios' account. One journey: created with the switch off, its instrument, the five past expenses linked,
 * a new expense that proposes itself, a sale typed on the page, an expense deleted. The market is the closes
 * the seed cached (100 € until yesterday, then 125 €). The arithmetic belongs to Vitest; here the wiring, and
 * that the figures of the wealth never move.
 */
import { spawnSync } from 'node:child_process';
import { test, expect, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';
const UID = 'portafogli-user';
const NOTE = 'Regalo Fenicottero';

test.describe.configure({ mode: 'serial' });

const seedData = () => {
  const run = spawnSync('npm', ['run', 'e2e:seed:portafogli', '--', 'data'], { shell: true });
  if (run.status !== 0) throw new Error(String(run.stderr));
};
test.beforeAll(seedData);
test.afterAll(seedData);

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  return getFirestore(getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT }));
}
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: false });
}
const verdict = (page: Page) => page.getByRole('region', { name: 'Verdetto di Regalo' });
const tile = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const rows = (page: Page) => page.locator('[data-trade]');

async function openGift(page: Page) {
  await page.goto('/dashboard/allocation', { waitUntil: 'load' });
  await tile(page, 'Fuori dal tuo patrimonio').getByRole('link', { name: /Regalo/ }).click({ timeout: 60_000 });
  await expect(verdict(page)).toBeVisible({ timeout: 60_000 });
}
/** What the wealth says of itself: the total on Patrimonio, and Allocazione's own verdict. */
async function wealth(page: Page): Promise<string[]> {
  await page.goto('/dashboard/assets', { waitUntil: 'load' });
  const total = page.getByText(/61\.000/).first();
  await expect(total).toBeVisible({ timeout: 60_000 });
  await page.goto('/dashboard/allocation', { waitUntil: 'load' });
  const allocation = page.getByRole('region', { name: "Verdetto sull'allocazione" });
  await expect(allocation).toBeVisible({ timeout: 60_000 });
  return [await allocation.innerText(), await page.getByRole('region', { name: 'Per classe' }).innerText()];
}

let before: string[] = [];

test('created with the switch off, it opens on a page of its own', async ({ page }) => {
  before = await wealth(page);
  await expect(tile(page, 'Fuori dal tuo patrimonio')).toHaveCount(0);

  await page.goto('/dashboard/allocation?tab=strategia', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Crea un portafoglio' }).click({ timeout: 60_000 });
  const dialog = page.getByRole('dialog', { name: 'Nuovo portafoglio' });
  await dialog.getByLabel('Nome').fill('Regalo');
  await dialog.getByRole('switch', { name: 'Fa parte del mio patrimonio' }).click();
  await expect(dialog.getByText(/Non conterà mai in patrimonio/)).toBeVisible();
  await dialog.getByRole('combobox', { name: 'Parti da' }).click();
  await page.getByRole('option', { name: 'Da zero' }).click();
  await dialog.getByRole('button', { name: 'Aggiungi', exact: true }).click();
  await dialog.getByLabel('Azioni, percentuale').fill('100');
  await shot(page, 'x1-nuovo');
  await dialog.getByRole('button', { name: 'Crea portafoglio' }).click();
  await expect(page).toHaveURL(/\/allocation\/external\//, { timeout: 30_000 });
  await expect(verdict(page)).toContainText('Regalo è ancora vuoto', { timeout: 60_000 });
});

test('five past expenses become quote at the price of their day', async ({ page }) => {
  await openGift(page);
  await page.getByRole('button', { name: 'Aggiungi lo strumento' }).click();
  const instrument = page.getByRole('dialog', { name: 'Aggiungi uno strumento' });
  await instrument.getByLabel('Nome').fill('Azionario Fenicottero');
  await instrument.getByLabel(/Ticker/).fill('fen.mi');
  await instrument.getByRole('button', { name: 'Aggiungi', exact: true }).click();
  await expect(instrument).toBeHidden({ timeout: 30_000 });

  await page.getByRole('button', { name: 'Collega le spese' }).first().click();
  const link = page.getByRole('dialog', { name: 'Collega le spese' });
  await link.getByLabel('Categoria', { exact: true }).click();
  await page.getByRole('option', { name: 'Altro' }).click();
  await expect(link.getByRole('list', { name: 'Spese trovate' }).getByRole('listitem')).toHaveCount(6);
  await link.getByLabel('Sottocategoria').click();
  await page.getByRole('option', { name: 'Regalo' }).click();
  await link.getByRole('button', { name: 'Seleziona tutte (5)' }).click();
  await shot(page, 'x2-collega');
  await link.getByRole('button', { name: 'Salva (5)' }).click();
  await expect(link).toBeHidden({ timeout: 30_000 });

  // 5 × 150 € at 100 € = 7,5 quote, at 125 € = 937,50 €.
  await expect(verdict(page)).toContainText('Regalo vale 938 €');
  await expect(verdict(page)).toContainText('+188 € (+25,0%)');
  await expect(rows(page)).toHaveCount(5);
  await shot(page, 'x3-pagina');
});

test('a new expense in that sub-category proposes itself, and buys', async ({ page }) => {
  await page.goto('/dashboard/cashflow', { waitUntil: 'load' });
  await page.getByRole('region', { name: 'Movimenti' }).waitFor({ timeout: 60_000 });
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('cashflow:add-expense')));
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /^Spesa/ }).click();
  await dialog.locator('#amount').fill('200');
  const payment = dialog.getByRole('combobox', { name: 'Versamento per' });
  await expect(payment).toContainText('Nessuno');
  await dialog.locator('#categoryId').click();
  await dialog.getByPlaceholder('Cerca...').fill('Altro');
  await dialog.getByText('Altro', { exact: true }).last().click();
  await expect(payment).toContainText('Nessuno');
  await dialog.locator('#subCategoryId').click();
  await dialog.getByText('Regalo', { exact: true }).last().click();
  await expect(payment).toContainText('Regalo · Azionario Fenicottero');
  await dialog.locator('#notes').fill(NOTE);
  await payment.scrollIntoViewIfNeeded();
  await shot(page, 'x4-spesa');
  await dialog.getByRole('button', { name: /^(Salva|Crea|Aggiungi)/ }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });

  await openGift(page);
  // Today's close is not there yet: the 200 € wait in liquidity.
  await expect(rows(page)).toHaveCount(6);
  await expect(rows(page).first()).toContainText('aspetta il prezzo di borsa');
  await expect(verdict(page)).toContainText('Regalo vale 1.138 €');
});

test('a sale stays inside, and never takes more than there is', async ({ page }) => {
  await openGift(page);
  await page.getByRole('button', { name: 'Registra un’operazione' }).click();
  const dialog = page.getByRole('dialog', { name: 'Registra un’operazione' });
  await dialog.getByRole('radio', { name: 'Vendita' }).click();
  await expect(dialog.getByLabel('Prezzo, in euro')).toHaveValue('125');
  await dialog.getByLabel('Quote', { exact: true }).fill('9');
  await dialog.getByRole('button', { name: 'Registra', exact: true }).click();
  await expect(dialog.getByText(/venderesti più quote/)).toBeVisible();
  await dialog.getByLabel('Quote', { exact: true }).fill('2');
  await dialog.getByRole('button', { name: 'Registra', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(rows(page)).toHaveCount(7);
  await expect(verdict(page)).toContainText('Regalo vale 1.138 €');
  const linked = await (await admin()).collection('expenses').where('userId', '==', UID).get();
  expect(linked.size).toBe(7); // five gifts, the lunch, the one just made: the sale made none
  await shot(page, 'x5-vendita');
});

test('the expense deleted takes its purchase away, and the wealth never moved', async ({ page }) => {
  const db = await admin();
  const [made] = (await db.collection('expenses').where('userId', '==', UID).where('notes', '==', NOTE).get()).docs;
  expect(made.data()).toMatchObject({ amount: -200, subCategoryName: 'Regalo' });
  await made.ref.delete();
  await openGift(page);
  await expect(rows(page)).toHaveCount(6);
  await expect(verdict(page)).toContainText('Regalo vale 938 €');

  expect(await wealth(page)).toEqual(before);
  await expect(tile(page, 'Fuori dal tuo patrimonio')).toContainText('938 €');
  await tile(page, 'Fuori dal tuo patrimonio').scrollIntoViewIfNeeded();
  await shot(page, 'x6-allocazione');
});
