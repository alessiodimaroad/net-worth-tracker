/**
 * The separate portfolios' fixture account (doc/guide/portafogli.md): `portafogli@example.com` / `test1234`
 * (uid `portafogli-user`). Run via `npm run e2e:seed:portafogli`, emulators only.
 *
 * Its own account because a portfolio changes what Allocazione says of the total: on the base account it would
 * break every other spec. It starts WITHOUT portfolios, with nothing classified: the specs create them.
 *
 * The figures are the plan's worked example. Every price is 100 €, so quantities read as hundreds of euro:
 *   Azioni USA 240 (96 + 144) · Small Value 90 · Obbligazioni Lunghe 56 · Obbligazioni Brevi 88 · Oro 86 (70 + 16)
 * The first trade of each is the medium-term share, the second the long-term one: 40.000 € and 16.000 €. Conto 5.000 €.
 */

import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { allowUser } from './lib/allowUser';
import { rebuildExpenseTotalsFor } from './lib/rebuildExpenseTotals';

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('Refusing to seed: FIRESTORE_EMULATOR_HOST is not set. Run this via `npm run e2e:seed:portafogli`.');
  process.exit(1);
}

const UID = 'portafogli-user';
const EMAIL = 'portafogli@example.com';
const PASSWORD = 'test1234';

if (getApps().length === 0) initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-net-worth' });
const db = getFirestore();
const auth = getAuth();
const now = new Date();

/**
 * `data` = only the data, for a spec that starts over with its session open: a new password would revoke it.
 * `assigned` = the same, with the two portfolios created, the instruments classified and every trade divided.
 * `returns` = `assigned` plus seven month-end snapshots: everything stays at its 90 € of cost but Azioni USA, 108 € in the last
 * three. Medio termine +1.728 € on 36.000 (+4,8%), Lungo termine +2.592 € on 14.400 (+18%).
 */
if (process.argv[2] === undefined) {
  try {
    await auth.updateUser(UID, { email: EMAIL, password: PASSWORD, emailVerified: true, displayName: 'Portafogli' });
  } catch {
    await auth.createUser({ uid: UID, email: EMAIL, password: PASSWORD, emailVerified: true, displayName: 'Portafogli' });
  }
  await allowUser(db, UID, EMAIL, 'seed');
}

for (const name of ['assets', 'assetTransactions', 'expenses', 'monthly-snapshots', 'externalTrades', 'accumulationPlans']) {
  const rows = await db.collection(name).where('userId', '==', UID).get();
  const batch = db.batch();
  rows.docs.forEach((doc) => batch.delete(doc.ref));
  await batch.commit();
}
await Promise.all(['portfolios', 'externalPortfolios', 'modelPortfolios', 'dashboardOverviewSummaries'].map((name) => db.collection(name).doc(UID).delete()));

await db.collection('users').doc(UID).set({ userId: UID, email: EMAIL, displayName: 'Portafogli', createdAt: now });
await db.collection('assetAllocationTargets').doc(UID).set({
  userId: UID,
  targets: { equity: { targetPercentage: 60 }, bonds: { targetPercentage: 30 }, commodity: { targetPercentage: 10 } },
});

const month = (offset: number) => new Date(Date.UTC(now.getFullYear(), now.getMonth() + offset, 5, 11));
const base = { userId: UID, currency: 'EUR', currentPrice: 100, lastPriceUpdate: now, createdAt: month(-6), updatedAt: now, autoUpdatePrice: false };
const INSTRUMENTS = [
  { id: 'pf-usa', ticker: 'USAX', name: 'Azioni USA Large Cap', assetClass: 'equity', type: 'etf', trades: [96, 144] },
  { id: 'pf-small', ticker: 'SMVX', name: 'Small Cap Value', assetClass: 'equity', type: 'etf', trades: [90] },
  { id: 'pf-lunghe', ticker: 'LNGX', name: 'Titoli di Stato 20+', assetClass: 'bonds', type: 'etf', trades: [56] },
  { id: 'pf-brevi', ticker: 'BRVX', name: 'Titoli di Stato 1-3', assetClass: 'bonds', type: 'etf', trades: [88] },
  { id: 'pf-oro', ticker: 'ORXX', name: 'Oro Fisico', assetClass: 'commodity', type: 'commodity', trades: [70, 16] },
];
for (const { trades, ...instrument } of INSTRUMENTS) {
  await db.collection('assets').doc(instrument.id).set({ ...base, ...instrument, quantity: trades.reduce((sum, value) => sum + value, 0), averageCost: 90, averageCostEur: 90, taxRate: 26 });
  for (const [index, quantity] of trades.entries()) {
    const at = month(-5 + index);
    await db.collection('assetTransactions').doc(`${instrument.id}-${index + 1}`).set({ userId: UID, assetId: instrument.id, type: 'buy', date: at, quantity, pricePerUnit: 90, currency: 'EUR', priceEur: 90, createdAt: at, updatedAt: at });
  }
}
await db.collection('assets').doc('pf-conto').set({ ...base, ticker: '', name: 'Conto Investimenti', assetClass: 'cash', type: 'cash', quantity: 5000, currentPrice: 1 });
await db.collection('assetTransactionsMeta').doc(UID).set({ userId: UID, migratedAt: now, averageCostEurBackfilledAt: now });

