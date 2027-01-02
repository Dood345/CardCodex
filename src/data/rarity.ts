/**
 * Cards by rarity, rarest first, for a set's page and the collection. Each game has its own ladder; a rarity
 * that is on none (a new one, say) comes after those that are, and cards without one come last.
 */
import type { GameId } from '@/games/ids';
import type { CatalogCard } from './types';

/** Rarest first, as the catalogs spell them (case aside). */
const LADDERS: Record<GameId, readonly string[]> = {
  // Scryfall's own order.
  mtg: ['Bonus', 'Mythic Rare', 'Special', 'Rare', 'Uncommon', 'Common'],
  // Across eras there is no official order: the modern symbols in theirs, older special kinds above the holo rares they were pulled beside.
  pokemon: [
    'Mega Hyper Rare', 'Hyper rare', 'Black White Rare', 'Special illustration rare', 'Secret Rare', 'Illustration rare', 'Shiny Ultra Rare', 'Mega Attack Rare',
    'Full Art Trainer', 'Ultra Rare', 'Shiny rare VMAX', 'Shiny rare V', 'Shiny rare', 'ACE SPEC Rare', 'Radiant Rare', 'Amazing Rare', 'LEGEND', 'Rare PRIME',
    'Rare Holo LV.X', 'Holo Rare VSTAR', 'Holo Rare VMAX', 'Holo Rare V', 'Double rare', 'Futuristic Rare', 'RGB Rare', 'Pikachu Rare', 'Classic Collection',
    'Holo Rare', 'Rare Holo', 'Rare', 'Uncommon', 'Common', 'Promo',
  ],
  ygo: [
    '10000 Secret Rare', 'Grand Master Rare', 'Starlight Rare', 'Ghost Rare', 'Ghost/Gold Rare', 'Quarter Century Secret Rare', "Collector's Rare",
    'Prismatic Secret Rare', 'Platinum Secret Rare', 'Ultra Secret Rare', 'Extra Secret Rare', 'Ultimate Rare', 'Gold Secret Rare', 'Secret Rare', 'Premium Gold Rare',
    'Gold Rare', 'Platinum Rare', "Ultra Rare (Pharaoh's Rare)", 'Duel Terminal Ultra Parallel Rare', 'Ultra Parallel Rare', 'Ultra Rare', 'Duel Terminal Super Parallel Rare',
    'Super Parallel Rare', 'Super Rare', 'Starfoil Rare', 'Shatterfoil Rare', 'Mosaic Rare', 'Duel Terminal Rare Parallel Rare', 'Rare',
    'Duel Terminal Normal Parallel Rare', 'Normal Parallel Rare', 'Super Short Print', 'Short Print', 'Common',
  ],
};

const RANKS = Object.fromEntries(
  Object.entries(LADDERS).map(([game, list]) => [game, new Map(list.map((name, rank) => [name.toLowerCase(), { name, rank }]))]),
) as Record<GameId, Map<string, { name: string; rank: number }>>;

/** The heading of cards without a rarity. */
export const NO_RARITY = 'No rarity';
const UNKNOWN = 1000;
const NONE = 2000;

/**
 * Where a card's rarity stands, 0 the rarest. A Yu-Gi-Oh! number printed in several rarities ("Secret Rare /
 * Ultra Rare") stands with the rarest of them.
 */
export function rarityOf(game: GameId, rarity: string | undefined): { name: string; rank: number } {
  if (!rarity || rarity === 'None') return { name: NO_RARITY, rank: NONE };
  const ranks = RANKS[game];
  let best = ranks.get(rarity.toLowerCase());
  if (!best) {
    for (const part of rarity.split(' / ')) {
      const r = ranks.get(part.trim().toLowerCase());
      if (r && (!best || r.rank < best.rank)) best = r;
    }
  }
  return best ?? { name: rarity, rank: UNKNOWN };
}

export interface RarityGroup<T> {
  name: string;
  items: T[];
}

/** `items` under one heading per rarity, rarest first; within one, in the order they came. */
export function groupByRarity<T>(game: GameId, items: readonly T[], cardOf: (item: T) => Pick<CatalogCard, 'rarity'>): RarityGroup<T>[] {
  const groups = new Map<string, RarityGroup<T> & { rank: number }>();
  for (const item of items) {
    const { name, rank } = rarityOf(game, cardOf(item).rarity);
    const g = groups.get(name);
    if (g) g.items.push(item);
    else groups.set(name, { name, rank, items: [item] });
  }
  return [...groups.values()].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)).map(({ name, items: list }) => ({ name, items: list }));
}
