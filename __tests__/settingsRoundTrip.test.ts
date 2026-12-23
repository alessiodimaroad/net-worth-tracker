/**
 * Regressione sul round-trip delle impostazioni (lib/services/assetAllocationService.ts).
 *
 * PERCHÉ ESISTE: `getSettings` E `setSettings` sono DUE whitelist campo per campo — una mappatura
 * esplicita in lettura, due catene di `if (settings.X !== undefined)` in scrittura (una per il ramo
 * con `targets`, che riscrive il documento senza merge, e una per il ramo con `merge: true`).
 * Un campo nuovo aggiunto al tipo e alla pagina Impostazioni ma non a TUTTE E TRE le liste sparisce
 * in silenzio: l'utente clicca Salva, vede il toast di conferma, e al reload trova il default.
 *
 * È successo esattamente così con i tre campi introdotti il 2026-07-27
 * (`performanceIncludesPensionFunds`, `performanceIncludesExcludedAssets`,
 * `pensionReturnStartMonth`): i due switch della base di calcolo erano inerti. Correggere la sola
 * lettura non è bastato — il sintomo era identico e la causa era doppia.
 *
 * assetAllocationService carica il client Firebase SDK a module load — mockato come in
 * __tests__/compareAllocations.test.ts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/firebase/config', () => ({ db: {} }));
vi.mock('@/lib/utils/authFetch', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('@/lib/services/dashboardOverviewInvalidation', () => ({
  invalidateDashboardOverviewSummary: vi.fn(),
}));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  deleteField: vi.fn(() => DELETE_SENTINEL),
}));

/** Sentinella riconoscibile al posto di `deleteField()`, che è opaco. */
const DELETE_SENTINEL = { __deleteField: true };

import { getDoc, setDoc } from 'firebase/firestore';
import { getSettings, setSettings } from '@/lib/services/assetAllocationService';
import { invalidateDashboardOverviewSummary } from '@/lib/services/dashboardOverviewInvalidation';
import { composeSettingsDocument, sliceSettings } from '@/lib/utils/settingsDraft';
import type { AssetAllocationSettings, AssetAllocationTarget } from '@/types/assets';
// The fixture is shared with settingsDraft.test.ts since 2026-10-08: the page's draft
// is held to the same document the service's whitelists are.
import {
  STORED_DATED_FLOWS,
  STORED_IDEAL_ALLOCATION,
  STORED_REBALANCE_RULE,
  STORED_MONTE_CARLO_MARKET,
  STORED_SETTINGS,
} from './fixtures/storedSettings';

const TARGETS = { equity: { targetPercentage: 100 } } as unknown as AssetAllocationTarget;

/** Il payload passato a `setDoc` dall'ultima chiamata. */
function writtenPayload(): Record<string, unknown> {
  return vi.mocked(setDoc).mock.calls.at(-1)?.[1] as Record<string, unknown>;
}

beforeEach(() => {
  vi.mocked(setDoc).mockClear();
  vi.mocked(setDoc).mockResolvedValue(undefined as never);
  vi.mocked(getDoc).mockResolvedValue({ exists: () => false } as never);
});

