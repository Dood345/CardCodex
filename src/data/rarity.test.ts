import { describe, expect, it } from 'vitest';
import { groupByRarity, NO_RARITY, rarityOf } from './rarity';
import { asCardSort } from './sorting';

const names = (game: 'mtg' | 'ygo' | 'pokemon', ...rarities: (string | undefined)[]) => groupByRarity(game, rarities.map((rarity) => ({ rarity })), (c) => c).map((g) => `${g.name} ${g.items.length}`);

describe('cards by rarity', () => {
  it('runs from the rarest to the common ones in Magic, mythic and special included', () => {
    expect(names('mtg', 'Common', 'Rare', 'Uncommon', 'Mythic Rare', 'Common', 'Special')).toEqual(['Mythic Rare 1', 'Special 1', 'Rare 1', 'Uncommon 1', 'Common 2']);
  });

  it('keeps the order the cards came in within a rarity', () => {
    const cards = [{ id: 1, rarity: 'Common' }, { id: 2, rarity: 'Rare' }, { id: 3, rarity: 'Common' }];
    expect(groupByRarity('mtg', cards, (c) => c).flatMap((g) => g.items.map((c) => c.id))).toEqual([2, 1, 3]);
  });

  it('puts a Yu-Gi-Oh! number printed in several rarities with the rarest, whatever else the field holds', () => {
    expect(rarityOf('ygo', 'Secret Rare / Starlight Rare / Ultra Rare').name).toBe('Starlight Rare');
    expect(rarityOf('ygo', "Collector's Rare / PLatinum Secret Rare / Ultra Rare").name).toBe("Collector's Rare");
    expect(rarityOf('ygo', '2 / Common').name).toBe('Common');
  });

  it('puts a rarity it does not know after those it does, and no rarity last', () => {
    expect(names('pokemon', undefined, 'Brand New Rare', 'Common', 'None', 'Secret Rare')).toEqual(['Secret Rare 1', 'Common 1', 'Brand New Rare 1', `${NO_RARITY} 2`]);
  });

  it('is a choice of its own on the set page', () => {
    expect(asCardSort('rarity', false)).toBe('rarity');
  });
});
