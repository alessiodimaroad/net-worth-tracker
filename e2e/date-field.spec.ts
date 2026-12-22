/**
 * The date field with a mouse (doc/calendario-campi-data/README.md, § 10): an Italian text field
 * with the app's calendar in a popover, never the browser's own picker. The touch face (the native
 * input) is `date-field.mobile.spec.ts`.
 */

import { expect, test, type Page } from '@playwright/test';

/** Today's Italian day as the field prints it. */
function todayItalian(): string {
  const parts = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)!.value;
  return `${get('day')}/${get('month')}/${get('year')}`;
}

async function openExpenseForm(page: Page) {
  await page.goto('/dashboard/cashflow');
  await page.getByRole('button', { name: 'Nuova Spesa' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /^Spesa/ }).click();
  await expect(dialog.getByText('Nuova voce · Passo 2 di 2 · Spesa')).toBeVisible();
  return dialog;
}

test('the expense date is typed in Italian and picked on the app calendar', async ({ page }) => {
  const dialog = await openExpenseForm(page);
  const field = dialog.locator('#date');

  // D-CD1: a text field, not the browser's date input, showing today as gg/mm/aaaa.
  await expect(field).toHaveAttribute('type', 'text');
  // The mouse face is a lazy chunk (D-CD6): its read-only placeholder hands over to the real field.
  await expect(field).not.toHaveAttribute('readonly');
  await expect(field).toHaveValue(todayItalian());

  // A click opens the calendar under the field; the week starts on Monday (D-CD4).
  await field.click();
  const grid = page.getByRole('grid');
  await expect(grid).toBeVisible();
  await expect(grid.locator('th').first()).toHaveText('lun');
  // The focus stayed in the text: typing still works with the calendar open.
  await expect(field).toBeFocused();

  // ↓ moves into the grid on the selected day, → → moves two days on, Enter picks it.
  await field.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(grid).toBeHidden();
  await expect(field).toBeFocused();
  await expect(field).not.toHaveValue(todayItalian());

  // Escape closes the calendar, never the dialog around it.
  await field.click();
  await expect(grid).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(grid).toBeHidden();
  await expect(dialog).toBeVisible();

  // Every spelling of a day is read (D-CD3), and printed back in full on leaving the field.
  for (const [typed, shown] of [['5/3/26', '05/03/2026'], ['15032026', '15/03/2026'], ['2026-04-01', '01/04/2026']]) {
    await field.fill(typed);
    await field.blur();
    await expect(field).toHaveValue(shown);
  }

  // A day that does not exist goes back to the last valid one.
  await field.fill('31/04/2026');
  await field.blur();
  await expect(field).toHaveValue('01/04/2026');

  // The month and year selects jump far: a bond maturity in 2031 is two clicks.
  await field.click();
  await page.getByRole('combobox', { name: 'Anno' }).selectOption('2031');
  await page.getByRole('combobox', { name: 'Mese' }).selectOption({ label: 'ottobre' });
  await grid.getByRole('button', { name: /28 ottobre 2031/i }).click();
  await expect(field).toHaveValue('28/10/2031');
});
