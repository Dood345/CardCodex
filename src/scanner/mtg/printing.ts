/**
 * Which printing of a Magic card this is, once the card is known. Artwork cannot say: three printings in
 * four share theirs with another. What can is what the card prints and how:
 *
 *   since July 2014      set code and collector number at the bottom left: these name the printing
 *   since June 1998      a collector number ("123/350"), the set symbol, the year
 *   since June 1994      the year, in the artist's credit (Legends, The Dark) or a line of its own (from
 *                        Fallen Empires on), and the set symbol, where the set has one
 *   before that          the symbol of an expansion; the core sets print nothing, and only the border and
 *                        the wording (below) are left
 *
 * Each clue read adds to the printings it fits and takes from those it contradicts. Only the card's own
 * printings are weighed, so a smudged clue picks among a handful, and a clue not read says nothing.
 */
import type { CatalogCard, CatalogSet } from '@/data/types';
import { boundedDamerau, normalizeName } from '../ocr-normalize';
import type { RecognizedLine } from '../types';
import type { SymbolHit } from './symbol';

const NUMBER_FROM = '1998-06-15';
const CODE_FROM = '2014-07-18';
const YEAR_FROM = '1994-06-01';

/** Sets that print the year in the old credit: "Illus. © 1994 Pete Venters". */
const DATED_CREDIT: ReadonlySet<string> = new Set(['leg', 'sum', 'drk']);

/** Core sets that print no symbol at all, though Scryfall draws one for its own pages. */
export const NO_SYMBOL: ReadonlySet<string> = new Set(['lea', 'leb', '2ed', '3ed', '4ed', '5ed', 'sum', 'ced', 'cei', 'fbb', '4bb', 'rqs', 'itp', 'ath']);
/** Sets of reprints that carry the symbol of the set each card comes from. */
export const BORROWS_SYMBOL: ReadonlySet<string> = new Set(['chr', 'bchr', 'ren', 'rin', 'brb', 'cst', 'mgb', 'plst', 'ulst']);
/** Sets printed with a white border, whole or nearly so (their foils, numbered with a star, are black). From Scryfall's border_color. */
export const WHITE_BORDER: ReadonlySet<string> = new Set([
  '2ed', '3ed', 'sum', '4ed', '5ed', '6ed', '7ed', '8ed', '9ed', 'chr', 'rqs', 'itp', 'ath', 'ptk', 's99', 's00', 'brb', 'btd', 'dkm', 'psal', 'phuk',
]);
/** First printed with the words "Tap to …" and "Mono Artifact"; Revised replaced both with the tilted T and "Artifact". */
const WORDED_TAP: ReadonlySet<string> = new Set(['lea', 'leb', '2ed', 'ced', 'cei']);
const TAP_SIGN: ReadonlySet<string> = new Set(['3ed', 'fbb', 'sum']);

/** The symbol file of what a printing shows at the end of its type line; undefined when it shows none or another set's. */
export const printedSymbol = (set: CatalogSet): string | undefined => (NO_SYMBOL.has(set.id) || BORROWS_SYMBOL.has(set.id) ? undefined : set.icon);

export interface PrintingClues {
  /** Collector numbers in the bottom lines, lowercase, no leading zeros. */
  numbers: string[];
  /** Words of the bottom lines that could be a set code, lowercase, as read. */
  codes: string[];
  year?: number;
  /** Bottom lines, normalised, for the artists' names. */
  credits: string[];
  /** "Illus.", printed until 2003. */
  illus: boolean;
  /** "Illus. ©", printed until Fourth Edition. */
  oldCredit: boolean;
  /** 'words': "Tap to …" or "Mono Artifact" was read; 'sign': the rules were read and hold neither. */
  tap?: 'words' | 'sign';
  border?: 'black' | 'white';
  /** Ids of the printings with the picture on the card, and of those with another (./art.ts). */
  art?: { same: ReadonlySet<string>; other: ReadonlySet<string> };
  symbols: SymbolHit[];
}