describe('getSettings — lettura', () => {
  beforeEach(() => {
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => STORED_SETTINGS,
    } as never);
  });

  it('returns the performance-base and pension-return settings instead of dropping them', async () => {
    const settings = await getSettings('user-1');

    expect(settings?.performanceIncludesPensionFunds).toBe(true);
    expect(settings?.performanceIncludesExcludedAssets).toBe(true);
    expect(settings?.performanceExcludesCash).toBe(true);
    expect(settings?.pensionReturnStartMonth).toBe('2026-07');
  });

  it('keeps returning the pre-existing fields alongside them', async () => {
    const settings = await getSettings('user-1');

    expect(settings?.costCentersEnabled).toBe(true);
    expect(settings?.includePrimaryResidenceInFIRE).toBe(true);
    expect(settings?.respectPensionLockInFire).toBe(true);
    expect(settings?.cashflowHistoryStartYear).toBe(2019);
    expect(settings?.familyMembers).toEqual([{ id: 'm1', name: 'Giuseppe' }]);
    expect(settings?.expenseSplitEnabled).toBe(true);
    expect(settings?.spendingRolesEnabled).toBe(true);
  });

  it('returns the transfer fee category instead of dropping it', async () => {
    const settings = await getSettings('user-1');

    expect(settings?.transferFeeCategoryId).toBe('cat-fee');
    expect(settings?.transferFeeSubCategoryId).toBe('sub-fee');
  });

  it('returns the default dividend account instead of dropping it', async () => {
    const settings = await getSettings('user-1');

    expect(settings?.dividendCashAssetId).toBe('cash-1');
  });

  it('returns the RITA rule settings instead of dropping them', async () => {
    const settings = await getSettings('user-1');

    expect(settings?.pensionInpsRetirementAge).toBe(68);
    expect(settings?.pensionRitaLongUnemployment).toBe(true);
  });

  it('returns monteCarloMarket instead of dropping it', async () => {
    const settings = await getSettings('user-1');

    expect(settings?.monteCarloMarket).toEqual(STORED_MONTE_CARLO_MARKET);
  });

  it('returns the plan expenses and the Coast FIRE custom ones the migration still reads', async () => {
    const settings = await getSettings('user-1');

    expect(settings?.plannedAnnualExpenses).toBe(31_000);
    expect(settings?.coastFireCustomExpenses).toBe(29_000);
  });

  it('E17: returns the emergency fund and the legacy share (RE5 reads it) instead of dropping them', async () => {
    const settings = await getSettings('user-1');

    expect(settings?.fireEmergencyFund).toBe(24_000);
    expect(settings?.fireCashToInvestPct).toBe(35);
    expect(settings?.fireDatedFlows).toEqual(STORED_DATED_FLOWS);
    expect(settings?.firePortfolioIds).toEqual(['pf-lungo', '__outside__']);
  });

  it('AR4: returns the rebalance rule instead of dropping it', async () => {
    const settings = await getSettings('user-1');

    expect(settings?.rebalanceRule).toEqual(STORED_REBALANCE_RULE);
  });

  it('returns idealAllocation instead of dropping it', async () => {
    const settings = await getSettings('user-1');

    expect(settings?.idealAllocation).toEqual(STORED_IDEAL_ALLOCATION);
  });

  it('returns null when the user has no settings document yet', async () => {
    vi.mocked(getDoc).mockResolvedValue({ exists: () => false } as never);

    expect(await getSettings('user-1')).toBeNull();
  });
});

