/**
 * "The List": Wizards of the Coast's reprints of cards from older sets, added to booster packs
 * (Set Boosters from Zendikar Rising in 2020; Unfinity Collector Boosters got a foil edition). A List
 * card is printed as the original was (art, frame, set symbol) and is told apart by a small
 * planeswalker symbol in its bottom-left corner. Scryfall files these printings as their own sets,
 * `plst` and `ulst`, and numbers a `plst` printing by the original's set code and collector number
 * ("XLN-91" is Ixalan 91), which is what lets the app link the two.
 *
 * Sources: https://magic.wizards.com/en/news/making-magic/set-boosters-2020-07-25 and
 * https://magic.wizards.com/en/news/feature/list-unfinity-un-usual-twist-list-2022-09-20.
 */
import type { CatalogCard, CatalogSet } from '@/data/types';
import { MTG_ID_PREFIX } from '../ids';
import type { ScanTwin, SetNote } from '../types';

/** Where a printing is looked up by id: the catalog index, or the scanner's own table. */
export interface CardLookup {
  cardsById: ReadonlyMap<string, CatalogCard>;
}

/** Scryfall's set for The List. */
export const MTG_LIST_SET = 'plst';
/** "The List (Unfinity Foil Edition)", numbered 1, 2, 3… and not by the original printing. */
export const MTG_LIST_UNFINITY_SET = 'ulst';

/** How a List card is told apart from the original printing. */
export const LIST_MARK = 'a small planeswalker symbol in the bottom-left corner';

export const isListSet = (setId: string): boolean => setId === MTG_LIST_SET || setId === MTG_LIST_UNFINITY_SET;

const SET_NOTES: Record<string, SetNote> = {
  [MTG_LIST_SET]: {
    tag: 'reprints of older cards',
    text: `Reprints of cards from older sets, which Wizards of the Coast added to booster packs. Each looks like its original printing, set symbol included; ${LIST_MARK} tells it apart.`,
  },
  [MTG_LIST_UNFINITY_SET]: {
    tag: 'foil reprints of older cards',
    text: `Foil reprints of older cards from Unfinity Collector Boosters, each with ${LIST_MARK}.`,
  },
};

/** What the Sets list and the set page say about a set that is not a set of new cards. */
export const mtgSetNote = (set: CatalogSet): SetNote | undefined => SET_NOTES[set.id];

/**
 * The printing a card of The List reprints, when the catalog has it: "XLN-91" → Ixalan 91. Undefined
 * for any other card, for a number that names no printing (a Magic Online set, say) and for a
 * number that names another card.
 */
export function listOriginal(card: CatalogCard, index: CardLookup): CatalogCard | undefined {
  if (card.set !== MTG_LIST_SET) return undefined;
  const m = /^([A-Za-z0-9]+)-(.+)$/.exec(card.num);
  if (!m) return undefined;
  const original = index.cardsById.get(`${MTG_ID_PREFIX}${m[1].toLowerCase()}-${m[2]}`);
  return original && original.oid === card.oid ? original : undefined;
}

/** The List's reprint of this printing, when there is one. */
export function listReprint(card: CatalogCard, index: CardLookup): CatalogCard | undefined {
  if (isListSet(card.set)) return undefined;
  const reprint = index.cardsById.get(`${MTG_ID_PREFIX}${MTG_LIST_SET}-${card.set.toUpperCase()}-${card.num}`);
  return reprint && reprint.oid === card.oid ? reprint : undefined;
}

/**
 * The printing a scan cannot tell from this one, with the question that does. A List card carries
 * the set code and collector number of the printing it reprints, so the scanner reads the two alike:
 * only the planeswalker symbol, which it does not look for, sets them apart. Undefined for a
 * printing with no such twin, which is most of them.
 */
export function listTwin(card: CatalogCard, index: CardLookup): ScanTwin | undefined {
  const reprint = listReprint(card, index);
  if (reprint) return { card: reprint, ask: `Is there ${LIST_MARK}? Then it is the copy from The List:` };
  const original = listOriginal(card, index);
  if (original) return { card: original, ask: 'No small planeswalker symbol in the bottom-left corner? Then it is the original printing:' };
  return undefined;
}
