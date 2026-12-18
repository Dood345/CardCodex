/**
 * Every printing of a scanned card, for the "Which card is it?" sheet.
 *
 * A scan's candidate carries at most a dozen alternatives, and a name is often printed far more
 * often than that (Wall of Swords 23 times, Pikachu 146, a basic Forest 881), so the printing in
 * hand could be missing from the choices altogether. These helpers list them all, in the catalog's
 * own order (ordinary printings first, then newest first), and narrow a long list by what tells
 * printings apart: the set's name or code, the number, the year. Pure.
 */
import type { CatalogIndex } from '@/data/catalog';
import { normalizeText } from '@/data/normalize';
import type { CatalogCard } from '@/data/types';

/**
 * The printings of `card`, itself included: the cards of its name, and where the game has an id for
 * "the same card" (Magic's Oracle id, a Yu-Gi-Oh! passcode) only those that share it, so a token named
 * like a card is not one of its printings. For Pokémon these are all the cards of the name, different
 * pictures and attacks included, which is what a name-only read cannot tell apart.
 */
export function printingsOfCard(card: CatalogCard, index: Pick<CatalogIndex, 'cardsByName'>): CatalogCard[] {
  const all = index.cardsByName.get(normalizeText(card.name)) ?? [];
  if (card.oid) return all.filter((c) => c.oid === card.oid);
  if (card.pc !== undefined) return all.filter((c) => c.pc === card.pc);
  return all;
}

/**
 * `cards` narrowed to those whose set name, set code, number, year or rarity hold every word of
 * `query` ("revised", "3ed", "1994", "lob en"). An empty query keeps them all.
 */
export function filterPrintings(cards: readonly CatalogCard[], index: Pick<CatalogIndex, 'setsById'>, query: string): CatalogCard[] {
  const words = normalizeText(query).split(' ').filter(Boolean);
  if (!words.length) return [...cards];
  return cards.filter((c) => {
    const set = index.setsById.get(c.set);
    const text = ` ${normalizeText(`${set?.name ?? ''} ${c.set} ${c.num} ${(set?.releaseDate ?? '').slice(0, 4)} ${c.rarity ?? ''} ${c.name}`)}`;
    return words.every((w) => text.includes(` ${w}`));
  });
}
