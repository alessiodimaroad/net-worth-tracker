/**
 * Buoni pasto (owner, 2026-12-24; lib/utils/mealVouchers.ts), in a real browser: an account that exists already becomes one of
 * vouchers from its dialog, Cashflow says how many are left, and after a change of value the vouchers credited later are
 * counted apart. The arithmetic is Vitest's (`mealVouchers`). An account and a row of its own, removed at the end.
 */
import { test, expect } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

const UID = 'test-user-1';
const ACCOUNT = 'e2e-buoni-account';
const CREDIT = 'e2e-buoni-credit';

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  return getFirestore(getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT }));
}

test('an existing account becomes one of vouchers, and a new value counts the later credits apart', async ({ page }) => {
  test.setTimeout(120_000);
  const db = await admin();
  const now = new Date();
  const account = db.collection('assets').doc(ACCOUNT);
  const balance = page.getByRole('group', { name: 'Buoni pasto' }).filter({ visible: true });
  const openAccount = async () => {
    await page.goto('/dashboard/assets', { waitUntil: 'load' });
    await page.getByRole('button', { name: /^Ticket Ornitorinco/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
    await page.getByRole('dialog').getByRole('button', { name: 'Modifica', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Sono buoni pasto')).toBeVisible();
    return dialog;
  };
  try {
    await account.set({
      userId: UID, ticker: 'CASH', name: 'Ticket Ornitorinco', type: 'cash', assetClass: 'cash', currency: 'EUR', quantity: 220, currentPrice: 1,
      isLiquid: true, autoUpdatePrice: false, lastPriceUpdate: now, createdAt: now, updatedAt: now,
    });

    let dialog = await openAccount();
    await dialog.getByLabel('Sono buoni pasto').click();
    // Refused without a value, in the form.
    await dialog.getByRole('button', { name: /^Salva/ }).click();
    await expect(dialog.getByText('Scrivi quanto vale un buono')).toBeVisible();
    await dialog.getByLabel('Valore di un buono (€)').fill('5,50');
    await expect(dialog).toContainText(/220,00\s?€ sono 40 buoni pasto/);
    await dialog.getByRole('button', { name: /^Salva/ }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await account.get()).data()!.mealVouchers).toEqual([{ value: 5.5 }]);

    await page.goto('/dashboard/cashflow', { waitUntil: 'load' });
    await expect(balance).toContainText('40 buoni pasto', { timeout: 60_000 });
    await expect(balance).toContainText(/da 5,50\s?€/);

    // «Il valore è cambiato», from today: what is credited today counts at the new value.
    dialog = await openAccount();
    await dialog.getByRole('button', { name: 'Il valore è cambiato' }).click();
    await dialog.getByLabel('Nuovo valore (€)').fill('10');
    await dialog.getByRole('button', { name: /^Salva/ }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(async () => ((await account.get()).data()!.mealVouchers as unknown[]).length).toBe(2);
    await db.collection('expenses').doc(CREDIT).set({
      userId: UID, type: 'income', categoryId: 'seed-cat-salary', categoryName: 'Stipendio', amount: 70, currency: 'EUR', linkedCashAssetId: ACCOUNT, date: now, createdAt: now, updatedAt: now,
    });
    await account.update({ quantity: 290 });

    await page.goto('/dashboard/cashflow', { waitUntil: 'load' });
    await expect(balance).toContainText('47 buoni pasto', { timeout: 60_000 });
    await expect(balance).toContainText(/40 da 5,50\s?€ · 7 da 10,00\s?€/);
    // On a phone too, under the figures.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(balance).toContainText('47 buoni pasto');
  } finally {
    await db.collection('expenses').doc(CREDIT).delete();
    await account.delete();
  }
});