const OF_RE = /\b([0-9OoIlSB]{1,3})([a-z]?)\s*[/|]\s*([0-9OoIlSB]{2,3})\b/;
const ALONE_RE = /(?:^|[^0-9/])([0-9OIl]{3,4})(?![0-9/])/g;
const digits = (s: string): string => s.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
const plain = (s: string): string => s.replace(/^0+(?=\d)/, '');

/** What the strips say about the printing. `text` is the rules box, `type` the type line. */
export function readClues(bottom: readonly RecognizedLine[], type: readonly RecognizedLine[], text: readonly RecognizedLine[]): PrintingClues {
  const clues: PrintingClues = { numbers: [], codes: [], credits: [], illus: false, oldCredit: false, symbols: [] };
  const thisYear = new Date().getFullYear() + 1;
  for (const { text: t } of bottom) {
    const of = OF_RE.exec(t);
    // A total of 25 or more: "3/5" is a creature's strength.
    if (of && Number(digits(of[3])) >= 25) clues.numbers.push(plain(digits(of[1])) + of[2].toLowerCase());
    for (const m of t.matchAll(ALONE_RE)) {
      const d = digits(m[1]);
      if (!/^(19|20)\d\d$/.test(d)) clues.numbers.push(plain(d));
    }
    for (const m of t.toUpperCase().matchAll(/\b[A-Z0-9]{3,5}\b/g)) clues.codes.push(m[0].toLowerCase());
    // "© 1993-1999": the later year is the printing's.
    for (const m of t.matchAll(/(?:19|20)\d\d/g)) {
      const y = Number(m[0]);
      if (y >= 1993 && y <= thisYear && (clues.year === undefined || y > clues.year)) clues.year = y;
    }
    if (/[il1|][l1|]{1,2}us/i.test(t)) clues.illus = true;
    if (/[il1|][l1|]{1,2}us\w*\W*\s*(?:©|\(c\)|@|®|[CO0]\b)\s*\S/i.test(t)) clues.oldCredit = true;
    clues.credits.push(normalizeName(t));
  }
  const rules = text.map((l) => l.text).join(' ');
  const typeLine = type.map((l) => l.text).join(' ');
  if (/\btap to\b|\btapping this\b/i.test(rules) || /\b(mono|poly|continuous) art[il1]fact/i.test(typeLine)) clues.tap = 'words';
  else if (rules.replace(/[^a-z]/gi, '').length >= 30) clues.tap = 'sign';
  return clues;
}

/** An artist's name as cards print it: in full, and without initials ("Melissa A. Benson" signs as Melissa Benson). Normalised. */
export function signatures(artist: string): string[] {
  const full = normalizeName(artist).split(' ').filter(Boolean);
  const short = full.filter((w) => w.length > 1 && w !== 'jr');
  return short.length > 1 && short.length < full.length ? [full.join(' '), short.join(' ')] : [full.join(' ')];
}

/** True when some run of words in the credits is this artist, a letter or two aside. */
const creditsName = (artist: string, credits: readonly string[]): boolean => signatures(artist).some((n) => creditsWords(n, credits));

function creditsWords(name: string, credits: readonly string[]): boolean {
  if (name.length < 5) return false;
  const n = name.split(' ').length;
  const budget = name.length >= 12 ? 3 : name.length >= 8 ? 2 : 1;
  for (const c of credits) {
    const words = c.split(' ');
    for (let i = 0; i + n <= words.length; i++) if (boundedDamerau(words.slice(i, i + n).join(' '), name, budget) <= budget) return true;
  }
  return false;
}

/** A symbol counts at this score when it also leads the next one; between the two marks it counts in part. */
export const SYMBOL_WEAK = 0.46;
export const SYMBOL_SURE = 0.68;

const EARLY_RUNS: Record<string, number> = { lea: 0.5, leb: 0.4, '2ed': 0.3, ced: 0.6, cei: 0.6, fbb: 0.5, '4bb': 0.5 };

