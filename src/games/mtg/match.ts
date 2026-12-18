/**
 * Magic: The Gathering scan matcher: THE SCANNER'S SEAM.
 *
 * A small matcher so the Scan tab runs for Magic while the real one is built.
 * It reads the OCR lines of one card for:
 *   - the name line (top-left of the card): matched exactly, after
 *     normalisation, against Oracle names and the front-face names of
 *     double-faced cards; a mana cost read onto the end of the line is dropped;
 *   - the collector lines (bottom-left on cards since 2023: "0161 C" over
 *     "BLB • EN"; "161/280 R" on older modern frames): a set code and a
 *     number that together name one printing.
 *
 * A name is rarely one printing: Wall of Swords was printed 23 times, and the
 * core sets before 1999 print no set symbol, no collector number and, before
 * 1995, no date. So when the name is read and the printing is not, the
 * printings of that name are ranked by whatever else the card does print
 * (`PrintingCues`): the illustrator's credit, the copyright year, a collector
 * number or a set code read on its own, the "Illus. ©" form of the credit used
 * until Fourth Edition. What stays tied (Unlimited and Revised print the very
 * same lines) is asked: the candidate is not confident and the look-alikes
 * are its first alternatives, the common printings before the rare ones.
 *
 * A card of The List prints the set code and number of the printing it reprints (./the-list.ts), so
 * the two read alike: whichever is found, the other is its first alternative.
 * It returns at most one candidate per frame (single-card scanning), not the
 * per-card boxes the binder-page scanner needs. No artwork hashes exist for
 * Magic yet (`hashFileFor` in src/scanner/artwork.ts returns null), so
 * `artworkCards` is absent.
 *
 * The real matcher belongs in src/scanner/mtg/ next to the Yu-Gi-Oh! one, with
 * its own card OCR geometry, fuzzy name matching and per-card grouping of
 * lines; `createMatcher` in ./index.tsx is the one place to swap it in.
 */
import { normalizeText } from '@/data/normalize';
import { printingRank } from '@/data/catalog';
import type { Catalog, CatalogCard, CatalogSet } from '@/data/types';
import type { Box, RecognizedLine, ScanAlternative, ScanCandidate, ScanMatcher } from '@/scanner/types';
import { listTwin } from './the-list';

const MAX_ALTERNATIVES = 12;

/** "0161 C", "161/280 R", "161" → "161" (leading zeros dropped as Scryfall numbers have none). */
const NUMBER_RE = /\b0*(\d{1,4}[a-z]?)(?:\s*\/\s*\d{1,4})?(?:\s+[CURMSLTPD])?\b/i;
const SET_CODE_RE = /\b([A-Z0-9]{3,5})\b/g;

/**
 * A collector number that can be trusted without a set code beside it: "161/280" (a total of 25 or
 * more, so that a creature's "3/5" is not one) or a line that is a number and a rarity letter ("0161 C").
 */
const COLLECTOR_OF_RE = /\b0*(\d{1,3}[a-z]?)\s*\/\s*0*(\d{2,3})\b/i;
const COLLECTOR_LINE_RE = /^\W*0*(\d{1,4}[a-z]?)\s+[CURMSLTP]\W*$/i;
const MIN_COLLECTOR_TOTAL = 25;
/** A set code that can be trusted without a number beside it: the one before the language on its line ("BLB • EN"). */
const CODE_LINE_RE = /^\W*([A-Z0-9]{3,5})\s*[^A-Za-z0-9\s]?\s*(?:EN|JP|JA|FR|DE|IT|ES|PT|RU|KO|KR|ZHS|ZHT|CS|CT|PH)\b/;
/** The year of the copyright line, which names Wizards right after it: "© 1995 Wizards of the Coast", "™ & © 1993–2003 Wizards". */
const COPYRIGHT_YEAR_RE = /\b((?:19|20)\d\d) wizards\b/;
/**
 * The credit as printed until Fourth Edition (April 1995): "Illus. © Mark Tedin", the © before the name
 * and no date anywhere. Later cards print "Illus. Mark Tedin" over a dated copyright line. OCR reads the
 * © as itself, "(c)", "@", "C", "O" or "0".
 */
