/**
 * Tetto e budget at 1440, since CF10 inside Cashflow › Tracciamento (doc/cashflow-revisione/README.md, D-CF1).
 *
 * The Budget tab is gone: the ceiling and the budgets are set from the mosaic's pencil («Tetto e budget», D-CF11)
 * and read in the verdict («puoi spendere ancora»), the Andamento and the mosaic. What a browser pins:
 *
 * 1. `?tab=budget` — a bookmark, a link of before — opens Tracciamento and the URL becomes `tab=tracking`;
 *    the tab bar has no «Budget».
 * 2. The window works on a draft: «Annulla» writes nothing, «Salva» writes the document — asserted on the
 *    emulator, never on the screen alone — and the page follows the write without a reload (before CF10 the
 *    Budget tab kept the old figures until a reload).
 * 3. A budget saved in the window is a cell of the mosaic; a tap on the cell filters Movimenti on it.
 *
 * Runs on the base account (`desktop` project), which has no budgets: each test removes what it wrote,
 * THROUGH THE APP, and the `beforeEach` cleans the document first in case an earlier failed run left one behind.
 */

import { test, expect, type Page } from '@playwright/test';

const DECOY_AMOUNT = 123;
const CEILING = 1500;
const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-net-worth/databases/(default)/documents';

interface SavedBudget {
  ceiling: number | null;
  amounts: number[];
}

/** The base account's budget document, read from the emulator (not from the page). */
async function savedBudget(): Promise<SavedBudget> {
  const res = await fetch(`${FIRESTORE}/budgets/test-user-1`, { headers: { Authorization: 'Bearer owner' } });
  if (res.status === 404) return { ceiling: null, amounts: [] };
  type Num = { integerValue?: string; doubleValue?: number };
  const doc = (await res.json()) as { fields?: { overallMonthlyAmount?: Num; items?: { arrayValue?: { values?: Array<{ mapValue: { fields: { amount: Num } } }> } } } };
  const num = (v: Num | undefined) => (v ? Number(v.integerValue ?? v.doubleValue) : null);
  return {
    ceiling: num(doc.fields?.overallMonthlyAmount),
    amounts: (doc.fields?.items?.arrayValue?.values ?? []).map((v) => Number(num(v.mapValue.fields.amount))),
  };
}

/** Clears the base account's budget document straight on the emulator: the spec starts from nothing set. */
async function resetBudget(): Promise<void> {
  await fetch(`${FIRESTORE}/budgets/test-user-1`, { method: 'DELETE', headers: { Authorization: 'Bearer owner' } });
}

const mosaic = (page: Page) => page.getByRole('region', { name: 'Spese e budget per categoria' });

async function openTracking(page: Page) {
  await page.goto('/dashboard/cashflow');
  await expect(page.getByRole('region', { name: 'Verdetto del periodo' })).toBeVisible({ timeout: 30_000 });
  await expect(mosaic(page)).toBeVisible();
}

async function openWindow(page: Page) {
  await mosaic(page).getByRole('button', { name: 'Modifica tetto e budget' }).click();
  const dialog = page.getByRole('dialog', { name: 'Tetto e budget' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.beforeEach(async ({ page }) => {
  await resetBudget();
  await openTracking(page);
});

test.afterAll(async () => {
  await resetBudget();
});

test('«?tab=budget» opens Tracciamento, and there is no Budget tab (CF10, D-CF1)', async ({ page }) => {
  await page.goto('/dashboard/cashflow?tab=budget');
  await expect(page.getByRole('region', { name: 'Verdetto del periodo' })).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/tab=tracking/);
  await expect(page.getByRole('tablist').first().getByRole('tab')).toHaveText(['Tracciamento', 'Analisi spese']);
  // The header has no «Aggiungi budget» any more: the pencil of the mosaic is the one way in.
  await expect(page.getByRole('button', { name: 'Aggiungi budget', exact: true })).toHaveCount(0);
});

test('the ceiling is set in the window on a draft: «Annulla» discards, «Salva» writes and the verdict follows', async ({ page }) => {
  const pencil = mosaic(page).getByRole('button', { name: 'Modifica tetto e budget' });
  let dialog = await openWindow(page);
  const save = dialog.getByRole('button', { name: 'Salva', exact: true });
  await expect(save).toBeDisabled(); // the draft equals the saved values

  // Typing is a draft: nothing is written, and «Annulla» throws it away; the focus returns to the pencil.
  await dialog.getByLabel('Tetto (€)').fill(String(CEILING));
  await expect(save).toBeEnabled();
  await page.waitForTimeout(1200);
  expect((await savedBudget()).ceiling).toBeNull();
  await dialog.getByRole('button', { name: 'Annulla' }).click();
  await expect(dialog).toBeHidden();
  await expect(pencil).toBeFocused();
  expect((await savedBudget()).ceiling).toBeNull();

  // «Salva» writes, and the page follows without a reload: the verdict speaks of the ceiling, the mosaic has its frame.
  dialog = await openWindow(page);
  await dialog.getByLabel('Tetto (€)').fill(String(CEILING));
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await savedBudget()).ceiling, { timeout: 10_000 }).toBe(CEILING);
  await expect(page.getByRole('region', { name: 'Verdetto del periodo' })).toContainText(/puoi spendere ancora|superato/, { timeout: 10_000 });
  await expect(mosaic(page)).toContainText(/1\.500/);

  // Back to no ceiling through the app.
  dialog = await openWindow(page);
  await dialog.getByLabel('Tetto (€)').fill('');
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await savedBudget()).ceiling, { timeout: 10_000 }).toBeNull();
});

