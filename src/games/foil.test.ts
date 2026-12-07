import { describe, expect, it } from 'vitest';
import type { CatalogCard } from '@/data/types';
import { foilOf, isShiny } from './foil';

const pokemon = (rarity: string | undefined, foil?: 1 | 2): CatalogCard => ({ id: 'base1-4', set: 'base1', num: '4', name: 'Card', cat: 'Pokemon', rarity, foil });
const ygo = (rarity: string | undefined): CatalogCard => ({ id: 'ygo:LOB-001', set: 'ygo:lob', num: 'LOB-001', name: 'Card', cat: 'Pokemon', rarity });
const mtg = (rarity: string): CatalogCard => ({ id: 'mtg:xln-91', set: 'mtg:xln', num: '91', name: 'Card', cat: 'Pokemon', rarity, sid: 'x' });

describe('foilOf, Pokémon', () => {
  it('goes by the finishes TCGdex records: no plain printing is foil, both printings is some', () => {
    expect(foilOf(pokemon('Rare', 1))).toBe('all');
    expect(foilOf(pokemon('Common', 1))).toBe('all');
    expect(foilOf(pokemon('Rare', 2))).toBe('some');
    expect(foilOf(pokemon('Rare'))).toBe('none');
    expect(foilOf(pokemon('Common'))).toBe('none');
  });
  it('counts every rarity above Rare as foil, whatever the finish record says', () => {
    for (const r of ['Holo Rare', 'Rare Holo', 'Ultra Rare', 'Secret Rare', 'Illustration rare', 'Double rare', 'Shiny rare', 'Hyper rare', 'ACE SPEC Rare', 'Holo Rare VMAX', 'Radiant Rare']) {
      expect(foilOf(pokemon(r)), r).toBe('all');
      expect(foilOf(pokemon(r, 2)), r).toBe('all');
    }
  });
  it('does not guess for Common, Uncommon, Rare, Promo, None or a card with no rarity', () => {
    for (const r of ['Common', 'Uncommon', 'Rare', 'Promo', 'None', undefined]) expect(foilOf(pokemon(r)), String(r)).toBe('none');
  });
});

describe('foilOf, Yu-Gi-Oh!', () => {
  it('has no foil for Common and the short prints, nor for Rare, whose name alone is foil', () => {
    for (const r of ['Common', 'Short Print', 'Super Short Print', 'Common / Short Print', 'Rare', 'Common / Rare', undefined]) expect(foilOf(ygo(r)), String(r)).toBe('none');
  });
  it('has foil for every rarity with a foil picture or coating', () => {
    for (const r of [
      'Super Rare',
      'Ultra Rare',
      'Secret Rare',
      'Ultimate Rare',
      'Ghost Rare',
      'Gold Rare',
      'Prismatic Secret Rare',
      'Starlight Rare',
      'Starfoil Rare',
      'Shatterfoil Rare',
      'Mosaic Rare',
      'Platinum Rare',
      'Duel Terminal Normal Parallel Rare',
      'Normal Parallel Rare',
      "Collector's Rare / Ultra Rare",
      'Ghost/Gold Rare',
      'Ultra Rare / Ultra Rare (Pharaoh\'s Rare)',
      'Quarter Century Secret Rare',
      '10000 Secret Rare',
      'Cr / Platinum Secret Rare / Ultimate Rare',
    ])
      expect(foilOf(ygo(r)), r).toBe('all');
  });
  it('is "some" for a code printed both plain and with foil', () => {
    for (const r of ['Common / Starfoil Rare', 'Common / Secret Rare', 'Rare / Ultimate Rare', 'Rare / Super Rare', 'Common / Duel Terminal Normal Parallel Rare']) expect(foilOf(ygo(r)), r).toBe('some');
  });
  it("leaves the source's notes that are not rarities out of it", () => {
    expect(foilOf(ygo('New'))).toBe('none');
    expect(foilOf(ygo('2 / Common'))).toBe('none');
    expect(foilOf(ygo('Rare / Reprint'))).toBe('none');
    expect(foilOf(ygo('New / Ultra Rare'))).toBe('all');
    expect(foilOf(ygo('3 / Secret Rare / Starlight Rare'))).toBe('all');
  });
});

describe('isShiny', () => {
  it('is true for a card whose every copy has foil, owned or not', () => {
    expect(isShiny(pokemon('Rare', 1))).toBe(true);
    expect(isShiny(pokemon('Rare', 1), null)).toBe(true);
    expect(isShiny(ygo('Ultra Rare'), { variants: undefined })).toBe(true);
  });
  it('is false for a plain card and for one printed both ways, until a holo or reverse holo copy is kept', () => {
    expect(isShiny(pokemon('Common'))).toBe(false);
    expect(isShiny(pokemon('Rare', 2))).toBe(false);
    expect(isShiny(pokemon('Rare', 2), { variants: { normal: 2 } })).toBe(false);
    expect(isShiny(pokemon('Rare', 2), { variants: { normal: 1, holo: 1 } })).toBe(true);
    expect(isShiny(pokemon('Common'), { variants: { reverse: 1 } })).toBe(true);
    expect(isShiny(ygo('Common / Starfoil Rare'), { variants: { holo: 1 } })).toBe(true);
    expect(isShiny(ygo('Common / Starfoil Rare'), { variants: { other: 1 } })).toBe(false);
  });
  it('is never true for Magic, whose pictures are shown as they are', () => {
    expect(foilOf(mtg('m'))).toBe('none');
    expect(isShiny(mtg('m'), { variants: { holo: 3 } })).toBe(false);
  });
});
