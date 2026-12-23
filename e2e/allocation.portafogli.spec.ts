/**
 * Separate portfolios in a real browser (doc/guide/portafogli.md), at 1440 on their own account
 * (scripts/seedPortafogliE2E.mts). One journey, in order: the page with no portfolio, a Golden Butterfly changed to
 * 30/10, a 90/10, the seven trades and the account assigned, the instruments classified, the liquidity switch that
 * survives a reload, and a purchase that creates a third portfolio halfway without losing what was typed. The
 * arithmetic belongs to Vitest (`portfolioBalance`, `portfolioSlices`); here one figure per view proves the wiring.
 */
import { spawnSync } from 'node:child_process';
import { test, expect, type Page } from '@playwright/test';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.GCLOUD_PROJECT = 'demo-net-worth';

test.describe.configure({ mode: 'serial' });

const seedData = () => {
  const run = spawnSync('npm', ['run', 'e2e:seed:portafogli', '--', 'data'], { shell: true });
  if (run.status !== 0) throw new Error(String(run.stderr));
};
test.beforeAll(seedData);
// The next spec on this account starts with no portfolio.
test.afterAll(seedData);

async function admin() {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  return getFirestore(getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT }));
}

/** Pictures for a person, only when asked (`SHOTS=<folder>`): after the bars and the toasts have settled. */
async function shot(page: Page, name: string) {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
}
const scope = (page: Page) => page.getByRole('radiogroup', { name: 'Portafoglio' });
const pickScope = (page: Page, name: string) => scope(page).getByRole('radio', { name, exact: true }).click();
const line = (page: Page, label: string) => page.getByRole('list', { name: 'Voci del target' }).getByRole('listitem').filter({ hasText: label });
const open = (page: Page, query = '') => page.goto(`/dashboard/allocation${query}`, { waitUntil: 'load' });

test('without portfolios the page is the one it always was, with a way in at the bottom of Strategia', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('region', { name: "Verdetto sull'allocazione" })).toBeVisible({ timeout: 60_000 });
  await expect(scope(page)).toHaveCount(0);

  await open(page, '?tab=strategia');
  await page.getByRole('button', { name: 'Crea un portafoglio' }).click({ timeout: 60_000 });
  const dialog = page.getByRole('dialog', { name: 'Nuovo portafoglio' });
  await dialog.getByLabel('Nome').fill('Medio termine');
  await dialog.getByLabel('Large cap, percentuale').fill('30');
  await expect(dialog.getByRole('button', { name: 'Crea portafoglio' })).toBeDisabled();
  await dialog.getByLabel('Oro, percentuale').or(dialog.getByLabel('Gold, percentuale')).fill('10');
  await expect(dialog.getByText('punti dal modello').first()).toBeVisible();
  await shot(page, '1-nuovo');
  await dialog.getByRole('button', { name: 'Crea portafoglio' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(scope(page).getByRole('radio', { checked: true })).toHaveText('Medio termine');
  await shot(page, '2-strategia');
});

test('a second portfolio, and the trades and the account already there go to their own', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Nuovo portafoglio' }).click({ timeout: 60_000 });
  const editor = page.getByRole('dialog', { name: 'Nuovo portafoglio' });
  await editor.getByLabel('Nome').fill('Lungo termine');
  await editor.getByRole('radio', { name: 'Lungo termine' }).click();
  await editor.getByRole('combobox', { name: 'Parti da' }).click();
  await page.getByRole('option', { name: '90/10 azioni e oro' }).click();
  await editor.getByRole('button', { name: 'Crea portafoglio' }).click();
  await expect(editor).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole('region', { name: 'Verdetto di Lungo termine' })).toContainText('ancora vuoto');

  await pickScope(page, 'Tutto');
  await expect(page.getByRole('region', { name: 'Tutti i portafogli' })).toContainText('7 operazioni da assegnare');
  await page.getByRole('button', { name: 'Assegna operazioni e conti' }).click();
  const dialog = page.getByRole('dialog', { name: 'Assegna ai portafogli' });
  await dialog.getByRole('button', { name: 'Seleziona tutte (7)' }).click();
  await dialog.getByRole('button', { name: 'Tutto a Medio termine' }).click();
  await dialog.getByRole('button', { name: 'Assegna (7)' }).click();
  await expect(dialog.getByText('Nessuna operazione da assegnare.')).toBeVisible({ timeout: 30_000 });

  // The two long-term ones move: the 14.400 € of equities and the 1.600 € of gold.
  await dialog.getByRole('radio', { name: 'Tutte', exact: true }).click();
  const trades = dialog.getByRole('list', { name: 'Operazioni' }).getByRole('listitem');
  for (const amount of ['12.960', '1.440']) await trades.filter({ hasText: amount }).getByRole('checkbox').click();
  await dialog.getByRole('button', { name: 'Tutto a Lungo termine' }).click();
  await shot(page, '3-assegna');
  await dialog.getByRole('button', { name: 'Assegna (2)' }).click();
  await expect(trades.filter({ hasText: 'Lungo termine' })).toHaveCount(2, { timeout: 30_000 });

  await dialog.getByRole('radio', { name: 'Conti e altro' }).click();
  await dialog.getByRole('button', { name: /Conto Investimenti/ }).click();
  await dialog.getByRole('button', { name: 'Tutto a Medio termine' }).click();
  await dialog.getByRole('button', { name: 'Assegna', exact: true }).click();
  await expect(dialog.getByRole('button', { name: /Conto Investimenti.*Medio termine/ })).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Chiudi' }).last().click();

  // The total is said, never judged.
  const total = page.getByRole('region', { name: 'Tutti i portafogli' });
  await expect(total).toContainText('61.000 € in 2 portafogli');
  await expect(total).not.toContainText(/target|in linea|fuori soglia/);
  await shot(page, '4-tutto');
});