describe('setSettings — scrittura, ramo con targets (setDoc senza merge)', () => {
  it('writes the performance-base and pension-return settings', async () => {
    await setSettings('user-1', {
      targets: TARGETS,
      performanceIncludesPensionFunds: true,
      performanceIncludesExcludedAssets: true,
      performanceExcludesCash: true,
      pensionReturnStartMonth: '2026-07',
    } as AssetAllocationSettings);

    expect(writtenPayload()).toMatchObject({
      performanceIncludesPensionFunds: true,
      performanceIncludesExcludedAssets: true,
      performanceExcludesCash: true,
      pensionReturnStartMonth: '2026-07',
    });
  });

  it('writes the RITA rule settings', async () => {
    await setSettings('user-1', {
      targets: TARGETS,
      pensionInpsRetirementAge: 68,
      pensionRitaLongUnemployment: false,
    } as AssetAllocationSettings);

    expect(writtenPayload()).toMatchObject({
      pensionInpsRetirementAge: 68,
      pensionRitaLongUnemployment: false,
    });
  });

  it('writes idealAllocation', async () => {
    await setSettings('user-1', {
      targets: TARGETS,
      idealAllocation: STORED_IDEAL_ALLOCATION,
    } as AssetAllocationSettings);

    expect(writtenPayload().idealAllocation).toEqual(STORED_IDEAL_ALLOCATION);
  });

  it('drops the start month from the payload when it is cleared', async () => {
    // Questo ramo riscrive il documento partendo da quello esistente: togliere la chiave la rimuove.
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ pensionReturnStartMonth: '2026-07' }),
    } as never);

    await setSettings('user-1', {
      targets: TARGETS,
      pensionReturnStartMonth: undefined,
    } as AssetAllocationSettings);

    expect(writtenPayload()).not.toHaveProperty('pensionReturnStartMonth');
  });

  it('leaves an untouched start month alone when the key is absent from the update', async () => {
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ pensionReturnStartMonth: '2026-07' }),
    } as never);

    await setSettings('user-1', { targets: TARGETS } as AssetAllocationSettings);

    expect(writtenPayload().pensionReturnStartMonth).toBe('2026-07');
  });

  // Età, risk-free e le due categorie dividendi si possono SVUOTARE dalla UI. Senza la guardia
  // `'x' in settings` questo ramo le riportava indietro: parte da `...existingData` e con
  // `!== undefined` un campo svuotato non sovrascriveva nulla (bug corretto il 2026-08-29).
  it.each<[string, unknown]>([
    ['userAge', 34],
    ['riskFreeRate', 3.5],
    ['dividendIncomeCategoryId', 'cat-1'],
    ['dividendIncomeSubCategoryId', 'sub-1'],
    ['idealAllocation', STORED_IDEAL_ALLOCATION],
    ['rebalanceRule', STORED_REBALANCE_RULE],
    ['monteCarloMarket', STORED_MONTE_CARLO_MARKET],
    ['dividendCashAssetId', 'cash-1'],
    ['transferFeeCategoryId', 'cat-fee'],
    ['transferFeeSubCategoryId', 'sub-fee'],
    // D5: the plan's expenses are cleared by an empty field (= «dal Cashflow»), the legacy Coast figure by the migration.
    ['plannedAnnualExpenses', 31_000],
    ['fireEmergencyFund', 24_000],
    ['fireCashToInvestPct', 35],
    ['firePortfolioIds', ['pf-lungo']],
    ['coastFireCustomExpenses', 29_000],
  ])('drops %s from the payload when it is cleared', async (field, stored) => {
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ [field]: stored }),
    } as never);

    await setSettings('user-1', {
      targets: TARGETS,
      [field]: undefined,
    } as AssetAllocationSettings);

    expect(writtenPayload()).not.toHaveProperty(field);
  });

  it.each<[string, unknown]>([
    ['userAge', 34],
    ['riskFreeRate', 3.5],
    ['dividendIncomeCategoryId', 'cat-1'],
    ['dividendIncomeSubCategoryId', 'sub-1'],
    ['idealAllocation', STORED_IDEAL_ALLOCATION],
    ['rebalanceRule', STORED_REBALANCE_RULE],
    ['monteCarloMarket', STORED_MONTE_CARLO_MARKET],
    ['dividendCashAssetId', 'cash-1'],
    ['transferFeeCategoryId', 'cat-fee'],
    ['transferFeeSubCategoryId', 'sub-fee'],
    ['plannedAnnualExpenses', 31_000],
    ['fireEmergencyFund', 24_000],
    ['fireCashToInvestPct', 35],
    ['firePortfolioIds', ['pf-lungo']],
    ['fireDatedFlows', STORED_DATED_FLOWS],
    ['coastFireCustomExpenses', 29_000],
    ['includePrimaryResidenceInFIRE', true],
  ])('leaves an untouched %s alone when the key is absent from the update', async (field, stored) => {
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ [field]: stored }),
    } as never);

    await setSettings('user-1', { targets: TARGETS } as AssetAllocationSettings);

    expect(writtenPayload()[field]).toBe(stored);
  });
});

