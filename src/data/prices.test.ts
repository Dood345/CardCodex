import { describe, expect, it } from 'vitest';
import type { PriceFile } from '@/prices/format';
import type { CollectionEntry } from './db';
import { collectionValue, formatAsOf, priceKey, PRICES_REFRESH_MS, PRICES_RETRY_MS, pricesDue, pricesOf } from './prices';

const file = (game: string, cards: PriceFile['cards']): PriceFile => ({
  version: 1,
  game,
  builtAt: '2026-12-05T21:45:00.000Z',
  asOf: '2026-12-05T20:04:00.000Z',
  currency: 'USD',
  source: 'test',
  labels: [
    ['Normal', 'n'],
    ['Foil', 'h'],
  ],
  cards,
});

const entry = (cardId: string, qty: number, variants?: CollectionEntry['variants']): CollectionEntry => ({ cardId, qty, variants, wanted: 0, addedAt: 0, updatedAt: 0 });

describe('priceKey', () => {
  it('is the card id without the game prefix', () => {
    expect(priceKey('pokemon', 'sv01-001')).toBe('sv01-001');
    expect(priceKey('ygo', 'ygo:LOB-EN001')).toBe('LOB-EN001');
    expect(priceKey('ygo', 'ygo:PRM-EN001~84013237')).toBe('PRM-EN001~84013237');
    expect(priceKey('mtg', 'mtg:lea-161')).toBe('lea-161');
  });
});

describe('pricesDue', () => {
  const now = 1_800_000_000_000;
  const stored = (age: number) => ({ file: file('mtg', {}), fetchedAt: now - age });

  it('asks when nothing is stored, and again once the stored file is hours old', () => {
    expect(pricesDue({ stored: null, failedAt: 0 }, now)).toBe(true);
    expect(pricesDue({ stored: stored(60_000), failedAt: 0 }, now)).toBe(false);
    expect(pricesDue({ stored: stored(PRICES_REFRESH_MS), failedAt: 0 }, now)).toBe(true);
  });

  it('waits a while after a failed download', () => {
    expect(pricesDue({ stored: null, failedAt: now - 60_000 }, now)).toBe(false);
    expect(pricesDue({ stored: null, failedAt: now - PRICES_RETRY_MS }, now)).toBe(true);
  });
});

describe('pricesOf', () => {
  const prices = pricesOf('mtg', file('mtg', { 'lea-161': [0, 45000], 'm10-146': [0, 125, 1, 950] }));

  it('looks a card up by its catalog id', () => {
    expect(prices.of('mtg:m10-146').map((p) => [p.label, p.cents])).toEqual([
      ['Normal', 125],
      ['Foil', 950],
    ]);
    expect(prices.each('mtg:lea-161')).toBe(45000);
    expect(prices.each('mtg:pvan-104')).toBeUndefined();
    // A Pokémon card whose id happens to read like a Magic key is not this game's card.
    expect(prices.of('lea-161')).toEqual([]);
    expect(prices.of('ygo:lea-161')).toEqual([]);
  });

  it('values the owned copies of an entry', () => {
    expect(prices.owned(entry('mtg:m10-146', 4))).toBe(500);
    expect(prices.owned(entry('mtg:m10-146', 4, { normal: 3, holo: 1 }))).toBe(3 * 125 + 950);
    expect(prices.owned(entry('mtg:pvan-104', 1))).toBeUndefined();
    expect(prices.owned(undefined)).toBeUndefined();
  });

  it('adds a collection up and says how much of it has a price', () => {
    const entries = [entry('mtg:m10-146', 4), entry('mtg:lea-161', 1), entry('mtg:pvan-104', 2), entry('mtg:isd-51', 0)];
    expect(collectionValue(prices, entries)).toEqual({ cents: 45500, priced: 2, owned: 3 });
    // The other games' cards in the same collection are not counted, priced or not.
    expect(collectionValue(prices, [...entries, entry('sv01-001', 9), entry('lea-161', 2), entry('ygo:LOB-001', 1)])).toEqual({ cents: 45500, priced: 2, owned: 3 });
  });
});

describe('formatAsOf', () => {
  it('writes the date a price is from, and nothing for a date it cannot read', () => {
    expect(formatAsOf('2026-12-05T12:00:00.000Z')).toMatch(/2026/);
    expect(formatAsOf('soon')).toBe('');
  });
});
