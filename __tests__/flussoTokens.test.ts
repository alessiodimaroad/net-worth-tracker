/**
 * Every colour the Flusso asks `useCssColorTokens` for is resolved by the provider: a token outside
 * `THEME_HEX_TOKENS` silently gets its fallback, which is how the «Per tipo» view lost Lime Frost's
 * colours. The tokens are read from the tile's own source, so a new one cannot be forgotten.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEME_HEX_TOKENS } from '@/lib/utils/themePalette';
import { TYPE_COLORS } from '@/lib/utils/cashflowSankey';

describe('the Flusso colours', () => {
  it('asks only for tokens the provider resolves', () => {
    const source = readFileSync('components/cashflow/analisi/tiles/FlussoTile.tsx', 'utf8');
    const asked = [...source.matchAll(/: '(--(?:role|type-flow)-[a-z]+)'/g)].map((match) => match[1]);
    // Two of the roles view (sources, Budget) and five of the type view.
    expect(asked).toHaveLength(7);
    expect(asked.filter((token) => !THEME_HEX_TOKENS.includes(token))).toEqual([]);
  });

  it('keeps spending and debts apart in the historical palette', () => {
    expect(TYPE_COLORS.variable).not.toBe(TYPE_COLORS.debt);
  });
});