// E13 / E17 (doc/fire-ipotesi/README.md § 14.8): the emergency fund is written by the Calcolatore's save in both branches; 0 is a value, not an absence;
// the legacy share is only cleared (the save after the RE5 conversion sends it undefined).
describe('fireEmergencyFund — il fondo di emergenza in euro', () => {
  it.each([0, 30_000])('is written as %s in both branches', async (value) => {
    await setSettings('user-1', { targets: TARGETS, fireEmergencyFund: value } as AssetAllocationSettings);
    expect(writtenPayload().fireEmergencyFund).toBe(value);

    vi.mocked(setDoc).mockClear();
    await setSettings('user-1', { fireEmergencyFund: value } as AssetAllocationSettings);
    expect(writtenPayload().fireEmergencyFund).toBe(value);
  });

  it('is cleared by an empty field: omitted in the setDoc branch, deleteField() in the merge branch', async () => {
    await setSettings('user-1', { targets: TARGETS, fireEmergencyFund: undefined } as AssetAllocationSettings);
    expect(writtenPayload()).not.toHaveProperty('fireEmergencyFund');

    vi.mocked(setDoc).mockClear();
    await setSettings('user-1', { fireEmergencyFund: undefined } as AssetAllocationSettings);
    expect(writtenPayload().fireEmergencyFund).toBe(DELETE_SENTINEL);
  });

  it('E13: the save after the conversion writes the fund and deletes the legacy share in both branches', async () => {
    await setSettings('user-1', { targets: TARGETS, fireEmergencyFund: 30_000, fireCashToInvestPct: undefined } as AssetAllocationSettings);
    expect(writtenPayload().fireEmergencyFund).toBe(30_000);
    expect(writtenPayload()).not.toHaveProperty('fireCashToInvestPct');

    vi.mocked(setDoc).mockClear();
    await setSettings('user-1', { fireEmergencyFund: 30_000, fireCashToInvestPct: undefined } as AssetAllocationSettings);
    expect(writtenPayload().fireEmergencyFund).toBe(30_000);
    expect(writtenPayload().fireCashToInvestPct).toBe(DELETE_SENTINEL);
  });
});

// F22 (doc/fire-ipotesi/README.md § 12.9): the dated flows are written by the Calcolatore's save in both branches; an empty list is a value (the user removed them all).
describe('firePortfolioIds — i portafogli che contano per il FIRE', () => {
  it('scrive la scelta, e «Tutto il patrimonio» la toglie nel ramo merge', async () => {
    await setSettings('user-1', { firePortfolioIds: ['pf-lungo'] } as unknown as AssetAllocationSettings);
    expect(writtenPayload().firePortfolioIds).toEqual(['pf-lungo']);
    await setSettings('user-1', { firePortfolioIds: undefined } as unknown as AssetAllocationSettings);
    expect(writtenPayload().firePortfolioIds).toBe(DELETE_SENTINEL);
  });
});

describe('fireDatedFlows — i flussi nel tempo', () => {
  it.each([[STORED_DATED_FLOWS], [[]]])('is written as %j in both branches', async (value) => {
    await setSettings('user-1', { targets: TARGETS, fireDatedFlows: value } as AssetAllocationSettings);
    expect(writtenPayload().fireDatedFlows).toEqual(value);

    vi.mocked(setDoc).mockClear();
    await setSettings('user-1', { fireDatedFlows: value } as AssetAllocationSettings);
    expect(writtenPayload().fireDatedFlows).toEqual(value);
  });
});

// E6 (doc/fire-ipotesi/README.md § 10.8): the Calcolatore's «Età obiettivo» and Coast FIRE's are ONE field.
describe('coastFireRetirementAge — una sola età obiettivo per la pagina', () => {
  it('is written by the Calcolatore\'s save in both branches and read back by getSettings', async () => {
    await setSettings('user-1', { targets: TARGETS, coastFireRetirementAge: 52 } as AssetAllocationSettings);
    expect(writtenPayload().coastFireRetirementAge).toBe(52);

    vi.mocked(setDoc).mockClear();
    await setSettings('user-1', { coastFireRetirementAge: 52 } as AssetAllocationSettings);
    expect(writtenPayload().coastFireRetirementAge).toBe(52);

    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ coastFireRetirementAge: 52 }),
    } as never);
    expect((await getSettings('user-1'))?.coastFireRetirementAge).toBe(52);
  });
});

