/**
 * Salvadanai (doc/guide/salvadanai.md, D-CF56): an income put in one and a spending paid from it
 * are rows of Movimenti in a colour and with a chip of their own, and none moves the month's three figures.
 * What was already there is the salvadanaio's own starting money, no movement. The account is planted, all is removed.
 */
import { test, expect, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const OWNER = 'test-user-1';
const ACCOUNT = 'e2e-conto-salvadanaio';

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT });
  return getFirestore(app);
}
const balance = async () => (await (await admin()).collection('assets').doc(ACCOUNT).get()).data()?.quantity;

async function clean() {
  const db = await admin();
  await db.collection('savingsJars').doc(OWNER).delete();
  await db.collection('assets').doc(ACCOUNT).delete();
}

test.beforeEach(async () => {
  await clean();
  const now = new Date();
  await (await admin()).collection('assets').doc(ACCOUNT).set({
    userId: OWNER, name: 'Conto Ornitorinco', ticker: 'ORNI', type: 'cash', assetClass: 'cash', currency: 'EUR', quantity: 2000, currentPrice: 1,
    lastPriceUpdate: now, createdAt: now, updatedAt: now,
  });
});
test.afterEach(clean);

const figures = (page: Page) => page.getByRole('heading', { name: /entrate, uscite e risparmio$/ }).locator('..');

async function openPicker(page: Page, card: RegExp) {
  await page.getByRole('button', { name: 'Nuova Spesa' }).click();
  await page.getByRole('dialog').getByRole('radio', { name: card }).click();
  return page.getByRole('dialog');
}

test('income and spending of a salvadanaio stay out of the month', async ({ page }) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(15_000);
  page.setDefaultNavigationTimeout(60_000); // a cold dev server compiles the page first
  await page.emulateMedia({ reducedMotion: 'reduce' }); // the figures are read once, never mid count-up
  await page.goto('/dashboard/cashflow');
  await expect(figures(page)).toContainText('€', { timeout: 30_000 });
  const before = await figures(page).innerText();

  // An income, into a new salvadanaio that already held money.
  let dialog = await openPicker(page, /^Entrata/);
  await dialog.getByRole('radio', { name: 'Nel salvadanaio' }).click();
  await dialog.getByLabel('Nome del salvadanaio').fill('Viaggio');
  await dialog.getByLabel('Quanto c’è già (€)').fill('1000');
  await dialog.getByLabel(/^Importo/).fill('50');
  await dialog.getByLabel(/^Note/).fill('Regalo Ornitorinco');
  await dialog.getByRole('button', { name: 'Registra' }).click();
  await expect(dialog).toBeHidden();
  const tile = page.locator('[data-savings-jars]');
  await expect(tile).toContainText('1.050,00');

  // The «Salvadanaio» card only creates one, with or without money already in it.
  dialog = await openPicker(page, /^Salvadanaio/);
  await expect(dialog.getByLabel(/^Importo/)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Crea', exact: true }).click();
  await expect(dialog).toContainText('Dai un nome al salvadanaio.');
  await dialog.getByLabel(/^Nome/).fill('Bicicletta');
  await dialog.getByRole('button', { name: 'Crea', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(tile.getByRole('button', { name: /Bicicletta/ })).toContainText('ancora vuoto');

  // A spending: more than there is is refused in words, the right one goes through.
  dialog = await openPicker(page, /^Spesa/);
  await dialog.getByRole('radio', { name: 'Dal salvadanaio' }).click();
  await dialog.getByLabel(/^Importo/).fill('5000');
  await dialog.getByLabel(/^Note/).fill('Biglietti Ornitorinco');
  await dialog.getByRole('button', { name: 'Registra' }).click();
  await expect(dialog).toContainText('ci sono 1.050,00');
  await dialog.getByLabel(/^Importo/).fill('100');
  await dialog.getByRole('button', { name: 'Registra' }).click();
  await expect(dialog).toBeHidden();
  await expect(tile).toContainText('950,00');

  // The month never moved, and the rows are there, marked.
  expect(await figures(page).innerText()).toBe(before);
  await expect(page.getByText('Regalo Ornitorinco')).toBeVisible();
  await expect(page.getByText('Nel salvadanaio', { exact: true })).toHaveCount(1);
  await expect(page.getByText('Dal salvadanaio', { exact: true })).toHaveCount(1);

  // A «Dai risparmi» movement recorded before D-CF60 can still be deleted: the money is back on the account.
  const db = await admin();
  const saved = (await db.collection('savingsJars').doc(OWNER).get()).data()!;
  const old = { id: 'vecchio', jarId: saved.jars[0].id, kind: 'savings', amount: 200, date: saved.movements[0].date, accountId: ACCOUNT, createdAt: saved.movements[0].createdAt };
  await db.collection('savingsJars').doc(OWNER).update({ movements: [...saved.movements, old] });
  await page.goto('/dashboard/cashflow');
  await expect(tile).toContainText('1.150,00', { timeout: 30_000 });
  await tile.getByRole('button', { name: /Viaggio/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Dai risparmi/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Elimina' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Conferma' }).click();
  await expect(tile).toContainText('950,00');
  expect(await balance()).toBe(2200);
});