/** How unlikely a printing is to be the one in hand, in the points below, before anything is read. */
export function printingRarity(card: CatalogCard): number {
  let r = 0;
  // A List card looks like its original, and the original is the one people hold.
  if (card.set === 'plst' || card.set === 'ulst') r += 1;
  if (card.set === 'sum') r += 1.5;
  // Alpha, Beta and Unlimited were small print runs beside Revised, which reads the same.
  r += EARLY_RUNS[card.set] ?? 0;
  if (card.big || card.memo) r += 1.5;
  if (card.lang) r += 1;
  if (card.kind) r += 0.5;
  return r;
}

/** Lead an ordinary printing keeps over its stamped twin, which nothing read can tell from it. */
const STAMPED_RARITY = 1.6;

/**
 * Promo sets filed apart by Scryfall ("pneo" beside "neo") hold the ordinary card with a gold date or a
 * planeswalker stamped on the picture, numbered 255s or 255p: the code, number and symbol printed on them
 * are the ordinary set's. Returns that set's id, or undefined for any other printing.
 */
export function stampedOf(card: CatalogCard, set: CatalogSet, setById: ReadonlyMap<string, CatalogSet>): string | undefined {
  if (set.id.length < 4 || set.id[0] !== 'p' || !/^\d+[spa]$/.test(card.num)) return undefined;
  const base = set.id.slice(1);
  return setById.has(base) ? base : undefined;
}

export interface RankedPrinting {
  card: CatalogCard;
  set: CatalogSet;
  score: number;
  /** Clues it fits, in words for the evidence line, which stands below the card's name and set. */
  fits: string[];
  /** It is named by what it prints (number, code or symbol), not only left over. */
  named: boolean;
  /** The card in hand shows another picture than this printing's. */
  otherPicture: boolean;
}

/**
 * True when what was read tells `top` from every other printing by itself: another picture, or two clues that
 * `top` fits and the other does not. One clue may be misread; two that agree hardly ever are.
 */
export function standsAlone(top: RankedPrinting, ranked: readonly RankedPrinting[]): boolean {
  return ranked.every((r) => r === top || (r.otherPicture && !top.otherPicture) || top.fits.filter((f) => !r.fits.includes(f)).length >= 2);
}

export interface PrintingContext {
  setById: ReadonlyMap<string, CatalogSet>;
  /** 0 for an ordinary printing, more for one few people hold; asked about last. */
  rarity: (card: CatalogCard) => number;
  /** The rules text has a tap ability, or the card is an artifact: its wording changed with Revised. */
  tapWording: boolean;
  /** Printings of the sets the user said they are scanning come first. */
  prefer?: ReadonlySet<string>;
}