describe('setSettings — scrittura, ramo senza targets (merge: true)', () => {
  it('writes the performance-base and pension-return settings', async () => {
    await setSettings('user-1', {
      performanceIncludesPensionFunds: true,
      performanceIncludesExcludedAssets: false,
      performanceExcludesCash: false,
      pensionReturnStartMonth: '2026-07',
    } as AssetAllocationSettings);

    expect(writtenPayload()).toMatchObject({
      performanceIncludesPensionFunds: true,
      performanceIncludesExcludedAssets: false,
      performanceExcludesCash: false,
      pensionReturnStartMonth: '2026-07',
    });
  });

  it('writes the RITA rule settings', async () => {
    await setSettings('user-1', {
      pensionInpsRetirementAge: 70,
      pensionRitaLongUnemployment: true,
    } as AssetAllocationSettings);

    expect(writtenPayload()).toMatchObject({
      pensionInpsRetirementAge: 70,
      pensionRitaLongUnemployment: true,
    });
  });

  it.each(['plannedAnnualExpenses', 'coastFireCustomExpenses'])('uses deleteField to clear %s, since omitting the key would keep it', async (field) => {
    await setSettings('user-1', { [field]: undefined } as unknown as AssetAllocationSettings);

    expect(writtenPayload()[field]).toBe(DELETE_SENTINEL);
  });

  it('uses deleteField to clear the start month, since omitting the key would keep it', async () => {
    await setSettings('user-1', {
      pensionReturnStartMonth: undefined,
    } as AssetAllocationSettings);

    expect(writtenPayload().pensionReturnStartMonth).toBe(DELETE_SENTINEL);
  });

  // Un flag di funzionalità deve sopravvivere a ENTRAMBE le catene: il ramo `targets` scrive
  // con setDoc senza merge, quindi un campo non ricopiato lì sparisce al primo salvataggio
  // dell'allocazione (doc/guide/impostazioni.md § Settings — the FIVE places).
  it('writes expenseSplitEnabled through both chains', async () => {
    await setSettings('user-1', { expenseSplitEnabled: true } as AssetAllocationSettings);
    expect(writtenPayload().expenseSplitEnabled).toBe(true);

    await setSettings('user-1', { targets: TARGETS, expenseSplitEnabled: true } as AssetAllocationSettings);
    expect(writtenPayload().expenseSplitEnabled).toBe(true);
  });

  it('writes spendingRolesEnabled through both chains', async () => {
    await setSettings('user-1', { spendingRolesEnabled: true } as AssetAllocationSettings);
    expect(writtenPayload().spendingRolesEnabled).toBe(true);

    await setSettings('user-1', { targets: TARGETS, spendingRolesEnabled: true } as AssetAllocationSettings);
    expect(writtenPayload().spendingRolesEnabled).toBe(true);
  });

  it('writes monteCarloMarket through both chains', async () => {
    // The merge chain deletes every key the v2 does not carry, so no stale v1 body or restored field survives the recursive merge.
    await setSettings('user-1', { monteCarloMarket: STORED_MONTE_CARLO_MARKET } as AssetAllocationSettings);
    const merged = writtenPayload().monteCarloMarket as { version: number; scenarios: unknown; hedged: unknown; inflationRate: number; goldSubCategory: unknown; classes: Record<string, unknown>; correlations: unknown; leverageSpread: number };
    expect(merged.version).toBe(2);
    expect(merged.scenarios).toBe(DELETE_SENTINEL);
    expect(merged.hedged).toBe(DELETE_SENTINEL);
    expect(merged.inflationRate).toBe(2.5);
    expect(merged.goldSubCategory).toBeNull();
    expect(merged.classes.equity).toEqual({ cagr: 6.5, premium: DELETE_SENTINEL, volatility: DELETE_SENTINEL, uncertainty: 3 });
    expect(merged.classes.bonds).toEqual({ cagr: DELETE_SENTINEL, premium: DELETE_SENTINEL, volatility: DELETE_SENTINEL, uncertainty: DELETE_SENTINEL });
    expect(merged.classes.carry).toEqual({ cagr: DELETE_SENTINEL, premium: 2.5, volatility: 21, uncertainty: DELETE_SENTINEL });
    expect(merged.correlations).toEqual(STORED_MONTE_CARLO_MARKET.correlations);
    expect(merged.leverageSpread).toBe(3);

    await setSettings('user-1', { targets: TARGETS, monteCarloMarket: STORED_MONTE_CARLO_MARKET } as AssetAllocationSettings);
    expect(writtenPayload().monteCarloMarket).toEqual(STORED_MONTE_CARLO_MARKET);
  });

  it('writes idealAllocation through both chains', async () => {
    await setSettings('user-1', { idealAllocation: STORED_IDEAL_ALLOCATION } as AssetAllocationSettings);
    expect(writtenPayload().idealAllocation).toEqual(STORED_IDEAL_ALLOCATION);

    await setSettings('user-1', {
      targets: TARGETS,
      idealAllocation: STORED_IDEAL_ALLOCATION,
    } as AssetAllocationSettings);
    expect(writtenPayload().idealAllocation).toEqual(STORED_IDEAL_ALLOCATION);
  });

  // RV6 / PT7: «Salva i criteri» (Allocazione › Accumulo) sends ONLY idealAllocation.
  it('writes the objectives alone: no other setting is in the payload', async () => {
    await setSettings('user-1', { idealAllocation: STORED_IDEAL_ALLOCATION } as AssetAllocationSettings);

    const payload = writtenPayload();
    expect(payload.idealAllocation).toEqual(STORED_IDEAL_ALLOCATION);
    expect(Object.keys(payload).filter((key) => key !== 'idealAllocation' && key !== 'userId' && key !== 'updatedAt')).toEqual([]);
  });

  it('does not touch the start month when the key is absent from the update', async () => {
    await setSettings('user-1', { costCentersEnabled: true } as AssetAllocationSettings);

    expect(writtenPayload()).not.toHaveProperty('pensionReturnStartMonth');
  });

  // Lo stesso per gli altri quattro campi svuotabili: qui si scrive con merge, quindi omettere
  // la chiave lascerebbe il valore vecchio — serve un deleteField() esplicito (2026-08-29).
  it.each(['userAge', 'riskFreeRate', 'dividendIncomeCategoryId', 'dividendIncomeSubCategoryId', 'idealAllocation', 'rebalanceRule', 'monteCarloMarket', 'dividendCashAssetId', 'transferFeeCategoryId', 'transferFeeSubCategoryId'])(
    'uses deleteField to clear %s, since omitting the key would keep it',
    async (field) => {
      await setSettings('user-1', { [field]: undefined } as unknown as AssetAllocationSettings);

      expect(writtenPayload()[field]).toBe(DELETE_SENTINEL);
    }
  );

  it.each(['userAge', 'riskFreeRate', 'dividendIncomeCategoryId', 'dividendIncomeSubCategoryId', 'idealAllocation', 'rebalanceRule', 'monteCarloMarket', 'dividendCashAssetId', 'transferFeeCategoryId', 'transferFeeSubCategoryId'])(
    'does not touch %s when the key is absent from the update',
    async (field) => {
      await setSettings('user-1', { costCentersEnabled: true } as AssetAllocationSettings);

      expect(writtenPayload()).not.toHaveProperty(field);
    }
  );
});

