import { describe, expect, it } from 'vitest';
import { convertValues, giveRestTo, resolveShares, valuesFromShares } from '@/lib/utils/portfolioShareInput';

describe('resolveShares', () => {
  it('reads percent and units, with the Italian comma', () => {
    expect(resolveShares('percent', { a: '30', b: '69,5' }, 0)).toEqual({ shares: [{ portfolioId: 'a', percent: 30 }, { portfolioId: 'b', percent: 69.5 }], assignedPct: 99.5, problem: null });
    expect(resolveShares('units', { a: '6', b: '14' }, 20).shares).toEqual([{ portfolioId: 'a', percent: 30 }, { portfolioId: 'b', percent: 70 }]);
  });

  it('refuses too much, a word, and units of nothing', () => {
    expect(resolveShares('percent', { a: '60', b: '50' }, 0).problem).toContain('100%');
    expect(resolveShares('units', { a: '21' }, 20).problem).toContain('quantità');
    expect(resolveShares('percent', { a: 'tutto' }, 0).problem).toContain('numero');
    expect(resolveShares('units', { a: '1' }, 0).problem).toContain('quantità');
    expect(resolveShares('percent', { a: '', b: '0' }, 0)).toEqual({ shares: [], assignedPct: 0, problem: null });
  });
});

describe('a new portfolio created halfway', () => {
  it('takes everything, or what was left, and keeps what was typed', () => {
    expect(giveRestTo('new', 'percent', {}, 20)).toEqual({ new: '100' });
    expect(giveRestTo('new', 'percent', { a: '30' }, 20)).toEqual({ a: '30', new: '70' });
    expect(giveRestTo('new', 'units', { a: '6' }, 20)).toEqual({ a: '6', new: '14' });
    expect(giveRestTo('new', 'percent', { a: '100' }, 20)).toEqual({ a: '100', new: '' });
  });
});

it('says the same split the other way and back', () => {
  const units = convertValues('percent', { a: '30', b: '70', c: '' }, 20);
  expect(units).toEqual({ a: '6', b: '14', c: '' });
  expect(convertValues('units', units, 20)).toEqual({ a: '30', b: '70', c: '' });
  expect(valuesFromShares([{ portfolioId: 'a', percent: 33.3333 }])).toEqual({ a: '33,3333' });
});