/** The card's printings, best fit first. */
export function rankPrintings(cards: readonly CatalogCard[], clues: PrintingClues, ctx: PrintingContext): RankedPrinting[] {
  const artists = new Map<string, boolean>();
  for (const c of cards) if (c.artist && !artists.has(c.artist)) artists.set(c.artist, creditsName(c.artist, clues.credits));
  const artistRead = [...artists.values()].some(Boolean);
  const top = clues.symbols[0];
  const second = clues.symbols[1]?.score ?? 0;
  // 0..1: how far the best symbol is to be believed.
  const symbolTrust = top ? Math.max(0, Math.min(1, (top.score - SYMBOL_WEAK) / (SYMBOL_SURE - SYMBOL_WEAK))) * Math.min(1, 0.35 + (top.score - second) / 0.06) : 0;
  const symbolScore = new Map(clues.symbols.map((s) => [s.icon, s.score]));
  const out: RankedPrinting[] = [];
  for (const card of cards) {
    const set = ctx.setById.get(card.set);
    if (!set) continue;
    const date = set.releaseDate || '9999';
    const fits: string[] = [];
    let score = 0;
    let named = false;
    const twin = stampedOf(card, set, ctx.setById);
    const num = twin ? card.num.replace(/\D/g, '') : card.num.toLowerCase().replace(/[^a-z0-9]/g, '');
    const code = twin ?? card.set;
    if (date >= NUMBER_FROM && clues.numbers.includes(num)) {
      score += 3;
      named = true;
      fits.push(`number ${card.num}`);
    }
    if (date >= CODE_FROM && code.length >= 3 && clues.codes.some((c) => digits(c.toUpperCase()) === digits(code.toUpperCase()))) {
      score += 3;
      named = true;
      fits.push(`set ${code.toUpperCase()}`);
    }
    // Chronicles and its like carry the symbol of the older set a card comes from: that symbol fits them as well.
    const borrowed = symbolTrust > 0 && BORROWS_SYMBOL.has(set.id) && cards.some((c) => c.set !== card.set && ctx.setById.get(c.set)?.icon === top.icon && (ctx.setById.get(c.set)?.releaseDate ?? '') < date);
    const icon = printedSymbol(set);
    if (borrowed) score += 2.5 * symbolTrust;
    else if (symbolTrust > 0) {
      if (icon === top.icon) {
        score += 3.5 * symbolTrust;
        if (symbolTrust >= 0.5) {
          named = true;
          fits.push('set symbol');
        }
      } else if (icon) score -= 1.5 * symbolTrust * Math.min(1, (top.score - (symbolScore.get(icon) ?? 0)) / 0.08);
      else if (NO_SYMBOL.has(set.id)) score -= 1.5 * symbolTrust;
    }
    if (clues.year !== undefined) {
      const year = Number(date.slice(0, 4));
      if (date < YEAR_FROM) score -= 2;
      else if (year === clues.year) {
        score += 2;
        fits.push(`© ${clues.year}`);
      } else if (Math.abs(year - clues.year) === 1) score += 0.4;
      else score -= 1.5;
    } else if (clues.oldCredit) {
      if (date < YEAR_FROM) {
        score += 1.5;
        fits.push('undated "Illus. ©" credit');
      } else if (!DATED_CREDIT.has(card.set)) score -= 1;
    }
    if (clues.illus && date >= '2003-07-01') score -= 1;
    if (artistRead && card.artist) {
      if (artists.get(card.artist)) {
        score += 1.5;
        fits.push(`artist ${card.artist}`);
      } else score -= 1.5;
    }
    if (clues.art?.same.has(card.id)) {
      score += 3;
      // Only worth saying where another printing has another picture.
      if (clues.art.other.size) fits.unshift('the same picture');
    } else if (clues.art?.other.has(card.id)) score -= 2.5;
    if (clues.border) {
      const white = WHITE_BORDER.has(card.set) && !card.num.includes('★');
      if (white === (clues.border === 'white')) {
        score += 1;
        if (white) fits.push('white border');
      } else score -= 1.5;
    }
    if (ctx.tapWording && clues.tap) {
      if (WORDED_TAP.has(card.set)) {
        score += clues.tap === 'words' ? 1.5 : -0.8;
        if (clues.tap === 'words') fits.push('old tap wording');
      } else if (TAP_SIGN.has(card.set)) {
        score += clues.tap === 'sign' ? 0.5 : -1.5;
        if (clues.tap === 'sign') fits.push('tap sign, not the words');
      } else if (clues.tap === 'words') score -= 1.5;
    }
    if (ctx.prefer?.size) {
      if (ctx.prefer.has(card.set)) {
        score += 3;
        fits.push('the set you chose');
      } else score -= 3;
    }
    out.push({ card, set, score: score - ctx.rarity(card) - (twin ? STAMPED_RARITY : 0), fits, named, otherPicture: !!clues.art?.other.has(card.id) });
  }
  const at = new Map(out.map((r, i) => [r, i]));
  return out.sort((a, b) => b.score - a.score || at.get(a)! - at.get(b)!);
}