// H1 (doc/fire-ipotesi/README.md § 15, T8/T9): «Il mio piano» writes ALL its fields with ONE setSettings; the IRPEF brackets are
// written from Impostazioni › Avanzate and must survive the plan's save (it never sends them).
describe('«Il mio piano» — il salvataggio unico', () => {
  const PLAN_STORED = {
    userAge: 45,
    coastFireRetirementAge: 60,
    withdrawalRate: 3.5,
    plannedAnnualExpenses: 25_200,
    fireEmergencyFund: 30_000,
    fireCashToInvestPct: 35,
    coastFireCustomExpenses: 29_000,
    coastFireTaxBrackets: [{ id: 'b1', upTo: 28_000, rate: 23 }, { id: 'b2', upTo: null, rate: 43 }],
  };

  it('scrive i dieci campi del piano in un solo setDoc, toglie i vuoti e lascia stare gli scaglioni', async () => {
    const { buildPlanPayload, planFormFromSettings } = await import('@/lib/utils/firePlan');
    vi.mocked(getDoc).mockResolvedValue({ exists: () => true, data: () => PLAN_STORED } as never);
    const form = { ...planFormFromSettings({ ...PLAN_STORED, targets: TARGETS } as AssetAllocationSettings), plannedExpenses: '', respectPensionLock: true, ritaLongUnemployment: true, inpsRetirementAge: '65' };
    const { payload } = buildPlanPayload(form, { derivedFund: undefined, currentYear: 2026 });
    vi.mocked(setDoc).mockClear();

    await setSettings('user-1', { targets: TARGETS, ...payload } as AssetAllocationSettings);

    expect(vi.mocked(setDoc)).toHaveBeenCalledTimes(1);
    const written = writtenPayload();
    expect(written).toMatchObject({ userAge: 45, coastFireRetirementAge: 60, withdrawalRate: 3.5, fireEmergencyFund: 30_000, respectPensionLockInFire: true, pensionRitaLongUnemployment: true, pensionInpsRetirementAge: 65, fireDatedFlows: [] });
    // spesa svuotata, quota legacy e spesa Coast di prima: tolte (RE5, D5)
    expect(written).not.toHaveProperty('plannedAnnualExpenses');
    expect(written).not.toHaveProperty('fireCashToInvestPct');
    expect(written).not.toHaveProperty('coastFireCustomExpenses');
    // T9: gli scaglioni non sono del piano
    expect(written.coastFireTaxBrackets).toEqual(PLAN_STORED.coastFireTaxBrackets);
  });
});