// The plan for somebody else (doc/portafogli/README.md § Fase 2): five monthly gifts of 150 € under «Altro ›
// Regalo», one lunch that is not one, and the closes of the instrument they buy — the market is not reached
// from a test. Every close is 100 € but the last, 125 €: 7,5 quote worth 937,50 € on 750 € paid in.
const iso = (date: Date) => date.toISOString().slice(0, 10);
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);
await db.collection('expenseCategories').doc('pf-altro').set({
  userId: UID, name: 'Altro', type: 'variable', color: '#888888', createdAt: now, updatedAt: now,
  subCategories: [{ id: 'pf-regalo', name: 'Regalo' }, { id: 'pf-pranzi', name: 'Pranzi' }],
});
const expense = { userId: UID, type: 'variable', categoryId: 'pf-altro', categoryName: 'Altro', currency: 'EUR', createdAt: now, updatedAt: now };
for (let index = 0; index < 5; index += 1) {
  await db.collection('expenses').doc(`pf-regalo-${index + 1}`).set({ ...expense, subCategoryId: 'pf-regalo', subCategoryName: 'Regalo', amount: -150, notes: 'Piano regalo', date: daysAgo(160 - index * 30) });
}
await db.collection('expenses').doc('pf-pranzo').set({ ...expense, subCategoryId: 'pf-pranzi', subCategoryName: 'Pranzi', amount: -42, notes: 'Pranzo di lavoro', date: daysAgo(20) });
await rebuildExpenseTotalsFor(db, [UID]);
const closes = Array.from({ length: 200 }, (_, index) => ({ day: iso(daysAgo(200 - index)), eur: index === 199 ? 125 : 100 }));
await db.collection('market-closes').doc('FEN.MI').set({ ticker: 'FEN.MI', from: closes[0].day, fetchedAt: new Date(now.getTime() + 86_400_000).toISOString(), lastDay: closes[199].day, closes: JSON.stringify(closes) });
if (process.argv[2] === 'assigned' || process.argv[2] === 'returns') {
  const line = (assetClass: string, percent: number, subCategory?: string) => ({ assetClass, percent, ...(subCategory ? { subCategory } : {}) });
  await db.collection('portfolios').doc(UID).set({
    userId: UID,
    updatedAt: now,
    assignments: [],
    portfolios: [
      {
        id: 'pf-medio', name: 'Medio termine', horizon: 'medium', createdAt: now.toISOString(),
        lines: [line('equity', 30, 'Large cap'), line('equity', 20, 'Small cap value'), line('bonds', 20, 'Lunghe'), line('bonds', 20, 'Brevi'), line('commodity', 10, 'Oro')],
      },
      { id: 'pf-lungo', name: 'Lungo termine', horizon: 'long', createdAt: now.toISOString(), lines: [line('equity', 90), line('commodity', 10)] },
    ],
  });
  const classified: Record<string, string> = { 'pf-usa': 'Large cap', 'pf-small': 'Small cap value', 'pf-lunghe': 'Lunghe', 'pf-brevi': 'Brevi', 'pf-oro': 'Oro' };
  await Promise.all([
    ...Object.entries(classified).map(([id, subCategory]) => db.collection('assets').doc(id).update({ subCategory })),
    ...INSTRUMENTS.flatMap(({ id, trades }) =>
      trades.map((_, index) => db.collection('assetTransactions').doc(`${id}-${index + 1}`).update({ portfolioShares: [{ portfolioId: index === 0 ? 'pf-medio' : 'pf-lungo', percent: 100 }] }))
    ),
  ]);
}
if (process.argv[2] === 'returns') {
  for (let offset = -6; offset <= 0; offset += 1) {
    const at = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0, 18);
    const byAsset = INSTRUMENTS.map(({ id, ticker, name, trades }) => {
      const quantity = trades.slice(0, Math.max(0, offset + 6)).reduce((sum, value) => sum + value, 0);
      const price = id === 'pf-usa' && offset >= -2 ? 108 : 90;
      return { assetId: id, ticker, name, quantity, price, totalValue: quantity * price };
    }).filter((row) => row.quantity > 0);
    // What is not bought yet is still on the account: the total never jumps because of a purchase.
    const cash = 5000 + 90 * INSTRUMENTS.reduce((sum, { trades }) => sum + trades.slice(Math.max(0, offset + 6)).reduce((left, value) => left + value, 0), 0);
    const total = cash + byAsset.reduce((sum, row) => sum + row.totalValue, 0);
    byAsset.push({ assetId: 'pf-conto', ticker: '', name: 'Conto Investimenti', quantity: cash, price: 1, totalValue: cash });
    await db.collection('monthly-snapshots').doc(`${UID}-${at.getFullYear()}-${at.getMonth() + 1}`).set({
      userId: UID, year: at.getFullYear(), month: at.getMonth() + 1, totalNetWorth: total, liquidNetWorth: total, illiquidNetWorth: 0,
      byAssetClass: { cash, equity: total - cash }, assetAllocation: {}, byAsset, createdAt: offset === 0 ? now : at,
    });
  }
}
console.info('  ✓ portafogli: 5 instruments, 7 trades, 1 account, no portfolio');
process.exit(0);