test('a budget saved in the window is a cell of the mosaic, and a tap on it filters Movimenti', async ({ page }) => {
  const dialog = await openWindow(page);
  await dialog.getByRole('button', { name: 'Aggiungi un budget' }).first().click();
  const form = dialog.getByRole('group', { name: 'Nuovo budget' });
  await expect(form).toBeVisible();
  await dialog.locator('#new-target-monthly').click();
  await page.getByRole('option', { name: 'Alimentari', exact: true }).click();
  await dialog.locator('#new-amount-monthly').fill(String(DECOY_AMOUNT));
  await form.getByRole('button', { name: 'Aggiungi', exact: true }).click();
  // Nothing is written before «Salva».
  await page.waitForTimeout(1200);
  expect((await savedBudget()).amounts).not.toContain(DECOY_AMOUNT);
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await savedBudget()).amounts, { timeout: 10_000 }).toContain(DECOY_AMOUNT);

  // The budget is a container of the mosaic: «… di 123 €» on its cell, without a reload.
  const cell = mosaic(page).locator('[data-mosaic-cell]').filter({ hasText: /Alimentari/ }).first();
  await expect(cell).toContainText(new RegExp(`di[\\s\\u00a0]*${DECOY_AMOUNT}[\\s\\u00a0]*€`), { timeout: 10_000 });

  // A tap filters Movimenti on the category (D-CF14), and the label takes it off again.
  await cell.click();
  const movimenti = page.getByRole('region', { name: 'Movimenti' });
  await expect(movimenti).toContainText(/Alimentari/);
  const clear = page.getByRole('button', { name: 'Togli il filtro Alimentari' }).filter({ visible: true }).first();
  await expect(clear).toBeVisible();
  await clear.click();
  await expect(page.getByRole('button', { name: 'Togli il filtro Alimentari' }).filter({ visible: true })).toHaveCount(0);

  // The delete arms in the window's row, and «Salva» writes the removal.
  const again = await openWindow(page);
  await again.getByRole('button', { name: 'Elimina budget Alimentari' }).click();
  await again.getByRole('button', { name: /^Conferma eliminazione budget Alimentari/ }).click();
  await again.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(again).toBeHidden();
  await expect.poll(async () => (await savedBudget()).amounts, { timeout: 10_000 }).not.toContain(DECOY_AMOUNT);
});

/**
 * Every cell says its name, its figure and its chip (D-CF44, owner's note of 2026-12-23: a cell went mute and
 * another said only its name). Eight invented categories, one worth 1% of the month, planted on the emulator.
 */