const OLD_CREDIT_RE = /illus\w*\.?\s*(?:©|\(c\)|@|[CO0]\b)\s*\S/i;
/** Sets from this date on print a dated copyright line; earlier ones the old credit. */
const DATED_FROM = '1995-04-01';
/** An artist's name shorter than this is not looked for in the lines (too easily part of another word). */
const MIN_ARTIST_CHARS = 5;
/** A mana cost read onto the end of the name line: digits and mana letters, a few characters each. */
const COST_TOKEN_RE = /^[0-9xwubrgc]{1,3}$/;

/**
 * Printings that exist but that almost nobody holds, asked about after the ordinary ones however well
 * they fit: Summer Magic (a recalled 1994 print run of Revised of which a few boxes survived).
 */
const SCARCE_SETS = new Set(['sum']);

/** Weights of the cues that rank the printings of a name (`cueScore`); a number or a set code outweighs the rest. */
const CUE = { number: 3, code: 3, artist: 2, year: 2, oldCredit: 1 } as const;
type CueKind = keyof typeof CUE;

/** What a card's lines say about its printing, beyond its name. */
export interface PrintingCues {
  /** Collector numbers read in a form that stands on its own ("161/280", "0161 C"), lowercase, no leading zeros. */
  numbers: string[];
  /** Set codes read in front of a language code ("BLB • EN"), lowercase. */
  codes: string[];
  /** The normalised text of every line, padded with spaces, to look artists' names up in. */
  texts: string[];
  /** The copyright year. */
  year?: number;
  /** The credit is in the pre-1995 form "Illus. © <artist>". */
  oldCredit: boolean;
}

/** The cues in `lines`; `setIds` tells a set code from any other short word. */
export function readPrintingCues(lines: readonly RecognizedLine[], setIds: ReadonlySet<string>): PrintingCues {
  const cues: PrintingCues = { numbers: [], codes: [], texts: [], oldCredit: false };
  for (const line of lines) {
    const text = line.text;
    const of = COLLECTOR_OF_RE.exec(text);
    if (of && Number(of[2]) >= MIN_COLLECTOR_TOTAL && parseInt(of[1], 10) <= Number(of[2])) cues.numbers.push(of[1].toLowerCase());
    const alone = COLLECTOR_LINE_RE.exec(text);
    if (alone) cues.numbers.push(alone[1].toLowerCase());
    const code = CODE_LINE_RE.exec(text.toUpperCase());
    if (code && setIds.has(code[1].toLowerCase())) cues.codes.push(code[1].toLowerCase());
    const norm = normalizeText(text);
    cues.texts.push(` ${norm} `);
    const year = COPYRIGHT_YEAR_RE.exec(norm);
    if (year) cues.year = Number(year[1]);
    if (OLD_CREDIT_RE.test(text)) cues.oldCredit = true;
  }
  return cues;
}

/** Which cues a printing agrees with. */
export function cuesFor(card: CatalogCard, set: CatalogSet, cues: PrintingCues): CueKind[] {
  const out: CueKind[] = [];
  if (cues.numbers.includes(card.num.toLowerCase())) out.push('number');
  if (cues.codes.includes(card.set)) out.push('code');
  const artist = card.artist ? normalizeText(card.artist) : '';
  if (artist.length >= MIN_ARTIST_CHARS && cues.texts.some((t) => t.includes(` ${artist} `))) out.push('artist');
  const date = set.releaseDate || '';
  if (cues.year !== undefined) {
    if (date.startsWith(String(cues.year))) out.push('year');
  } else if (cues.oldCredit && date && date < DATED_FROM) {
    // With a year read, the year decides: the old credit carries none.
    out.push('oldCredit');
  }
  return out;
}

const cueScore = (kinds: readonly CueKind[]): number => kinds.reduce((sum, k) => sum + CUE[k], 0);