test('classified, each portfolio says its own gaps and orders; the liquidity switch is remembered', async ({ page }) => {
  await open(page);
  await scope(page).waitFor({ timeout: 60_000 });
  await pickScope(page, 'Medio termine');
  await expect(page.getByRole('region', { name: 'Verdetto di Medio termine' })).toContainText('5 strumenti da classificare');
  await expect(page.getByText('Ordini sospesi')).toBeVisible();
  await page.getByRole('button', { name: 'Classifica gli strumenti' }).click();
  const dialog = page.getByRole('dialog', { name: 'Classifica i tuoi strumenti' });
  for (const [name, voice] of [['Azioni USA Large Cap', 'Large cap'], ['Small Cap Value', 'Small cap value'], ['Titoli di Stato 20+', 'Obbligazioni lunghe'], ['Titoli di Stato 1-3', 'Obbligazioni brevi'], ['Oro Fisico', 'Gold']]) {
    await dialog.getByRole('combobox', { name: `Voce di ${name}` }).click();
    await page.getByRole('option', { name: voice, exact: true }).click();
  }
  await shot(page, '5-classifica');
  await dialog.getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  // 9.600 € of large cap on 40.000 €; 5.600 € of long bonds.
  await expect(line(page, 'Large cap')).toContainText('24,0%');
  await expect(line(page, 'lunghe')).toContainText('14,0%');
  const orders = page.getByRole('list', { name: 'Ordini proposti' });
  const separate = await orders.innerText();
  await shot(page, '6-medio');

  await page.getByRole('radio', { name: 'Liquidità inclusa' }).click();
  await expect(line(page, 'Large cap')).toContainText('21,3%');
  expect(await orders.innerText()).toBe(separate);
  await shot(page, '7-medio-inclusa');
  await expect.poll(async () => (await (await admin()).collection('portfolios').doc('portafogli-user').get()).data()!.portfolios[0].cashView).toBe('included');
  await page.reload({ waitUntil: 'load' });
  await expect(page.getByRole('radio', { name: 'Liquidità inclusa' })).toBeChecked({ timeout: 60_000 });
  await expect(line(page, 'Large cap')).toContainText('21,3%');

  // The other one is its own: 14.400 € and 1.600 €, on target whatever the first does.
  await pickScope(page, 'Lungo termine');
  await expect(page.getByRole('region', { name: 'Verdetto di Lungo termine' })).toContainText('è in linea');
  await expect(page.getByRole('radio', { name: 'Liquidità separata' })).toBeChecked();
  await shot(page, '8-lungo');
});

