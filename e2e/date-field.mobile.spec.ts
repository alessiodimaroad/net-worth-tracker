/**
 * The date field on touch (doc/calendario-campi-data/README.md, D-CD1): the native input, so iOS and
 * iPadOS keep their wheel picker. The mouse face is `date-field.spec.ts`.
 */

import { expect, test } from '@playwright/test';

test('on touch the expense date stays the native date input', async ({ page }) => {
  await page.goto('/dashboard/cashflow');
  // The FAB acts once the page has its data (as e2e/mobile-composition.cashflow.mobile.spec.ts waits).
  await expect(page.getByRole('region', { name: 'Verdetto del periodo' })).toBeVisible({ timeout: 45_000 });
  await page.getByRole('button', { name: 'Aggiungi nuova voce' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /^Spesa/ }).click();
  const field = dialog.locator('#date');
  await expect(field).toHaveAttribute('type', 'date');
  await expect(field).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  await expect(dialog.getByRole('button', { name: 'Apri il calendario' })).toHaveCount(0);
});