describe('setSettings — il riepilogo della Panoramica', () => {
  // Il riepilogo resta fresco per tutto il giorno: ogni campo che il payload legge deve invalidarlo,
  // anche quando arriva da solo (prima reggeva per caso: Impostazioni manda sempre il bollo).
  beforeEach(() => vi.mocked(invalidateDashboardOverviewSummary).mockClear());

  it.each([
    ['goalBasedInvestingEnabled', { goalBasedInvestingEnabled: true }],
    ['pensionReturnStartMonth', { pensionReturnStartMonth: '2026-01' }],
    ['pensionReturnStartMonth svuotato', { pensionReturnStartMonth: undefined }],
    ['stampDutyEnabled', { stampDutyEnabled: false }],
  ])('invalida per %s', async (_field, update) => {
    await setSettings('user-1', update as Partial<AssetAllocationSettings> as AssetAllocationSettings);

    expect(invalidateDashboardOverviewSummary).toHaveBeenCalledWith('user-1', 'overview_settings_updated');
  });

  it('non invalida per un campo che il payload non legge', async () => {
    await setSettings('user-1', { costCentersEnabled: true } as AssetAllocationSettings);

    expect(invalidateDashboardOverviewSummary).not.toHaveBeenCalled();
  });
});

describe('Impostazioni «Salva» ∘ setSettings — the fork’s fields survive a save from the page', () => {
  // S1 (doc/allineamento-upstream/README.md § 5): the page composes its document from the slices; a
  // field the compose forgot must not vanish. Since RU8 the document carries no `targets`, so the
  // write MERGES: every field the page does not name stays as the server has it.
  it('merges, never replacing the targets, and writes nothing of the market or the plan it does not own', async () => {
    const result = composeSettingsDocument(sliceSettings(STORED_SETTINGS), STORED_SETTINGS);
    if (!result.ok) throw new Error(`compose refused: ${result.tab}`);

    await setSettings('user-1', result.document);
    const written = writtenPayload();

    expect(vi.mocked(setDoc).mock.calls.at(-1)?.[2]).toEqual({ merge: true });
    expect('targets' in written).toBe(false);
    expect('monteCarloMarket' in written).toBe(false);
    expect('coastFireTaxBrackets' in written).toBe(false);
    // What the page carries through is the document read just before, unchanged.
    expect(written.fireDatedFlows).toEqual(STORED_DATED_FLOWS);
    expect(written.fireEmergencyFund).toBe(STORED_SETTINGS.fireEmergencyFund);
    expect(written.plannedAnnualExpenses).toBe(STORED_SETTINGS.plannedAnnualExpenses);
    expect(STORED_IDEAL_ALLOCATION).toBeDefined();
  });
});

/**
 * M1 of the data-model review, closed by RU8 (doc/riordino-ui/ondata-2.md § 10, criterion 12): a
 * «Salva» of Impostazioni from a page opened BEFORE Strategia saved the targets must not bring the
 * old targets back. Run on the real `setSettings` over a one-document store that behaves as Firestore
 * does: `setDoc` without merge replaces the document, with merge recurses into maps.
 */