test('a purchase divided among portfolios, one of them created halfway', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/dashboard/assets', { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Registra operazione su Azioni USA Large Cap' }).click({ timeout: 60_000 });
  const dialog = page.getByRole('dialog', { name: 'Registra operazione' });
  await dialog.getByLabel(/^Quantità/).fill('20');
  await dialog.getByLabel(/^Prezzo/).first().fill('100');
  const field = dialog.getByRole('group', { name: 'Portafogli' });
  await field.getByLabel('Medio termine').fill('30');

  await field.getByRole('button', { name: 'Assegna a un nuovo portafoglio' }).click();
  const editor = page.getByRole('dialog', { name: 'Nuovo portafoglio' });
  await editor.getByRole('button', { name: 'Annulla' }).click();
  await expect(field.getByLabel('Medio termine')).toHaveValue('30');

  await field.getByRole('button', { name: 'Assegna a un nuovo portafoglio' }).click();
  await editor.getByLabel('Nome').fill('Casa');
  await editor.getByRole('button', { name: 'Crea portafoglio' }).click();
  await expect(editor).toBeHidden({ timeout: 30_000 });
  await expect(dialog.getByLabel(/^Quantità/)).toHaveValue('20');
  await expect(field.getByLabel('Medio termine')).toHaveValue('30');
  await expect(field.getByLabel('Casa')).toHaveValue('70');
  await field.getByRole('radio', { name: 'Quote' }).click();
  await expect(field.getByLabel('Casa')).toHaveValue('14');
  await shot(page, '9-operazione');
  await dialog.getByRole('button', { name: 'Registra operazione' }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });

  // A sale proposes the quotas and refuses more than a portfolio has.
  await page.getByRole('button', { name: 'Registra operazione su Azioni USA Large Cap' }).click();
  await dialog.getByRole('radio', { name: 'Vendi', exact: true }).click();
  await dialog.getByLabel(/^Quantità/).fill('26');
  await expect(field.getByText('ne ha 14', { exact: true })).toBeVisible({ timeout: 30_000 });
  await dialog.getByLabel(/^Prezzo/).first().fill('100');
  await field.getByRole('button', { name: 'Tutto a Casa' }).click();
  await dialog.getByRole('button', { name: 'Registra operazione' }).click();
  await expect(dialog.getByText('Casa ha 14 quote e ne venderebbe 26')).toBeVisible();
  await shot(page, '10-vendita');
  await dialog.getByRole('button', { name: 'Annulla' }).click();

  await page.getByRole('button', { name: 'Altre azioni su Azioni USA Large Cap' }).click();
  await page.getByRole('menuitem', { name: 'Movimenti' }).click();
  await expect(page.getByText('Medio termine 30% · Casa 70%').first()).toBeVisible({ timeout: 30_000 });
  await shot(page, '11-movimenti');
});

test('«Investito nel {anno}» says the same purchases on Patrimonio and Panoramica, whole and by portfolio', async ({ page }) => {
  const year = new Date().getFullYear();
  const trades = (await (await admin()).collection('assetTransactions').where('userId', '==', 'portafogli-user').get()).docs.map((doc) => doc.data());
  const paid = trades
    .filter((trade) => trade.type === 'buy' && trade.date.toDate().getFullYear() === year)
    .reduce((sum, trade) => sum + trade.quantity * trade.priceEur + (trade.fees ?? 0), 0);
  const printed = Math.round(paid).toString().replace(/\B(?=(\d{3})+$)/g, '.');

  for (const [path, name] of [['/dashboard/assets', 'investito-patrimonio'], ['/dashboard', 'investito-panoramica']] as const) {
    await page.goto(path, { waitUntil: 'load' });
    const tile = page.getByRole('region', { name: `Investito nel ${year}` });
    await expect(tile).toBeVisible({ timeout: 60_000 });
    await expect(tile.getByRole('radio', { name: 'Totale' })).toBeChecked();
    await expect(tile).toContainText(printed);
    await tile.scrollIntoViewIfNeeded();
    await shot(page, name);
    await tile.getByRole('radio', { name: 'Portafogli' }).click();
    await expect(tile.getByText('Medio termine')).toBeVisible();
    await expect(tile.getByText('Lungo termine')).toBeVisible();
    // Every trade was divided: both pages must know it (the Panoramica reads through the server).
    await expect(tile.getByText('Fuori dai portafogli')).toHaveCount(0);
    await shot(page, `${name}-portafogli`);
  }
});

test('deleting a portfolio puts its quotas outside and touches no trade', async ({ page }) => {
  await open(page, '?tab=strategia');
  await scope(page).waitFor({ timeout: 60_000 });
  await pickScope(page, 'Casa');
  await page.getByRole('button', { name: 'Elimina', exact: true }).click();
  await page.getByRole('button', { name: 'Premi di nuovo: elimina Casa' }).click();
  await expect(scope(page).getByRole('radio', { name: 'Casa' })).toHaveCount(0, { timeout: 30_000 });
  await expect(scope(page).getByRole('radio', { checked: true })).toHaveText('Tutto');
  await shot(page, '12-strategia-tutto');
  const asset = (await (await admin()).collection('assets').doc('pf-usa').get()).data()!;
  expect(asset.quantity).toBe(260);
});
