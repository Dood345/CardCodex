/**
 * Magic's early core sets reprinted the same cards with the same art, text and frame, and print
 * nothing that names the set: no expansion symbol, no collector number and, before Fourth Edition,
 * no date. A Wall of Swords from Unlimited and one from Revised read alike to the scanner and nearly
 * alike to the eye. What does differ is the border, the corners, the depth of the colours and the
 * line at the bottom, and that is said wherever such printings are offered side by side: the scan
 * lists and the "Which card is it?" sheet (`GameProfile.printingTell`) and the card page's facts.
 *
 * Sources: Wizards of the Coast's own set histories and the long-standing collector guides agree on
 * these marks; each line names only what can be seen on the card in hand.
 */
import type { CatalogCard, CatalogSet } from '@/data/types';

/** How a printing of one of these sets is recognised, by set id. A few words: they sit under a card's name in a list. */
const TELLS: Record<string, string> = {
  lea: 'Black border, corners rounder than on any later printing',
  leb: 'Black border, ordinary corners',
  '2ed': 'White border, deep colours, a bevelled edge around the frame',
  '3ed': 'White border, pale colours, a flat frame, no date at the bottom',
  sum: 'Like Revised, but deep colours and "© 1994" in the artist credit; very rare',
  '4ed': 'White border, "© 1995" at the bottom',
  '5ed': 'White border, "© 1997" at the bottom',
  ced: 'Square corners, gold border on the back',
  cei: 'Square corners, gold border and "International Edition" on the back',
  fbb: 'Black border, printed in French, German or Italian',
  '4bb': 'Black border, not in English, "© 1995" at the bottom',
  chr: 'White border, with the expansion symbol of the set it reprints',
};

/** How this printing is told from the look-alike printings of its card, or undefined for a printing that says what it is. */
export function mtgPrintingTell(card: Pick<CatalogCard, 'set' | 'num'>, set?: Pick<CatalogSet, 'releaseDate'>): string | undefined {
  return TELLS[card.set] ?? stampTell(card, set);
}

/** The first set whose promo pack cards are the numbers ending in "p" (Core Set 2020); before it the letter meant other things. */
const PROMO_PACKS_FROM = '2019-07-12';

/** Promos that print the ordinary card's number, code and symbol, and differ by what is stamped on the picture ("PNEO 255s"). */
function stampTell(card: Pick<CatalogCard, 'set' | 'num'>, set?: Pick<CatalogSet, 'releaseDate'>): string | undefined {
  if (card.set.length < 4 || card.set[0] !== 'p') return undefined;
  if (/^\d+s$/.test(card.num)) return 'Prerelease card: a date or year stamped on the picture';
  if (/^\d+p$/.test(card.num) && (set?.releaseDate ?? '') >= PROMO_PACKS_FROM) return 'Promo pack card: a small planeswalker symbol stamped on the picture';
  return undefined;
}

/** The sets whose printings carry a tell (tests). */
export const MTG_LOOK_ALIKE_SETS: readonly string[] = Object.keys(TELLS);
