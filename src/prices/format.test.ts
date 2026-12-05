import { describe, expect, it } from 'vitest';
import { basePrice, finishPrices, formatCents, ownedValue, parsePriceFile, variantPrice, type PriceFile } from './format';

const file: PriceFile = {
  version: 1,
  game: 'pokemon',
  builtAt: '2026-12-05T21:45:00.000Z',
  asOf: '2026-12-05T20:04:00.000Z',
  currency: 'USD',
  source: 'TCGplayer market prices by way of TCGCSV',
  labels: [
    ['Normal', 'n'],
    ['Holofoil', 'h'],
    ['Reverse Holofoil', 'r'],
    ['Unlimited Holofoil', 'h'],
    ['1st Edition Holofoil', 'h'],
  ],
  cards: {
    'swsh3-136': [0, 30, 2, 43],
    'base1-4': [3, 51349, 4, 130000],
    'sv01-200': [1, 1250],
    'bad-1': [9, 100, 0, 0],
  },
};

describe('parsePriceFile', () => {
  it('accepts a file of the game asked for', () => {
    expect(parsePriceFile(JSON.parse(JSON.stringify(file)), 'pokemon')).toEqual(file);
  });

  it('refuses another game, another version and anything that is not a price file', () => {
    expect(parsePriceFile(file, 'mtg')).toBeNull();
    expect(parsePriceFile({ ...file, version: 2 })).toBeNull();
    expect(parsePriceFile({ ...file, currency: 'EUR' })).toBeNull();
    expect(parsePriceFile({ ...file, asOf: 'yesterday' })).toBeNull();
    expect(parsePriceFile({ ...file, labels: [['Normal', 'x']] })).toBeNull();
    expect(parsePriceFile({ ...file, cards: [] })).toBeNull();
    expect(parsePriceFile('404: Not Found')).toBeNull();
    expect(parsePriceFile(null)).toBeNull();
  });
});

describe('finishPrices', () => {
  it('reads label and cents pairs in the file order', () => {
    expect(finishPrices(file, 'swsh3-136')).toEqual([
      { label: 'Normal', cls: 'n', cents: 30 },
      { label: 'Reverse Holofoil', cls: 'r', cents: 43 },
    ]);
  });

  it('is empty for a card without a row, and skips a pair it cannot read', () => {
    expect(finishPrices(file, 'sv01-1')).toEqual([]);
    expect(finishPrices(file, 'constructor')).toEqual([]);
    expect(finishPrices(file, 'bad-1')).toEqual([]);
  });
});

describe('what a copy is counted at', () => {
  const pikachu = finishPrices(file, 'swsh3-136');
  const charizard = finishPrices(file, 'base1-4');

  it('is the first finish listed: the normal one when the card has one', () => {
    expect(basePrice(pikachu)?.cents).toBe(30);
  });

  it('is the unlimited foil of a card without a normal finish, not the first edition', () => {
    expect(basePrice(charizard)).toEqual({ label: 'Unlimited Holofoil', cls: 'h', cents: 51349 });
    expect(basePrice(finishPrices(file, 'sv01-200'))?.cents).toBe(1250);
    expect(basePrice([])).toBeUndefined();
  });

  it('follows the variant a copy is recorded under, and falls back to the base price', () => {
    expect(variantPrice(pikachu, 'reverse')?.cents).toBe(43);
    expect(variantPrice(pikachu, 'normal')?.cents).toBe(30);
    // No holofoil of this card: a copy filed under "holo" is counted as the normal one.
    expect(variantPrice(pikachu, 'holo')?.cents).toBe(30);
    expect(variantPrice(pikachu, 'other')?.cents).toBe(30);
  });
});

describe('ownedValue', () => {
  const pikachu = finishPrices(file, 'swsh3-136');

  it('counts every copy at the base price when no variants are recorded', () => {
    expect(ownedValue(pikachu, { qty: 3 })).toBe(90);
  });

  it('counts each recorded variant at its own price', () => {
    expect(ownedValue(pikachu, { qty: 3, variants: { normal: 1, reverse: 2 } })).toBe(30 + 2 * 43);
  });

  it('is undefined without copies or without a price', () => {
    expect(ownedValue(pikachu, { qty: 0 })).toBeUndefined();
    expect(ownedValue(pikachu, undefined)).toBeUndefined();
    expect(ownedValue([], { qty: 2 })).toBeUndefined();
  });
});

describe('formatCents', () => {
  it('writes dollars and cents', () => {
    expect(formatCents(30)).toBe('$0.30');
    expect(formatCents(120450)).toBe('$1,204.50');
  });

  it('drops the cents from a hundred dollars up when compact', () => {
    expect(formatCents(9950, true)).toBe('$99.50');
    expect(formatCents(23886, true)).toBe('$239');
    expect(formatCents(120450, true)).toBe('$1,205');
  });
});
