/**
 * Which cards are shiny: printed with foil. The card page puts a foil sheen on these and their tiles
 * glint; a plain card gets neither (src/ui/HoloCard.tsx, `.card-shiny` in styles.css).
 *
 * Pokémon: TCGdex records the finishes each card was printed in, and the catalog keeps that as `foil`
 * (1: no plain printing; 2: both a plain and a holo one). Where that record is the default one, the
 * rarity decides: among the cards whose finishes are recorded, every rarity above Rare is foil
 * (Illustration rare 525 of 525, Double rare 335 of 339, Ultra Rare 869 of 870 of those not left at
 * "normal only"), so those names count as foil whatever the finish record says. "Rare" itself does not:
 * 1,180 Rare cards exist only as holo and 1,338 only plain, which is why the finish record is needed.
 *
 * Yu-Gi-Oh!: the rarity is the foiling. By Yugipedia's table of rarities (yugipedia.com/wiki/Rarity,
 * read 2026-12-06): Common, Short Print and Super Short Print have no foil; Rare has foil letters in
 * the name and nothing on the picture; every other rarity has a foil picture or a foil coating. A
 * printing code the source lists under several rarities ("Common / Starfoil Rare") is both.
 *
 * Magic: none. Foil printings exist, but the catalog does not record them, and nothing is drawn over a
 * Scryfall picture anyway.
 */
import type { CollectionEntry } from '@/data/db';
import type { CatalogCard } from '@/data/types';
import { gameOfId } from './ids';

/** Every copy has foil, some copies have, or none. */
export type Foil = 'all' | 'some' | 'none';

const POKEMON_PLAIN = new Set(['common', 'uncommon', 'rare', 'promo', 'none']);

const YGO_PLAIN = new Set(['common', 'short print', 'super short print', 'rare']);
/** A word that only a foil rarity has. "Rare" alone is in YGO_PLAIN; notes like "New" or "Reprint" match neither. */
const YGO_FOIL = /\b(super|ultra|secret|ultimate|ghost|gold|platinum|starlight|collector'?s?|cr|parallel|starfoil|shatterfoil|mosaic|prismatic|grand master)\b/i;

function pokemonFoil(card: CatalogCard): Foil {
  if (card.foil === 1) return 'all';
  if (card.rarity && !POKEMON_PLAIN.has(card.rarity.toLowerCase())) return 'all';
  return card.foil === 2 ? 'some' : 'none';
}

function ygoFoil(card: CatalogCard): Foil {
  let foil = 0;
  let plain = 0;
  for (const part of (card.rarity ?? '').split('/')) {
    const name = part.trim().toLowerCase();
    if (YGO_PLAIN.has(name)) plain++;
    else if (YGO_FOIL.test(name)) foil++;
  }
  if (!foil) return 'none';
  return plain ? 'some' : 'all';
}

export function foilOf(card: CatalogCard): Foil {
  const game = gameOfId(card.id);
  if (game === 'pokemon') return pokemonFoil(card);
  if (game === 'ygo') return ygoFoil(card);
  return 'none';
}

/**
 * Whether to show `card` as shiny: every copy of it has foil, or the user keeps a holo or reverse
 * holo copy of it (Track variants). Never for Magic.
 */
export function isShiny(card: CatalogCard, entry?: Pick<CollectionEntry, 'variants'> | null): boolean {
  if (gameOfId(card.id) === 'mtg') return false;
  if (foilOf(card) === 'all') return true;
  const v = entry?.variants;
  return !!v && (v.holo ?? 0) + (v.reverse ?? 0) > 0;
}
