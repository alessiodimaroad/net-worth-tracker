import { describe, expect, it } from 'vitest';
import { fromPaymentChoice, listPaymentChoices, NO_PAYMENT, suggestPaymentChoice, toPaymentChoice } from '@/lib/utils/externalPaymentChoice';
import type { ExternalPortfolio } from '@/types/externalPortfolios';

const portfolio = (id: string, link?: ExternalPortfolio['link']): ExternalPortfolio => ({
  id, name: id, lines: [], createdAt: '', updatedAt: '', link, instruments: [{ id: 'fund', name: 'Fondo', assetClass: 'equity' }],
});

describe('«Versamento per»', () => {
  it('reads back what it writes', () => {
    const whole = { externalPortfolioId: 'gift', externalInstrumentId: 'fund' };
    expect(fromPaymentChoice(toPaymentChoice(whole))).toEqual(whole);
    expect(fromPaymentChoice(toPaymentChoice({ externalPortfolioId: 'gift' }))).toEqual({ externalPortfolioId: 'gift' });
    expect(toPaymentChoice({})).toBe(NO_PAYMENT);
    expect(fromPaymentChoice(NO_PAYMENT)).toEqual({});
  });

  it('follows the linked category, the sub-category first, and nothing else', () => {
    const portfolios = [portfolio('all', { categoryId: 'altro', instrumentId: null }), portfolio('gift', { categoryId: 'altro', subCategoryId: 'regalo', instrumentId: 'fund' })];
    expect(suggestPaymentChoice(portfolios, 'altro', 'regalo')).toBe('gift|fund');
    expect(suggestPaymentChoice(portfolios, 'altro', 'pranzi')).toBe('all|');
    expect(suggestPaymentChoice([portfolios[1]], 'altro', 'pranzi')).toBe(NO_PAYMENT);
    expect(suggestPaymentChoice(portfolios, 'casa', undefined)).toBe(NO_PAYMENT);
    expect(suggestPaymentChoice(portfolios, undefined, undefined)).toBe(NO_PAYMENT);
  });

  it('offers each instrument and the liquidity', () => {
    expect(listPaymentChoices([portfolio('gift')])).toEqual([{ value: 'gift|fund', label: 'gift · Fondo' }, { value: 'gift|', label: 'gift · resta in liquidità' }]);
  });
});