/** The words shown for a cue a printing agrees with. */
function cueEvidence(kind: CueKind, card: CatalogCard, cues: PrintingCues): string {
  switch (kind) {
    case 'number':
      return `number ${card.num}`;
    case 'code':
      return `set ${card.set.toUpperCase()}`;
    case 'artist':
      return `artist ${card.artist}`;
    case 'year':
      return `© ${cues.year}`;
    case 'oldCredit':
      return 'undated "Illus. ©" credit';
  }
}

/** Score of a name read with printings left to choose from: 0.6 for the name alone, more with every cue, below an exact printing's 0.95. */
const nameScore = (cue: number): number => Math.min(0.9, 0.6 + 0.06 * cue);

function union(boxes: Box[]): Box {
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** `norm` without a mana cost read onto its end ("wall of swords 3 w" → "wall of swords"), or null when nothing was dropped. */
function withoutCost(norm: string): string | null {
  const words = norm.split(' ');
  let n = words.length;
  while (n > 1 && COST_TOKEN_RE.test(words[n - 1])) n--;
  return n < words.length ? words.slice(0, n).join(' ') : null;
}

interface Ranked {
  card: CatalogCard;
  set: CatalogSet;
  kinds: CueKind[];
  cue: number;
}

export function createMtgMatcher(catalog: Catalog): ScanMatcher {
  const setById = new Map<string, CatalogSet>(catalog.sets.map((s) => [s.id, s]));
  const setIds = new Set(setById.keys());
  const cardById = new Map<string, CatalogCard>();
  /** Normalised name (whole name and each face of "A // B") → printings: game cards before extras that share the name, then newest set first. */
  const byName = new Map<string, CatalogCard[]>();
  const recency = (c: CatalogCard) => setById.get(c.set)?.releaseDate ?? '';
  for (const card of catalog.cards) {
    cardById.set(card.id, card);
    const names = new Set([card.name, ...card.name.split(' // ')].map(normalizeText));
    for (const n of names) {
      const list = byName.get(n);
      if (list) list.push(card);
      else byName.set(n, [card]);
    }
  }
  for (const list of byName.values()) {
    list.sort((a, b) => printingRank(a) - printingRank(b) || (recency(a) < recency(b) ? 1 : recency(a) > recency(b) ? -1 : 0));
  }

  const withSet = (card: CatalogCard) => {
    const set = setById.get(card.set);
    return set ? { card, set } : undefined;
  };
  /** How ordinary a printing is to hold: a plain game card, then a scarce or odd printing, then an extra. */
  const commonness = (card: CatalogCard) => Math.max(printingRank(card), SCARCE_SETS.has(card.set) ? 1 : 0);

  /** The printings of a name, best fit to the cues first; among equals the ordinary before the odd, then the newest (the list's own order). */
  function rank(cards: readonly CatalogCard[], cues: PrintingCues): Ranked[] {
    const ranked: Ranked[] = [];
    for (const card of cards) {
      const set = setById.get(card.set);
      if (!set) continue;
      const kinds = cuesFor(card, set, cues);
      ranked.push({ card, set, kinds, cue: cueScore(kinds) });
    }
    const order = new Map(ranked.map((r, i) => [r, i]));
    return ranked.sort((a, b) => b.cue - a.cue || commonness(a.card) - commonness(b.card) || order.get(a)! - order.get(b)!);
  }

  function scanLines(lines: readonly RecognizedLine[]): ScanCandidate[] {
    if (!lines.length) return [];
    let nameHit: { cards: CatalogCard[]; line: RecognizedLine; text: string } | undefined;
    const numbers: { num: string; line: RecognizedLine }[] = [];
    const codes: { code: string; line: RecognizedLine }[] = [];
    for (const line of lines) {
      const norm = normalizeText(line.text);
      if (!nameHit && norm.length >= 3) {
        const bare = withoutCost(norm);
        const whole = byName.get(norm);
        const cards = whole ?? (bare && bare.length >= 3 ? byName.get(bare) : undefined);
        // The evidence quotes the line as read, or the name alone when a cost was dropped from it.
        if (cards) nameHit = { cards, line, text: whole ? line.text.trim() : cards[0].name.split(' // ').find((n) => normalizeText(n) === bare) ?? cards[0].name };
      }
      const n = NUMBER_RE.exec(line.text);
      if (n) numbers.push({ num: n[1].toLowerCase(), line });
      for (const m of line.text.toUpperCase().matchAll(SET_CODE_RE)) {
        if (setById.has(m[1].toLowerCase())) codes.push({ code: m[1].toLowerCase(), line });
      }
    }

    // A printing named by set code + collector number.
    let printing: { card: CatalogCard; lines: RecognizedLine[] } | undefined;
    for (const c of codes) {
      for (const n of numbers) {
        const card = cardById.get(`mtg:${c.code}-${n.num}`);
        if (card && (!nameHit || nameHit.cards.includes(card))) {
          printing = { card, lines: [c.line, n.line] };
          break;
        }
      }
      if (printing) break;
    }

    // The name's printings, ranked by the rest of what was read.
    const cues = readPrintingCues(lines, setIds);
    const ranked = nameHit ? rank(nameHit.cards, cues) : [];

    let best: CatalogCard | undefined;
    let score = 0;
    let confident = false;
    const evidence: string[] = [];
    if (printing) {
      best = printing.card;
      score = nameHit ? 0.95 : 0.7;
      confident = true;
      evidence.push(`number ${printing.card.set.toUpperCase()} ${printing.card.num}`);
      if (nameHit) evidence.push(`name "${nameHit.text}"`);
    } else if (nameHit && ranked.length) {
      const top = ranked[0];
      best = top.card;
      score = ranked.length === 1 ? 0.8 : nameScore(top.cue);
      evidence.push(`name "${nameHit.text}"`, ...top.kinds.map((k) => cueEvidence(k, top.card, cues)));
      // One printing, or one that the cues single out: a number or a set code, or two cues that agree (the artist and the year).
      const alone = ranked.length === 1 || top.cue > ranked[1].cue;
      confident = ranked.length === 1 || (alone && (top.kinds.includes('number') || top.kinds.includes('code') || top.kinds.length >= 2));
    }
    const found = best && withSet(best);
    if (!found) return [];

    // The printing this read cannot be told from (a List reprint and its original) comes first, name read or not.
    const twin = listTwin(found.card, { cardsById: cardById })?.card;
    const others = ranked.filter((r) => r.card.id !== found.card.id && r.card.id !== twin?.id);
    const alternatives: ScanAlternative[] = [];
    const twinSet = twin && setById.get(twin.set);
    if (twin && twinSet) alternatives.push({ card: twin, set: twinSet, score: score * 0.9, evidence: [`same set code and number, ${twinSet.name}`] });
    for (const r of others) {
      if (alternatives.length >= MAX_ALTERNATIVES) break;
      alternatives.push({
        card: r.card,
        set: r.set,
        score: Math.min(score, nameScore(r.cue)) * 0.9,
        evidence: [`same name, ${r.set.name}`, ...r.kinds.map((k) => cueEvidence(k, r.card, cues))],
      });
    }
    const used = [nameHit?.line, ...(printing?.lines ?? [])].filter((l): l is RecognizedLine => !!l);
    return [
      {
        key: found.card.id,
        card: found.card,
        set: found.set,
        score,
        margin: alternatives.length ? score - alternatives[0].score : score,
        // A name alone cannot tell the printings apart; ask unless the rest of the card did, or it is the only one.
        confident: confident || alternatives.length === 0,
        evidence,
        bbox: used.length ? union(used.map((l) => l.bbox)) : union(lines.map((l) => l.bbox)),
        cardBox: union(lines.map((l) => l.bbox)),
        alternatives,
      },
    ];
  }

  return {
    game: 'mtg',
    scanLines,
    lookup: (id) => {
      const card = cardById.get(id);
      return card && withSet(card);
    },
  };
}