describe('M1 — a stale Impostazioni «Salva» keeps the targets saved in Strategia', () => {
  type Doc = Record<string, unknown>;
  const isMap = (value: unknown): value is Doc => !!value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date);
  const mergeInto = (base: Doc, patch: Doc): Doc => {
    const out: Doc = { ...base };
    for (const [key, value] of Object.entries(patch)) {
      if (value === DELETE_SENTINEL) delete out[key];
      else if (isMap(value) && isMap(out[key])) out[key] = mergeInto(out[key] as Doc, value);
      else out[key] = value;
    }
    return out;
  };

  it('Strategia saves Azioni 70 over 60; the stale page saves an email; the document still says 70', async () => {
    let stored: Doc = {
      ...STORED_SETTINGS,
      targets: { equity: { targetPercentage: 60 }, bonds: { targetPercentage: 40 } },
      monthlyEmailEnabled: false,
    };
    vi.mocked(getDoc).mockImplementation(async () => ({ exists: () => true, data: () => stored }) as never);
    vi.mocked(setDoc).mockImplementation(async (_ref, data, options) => {
      stored = (options as { merge?: boolean } | undefined)?.merge ? mergeInto(stored, data as Doc) : (data as Doc);
    });

    // The Impostazioni page is opened: its draft is the document with Azioni at 60.
    const staleSlices = sliceSettings(stored as unknown as AssetAllocationSettings);

    // Strategia saves Azioni 70 (the write of «Salva i target»: targets + the two source fields).
    await setSettings('user-1', {
      targets: { equity: { targetPercentage: 70 }, bonds: { targetPercentage: 30 } } as unknown as AssetAllocationTarget,
      autoCalculateEquityBonds: false,
      goalDrivenAllocationEnabled: false,
    } as AssetAllocationSettings);

    // The stale page turns the monthly email on and saves, pre-reading the current document.
    const edited = { ...staleSlices, account: { ...staleSlices.account, monthlyEmailEnabled: true } };
    const result = composeSettingsDocument(edited, stored as unknown as AssetAllocationSettings, { saved: staleSlices, effectiveGoldSubCategory: null });
    if (!result.ok) throw new Error('compose refused');
    await setSettings('user-1', result.document);

    expect((stored.targets as Record<string, { targetPercentage: number }>).equity.targetPercentage).toBe(70);
    expect(stored.monthlyEmailEnabled).toBe(true);
  });

  // AR4 (criterion 17): the rebalance rule is Strategia's. A stale Impostazioni «Salva» carries it through
  // from the document read just before, and a «Salva i target» that does not touch it keeps it too.
  it('a rule saved in Strategia survives a stale Impostazioni «Salva» and a later targets-only save', async () => {
    let stored: Doc = { ...STORED_SETTINGS, rebalanceRule: undefined, targets: { equity: { targetPercentage: 60 }, bonds: { targetPercentage: 40 } } };
    delete stored.rebalanceRule;
    vi.mocked(getDoc).mockImplementation(async () => ({ exists: () => true, data: () => stored }) as never);
    vi.mocked(setDoc).mockImplementation(async (_ref, data, options) => {
      stored = (options as { merge?: boolean } | undefined)?.merge ? mergeInto(stored, data as Doc) : (data as Doc);
    });

    const staleSlices = sliceSettings(stored as unknown as AssetAllocationSettings);

    // Strategia saves the targets together with ±5% / only new money.
    await setSettings('user-1', {
      targets: { equity: { targetPercentage: 60 }, bonds: { targetPercentage: 40 } } as unknown as AssetAllocationTarget,
      autoCalculateEquityBonds: false,
      goalDrivenAllocationEnabled: false,
      rebalanceRule: STORED_REBALANCE_RULE,
    } as AssetAllocationSettings);
    expect(stored.rebalanceRule).toEqual(STORED_REBALANCE_RULE);

    // The stale page (opened before the rule existed) saves an edit.
    const edited = { ...staleSlices, account: { ...staleSlices.account, monthlyEmailEnabled: true } };
    const result = composeSettingsDocument(edited, stored as unknown as AssetAllocationSettings, { saved: staleSlices, effectiveGoldSubCategory: null });
    if (!result.ok) throw new Error('compose refused');
    await setSettings('user-1', result.document);
    expect(stored.rebalanceRule).toEqual(STORED_REBALANCE_RULE);

    // A targets-only save (the rule unchanged, so absent from the write) keeps it as well.
    await setSettings('user-1', {
      targets: { equity: { targetPercentage: 70 }, bonds: { targetPercentage: 30 } } as unknown as AssetAllocationTarget,
      autoCalculateEquityBonds: false,
      goalDrivenAllocationEnabled: false,
    } as AssetAllocationSettings);
    expect(stored.rebalanceRule).toEqual(STORED_REBALANCE_RULE);
    expect((stored.targets as Record<string, { targetPercentage: number }>).equity.targetPercentage).toBe(70);
  });
});