test('every cell of the mosaic is readable, with «+» past a budget and «−» for what is left', async ({ page }) => {
  const MONTH: [string, number, number | null][] = [
    ['Ornitorinco Casa', 810, 820], ['Ornitorinco Altro', 300, null], ['Ornitorinco Tempo & Svaghi', 290, 200], ['Ornitorinco Alimentare', 130, 270],
    ['Ornitorinco Trasporti', 130, 120], ['Ornitorinco Shopping', 40, 70], ['Ornitorinco Salute', 0, 20],
  ];
  const now = new Date();
  const at = { timestampValue: new Date(now.getFullYear(), now.getMonth(), 1, 12).toISOString() };
  const str = (stringValue: string) => ({ stringValue });
  const auth = { Authorization: 'Bearer owner' };
  const put = (path: string, fields: Record<string, unknown>) =>
    fetch(`${FIRESTORE}/${path}`, { method: 'PATCH', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  const paths = MONTH.flatMap((_, i) => [`expenseCategories/e2e-mosaic-${i}`, `expenses/e2e-mosaic-${i}`]);
  try {
    for (const [i, [name, spent]] of MONTH.entries()) {
      const id = `e2e-mosaic-${i}`;
      await put(`expenseCategories/${id}`, { userId: str('test-user-1'), name: str(name), type: str('variable'), subCategories: { arrayValue: {} }, createdAt: at, updatedAt: at });
      if (spent > 0)
        await put(`expenses/${id}`, { userId: str('test-user-1'), type: str('variable'), categoryId: str(id), categoryName: str(name), amount: { doubleValue: -spent }, currency: str('EUR'), date: at, createdAt: at, updatedAt: at });
    }
    const items = MONTH.flatMap(([name, , budget], i) =>
      budget === null ? [] : [{ mapValue: { fields: { id: str(`m${i}`), kind: str('expense'), scope: str('category'), period: str('monthly'), categoryId: str(`e2e-mosaic-${i}`), categoryName: str(name), amount: { doubleValue: budget }, order: { integerValue: String(i) } } } }],
    );
    await put('budgets/test-user-1', { userId: str('test-user-1'), items: { arrayValue: { values: items } } });
    await page.reload();

    const cell = (name: string) => mosaic(page).locator('[data-mosaic-cell]').filter({ hasText: name });
    for (const width of [1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [name, spent, budget] of MONTH) {
        await expect(cell(name)).toContainText(budget === null ? String(spent) : new RegExp(`${spent} di ${budget}\\s*€`), { timeout: 30_000 });
        // Nothing of the label is cut by the cell's edges.
        const cut = await cell(name).evaluate((el) => {
          const box = el.getBoundingClientRect();
          return [...el.querySelectorAll('div, span')].filter((n) => n.textContent).some((n) => {
            const r = n.getBoundingClientRect();
            return r.right > box.right + 0.5 || r.bottom > box.bottom + 0.5 || n.scrollWidth > n.clientWidth + 1 && n.clientWidth > 0;
          });
        });
        expect(cut, `${name} at ${width}`).toBe(false);
      }
      await expect(cell('Svaghi').locator('[data-cell-chip="over"]')).toHaveText(/^\+90\s*€$/);
      await expect(cell('Alimentare').locator('[data-cell-chip="left"]')).toHaveText(/^−140\s*€$/);
      await expect(cell('Altro').locator('[data-cell-chip="none"]')).toHaveText('senza budget');
      if (process.env.MOSAIC_SHOT) await mosaic(page).screenshot({ path: `${process.env.MOSAIC_SHOT}/mosaic-${width}.png` });
    }
  } finally {
    for (const path of paths) await fetch(`${FIRESTORE}/${path}`, { method: 'DELETE', headers: auth });
  }
});

test('the two tiles at the top end inside a low window, seen whole without scrolling (D-CF52)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  for (const tile of [mosaic(page), page.getByRole('region', { name: 'Andamento del mese' })]) {
    await expect.poll(async () => { const box = (await tile.boundingBox())!; return box.y + box.height; }).toBeLessThanOrEqual(800);
  }
});

test('the savings goal is set from the head of the page and splits Risparmio in two (D-CF54)', async ({ page }) => {
  await page.getByRole('button', { name: 'Imposta un obiettivo di risparmio' }).click();
  const dialog = page.getByRole('dialog', { name: 'Tetto e budget' });
  const field = dialog.getByLabel('Ogni mese vorrei risparmiare (€)');
  await expect(field).toBeFocused();
  await field.fill('500');
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();

  const goal = page.getByRole('group', { name: 'Obiettivo di risparmio' });
  await expect(goal).toContainText(/500[\s\u00a0]*€/);
  await expect(goal).toContainText(/raggiunto/);
  const res = await fetch(`${FIRESTORE}/budgets/test-user-1`, { headers: { Authorization: 'Bearer owner' } });
  const doc = (await res.json()) as { fields: { savingsGoals: { arrayValue: { values: unknown[] } } } };
  expect(doc.fields.savingsGoals.arrayValue.values).toHaveLength(1);

  // Taken off from the same field: the split goes, the invitation comes back.
  await goal.getByRole('button', { name: 'Modifica obiettivo di risparmio' }).click();
  await field.fill('');
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(goal).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Imposta un obiettivo di risparmio' })).toBeVisible();
});
