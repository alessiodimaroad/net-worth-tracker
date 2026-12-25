/**
 * Cashflow › Tracciamento at 390px (and 360px) — the widths DESIGN.md designs against first.
 *
 * What only a phone viewport can prove: the Movimenti tile's toolbar — period picker, «Filtri»,
 * sort — fits with nothing scrolling sideways at 390 AND at 360 (a regression guard: measured
 * green with the picker's `min-w-0` override removed on 2026-09-07, so it pins the fit, not a
 * fix), and that picker is a SECOND HANDLE on the page's one period, not a second axis:
 * choosing a preset there moves the picker under the verdict too (PR #332, 2026-09-07).
 *
 * And the filters behind «Filtri» are a modal of the vocabulary (2026-09-18, it was a raw
 * `Drawer` with «Mostra risultati»): the reading counts the movements left, the primary names
 * them, and «Ripristina» is the footer's secondary — disabled while nothing is set.
 *
 * Since 2026-10-12 Movimenti is a closed row below `desktop:`: every test opens it first.
 * The composition itself is `mobile-composition.cashflow.mobile.spec.ts`.
 */

import { test, expect } from '@playwright/test';

const CURRENT_YEAR = String(new Date().getFullYear());

async function measureOverflow(page: import('@playwright/test').Page) {
  // `main` is the horizontal scroll container (AGENTS.md): measure it and every element in it.
  return page.evaluate(() => {
    const main = document.querySelector('main')!;
    const limit = main.getBoundingClientRect().left + main.clientWidth + 1;
    const culprits = Array.from(main.querySelectorAll('*'))
      .filter((el) => el.getBoundingClientRect().right > limit)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 3).join('.')}`);
    return { scroll: main.scrollWidth - main.clientWidth, culprits };
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/dashboard/cashflow');
  await expect(page.getByRole('region', { name: 'Verdetto del periodo' })).toBeVisible({ timeout: 30_000 });
  const movimenti = page.locator('#trk-movimenti-trigger');
  await expect(movimenti).toHaveAttribute('aria-expanded', 'false');
  await movimenti.click();
  await expect(movimenti).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('region', { name: 'Movimenti' }).getByRole('combobox', { name: /^Periodo dei movimenti:/ })).toBeVisible();
});

/**
 * The section pill of `PageTabBar` is a thumb's target since 2026-10-10 (DESIGN.md → Navigation,
 * a 44×44 target: it measured 38×32 until then). Seen red with `min-h-11` removed from the tab.
 */
test('every tab of the pill is at least 44×44', async ({ page }) => {
  await page.goto('/dashboard/cashflow');
  await page.getByRole('tab', { name: 'Analisi spese' }).filter({ visible: true }).waitFor({ timeout: 45_000 });
  const tabs = page.getByRole('tab').filter({ visible: true });
  expect(await tabs.count()).toBeGreaterThanOrEqual(2);
  for (const tab of await tabs.all()) {
    const name = (await tab.getAttribute('aria-label')) ?? '';
    const box = await tab.boundingBox();
    expect(box, name).not.toBeNull();
    // To the hundredth: a fractional top makes a 44px box measure 43,99999.
    expect(Math.round(box!.height * 100) / 100, name).toBeGreaterThanOrEqual(44);
    expect(box!.width, name).toBeGreaterThanOrEqual(44);
  }
});

test('the Movimenti toolbar fits at 390 and at 360 with no horizontal overflow', async ({ page }) => {
  await expect(page.getByRole('region', { name: 'Movimenti' }).getByRole('combobox', { name: /^Periodo dei movimenti:/ })).toBeVisible();
  expect(await measureOverflow(page)).toEqual({ scroll: 0, culprits: [] });

  await page.setViewportSize({ width: 360, height: 780 });
  await expect(page.getByRole('region', { name: 'Movimenti' }).getByRole('combobox', { name: /^Periodo dei movimenti:/ })).toBeVisible();
  expect(await measureOverflow(page)).toEqual({ scroll: 0, culprits: [] });
});

test('the picker inside the tile drives the page’s period — one axis, two handles', async ({ page }) => {
  const pagePicker = page.getByRole('combobox', { name: /^Periodo selezionato:/ });
  const tilePicker = page.getByRole('region', { name: 'Movimenti' }).getByRole('combobox', { name: /^Periodo dei movimenti:/ });
  const before = await pagePicker.getAttribute('aria-label');
  expect(before).not.toMatch(new RegExp(`: ${CURRENT_YEAR}$`)); // the default is the month, not the year

  await tilePicker.click();
  await page.getByRole('button', { name: /^Tutto il \d{4}$/ }).click();

  await expect(tilePicker).toHaveAttribute('aria-label', `Periodo dei movimenti: ${CURRENT_YEAR}`);
  await expect(pagePicker).toHaveAttribute('aria-label', `Periodo selezionato: ${CURRENT_YEAR}`);
});

test('the filters count what is left of the period, in the reading and on the primary', async ({ page }) => {
  await page.getByRole('region', { name: 'Movimenti' }).getByRole('button', { name: 'Apri filtri avanzati' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Filtra i movimenti' })).toBeVisible();
  const reading = dialog.getByRole('status').first();

  await expect(reading).toHaveText(/^Nessun filtro attivo: la lista mostra (tutti i \d+ movimenti|l’unico movimento) del periodo\.$/);
  await expect(dialog.getByRole('button', { name: 'Ripristina' })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: /^Mostra \d+ moviment[io]$/ })).toBeVisible();

  // A decoy no row carries: the empty result is named, and the primary never says «0 movimenti».
  await dialog.getByLabel('Cerca nelle note, categoria, sottocategoria o importo').fill('ornitorinco-assente');
  await expect(reading).toHaveText(/^1 filtro attivo: nessun movimento su \d+ lo passa\.$/);
  await expect(dialog.getByRole('button', { name: 'Torna alla lista' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Ripristina' }).click();
  await expect(reading).toHaveText(/^Nessun filtro attivo/);
  await expect(dialog.getByRole('button', { name: 'Ripristina' })).toBeDisabled();
});

test('Risparmio draws its bars on a phone, where nothing stretches the tile', async ({ page }) => {
  await page.locator('#trk-periodo-trigger').click();
  await page.getByRole('radio', { name: 'Risparmio', exact: true }).click();
  // Seen at zero with `h-full` inside a min-height: the amounts were printed over an empty plot.
  const plot = (await page.locator('[data-savings-plot]').boundingBox())!;
  expect(plot.height).toBeGreaterThan(70);
});

test('the savings goal is set from a phone too, and splits Risparmio', async ({ page }) => {
  const invite = page.getByRole('button', { name: 'Imposta un obiettivo di risparmio' });
  expect((await invite.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
  await invite.click();
  const dialog = page.getByRole('dialog', { name: 'Tetto e budget' });
  const field = dialog.getByLabel('Ogni mese vorrei risparmiare (€)');
  await field.fill('500');
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();
  const goal = page.getByRole('group', { name: 'Obiettivo di risparmio' });
  await expect(goal).toContainText(/500[\s\u00a0]*€/);
  expect(await measureOverflow(page)).toEqual({ scroll: 0, culprits: [] });
  await goal.getByRole('button', { name: 'Modifica obiettivo di risparmio' }).click();
  await field.fill('');
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(invite).toBeVisible();
});
