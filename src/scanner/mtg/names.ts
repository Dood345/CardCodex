/**
 * Which Magic card the strips show: the title, allowing for misread letters, backed by the words of the
 * rules box. The title alone fails on old frames (the lettering of 1993 to 2003 reads "bumility" for
 * Humility) and a fuzzy title alone finds some card for any string, so the two are weighed together.
 */
import { normalizeText } from '@/data/normalize';
import type { Catalog, CatalogCard } from '@/data/types';
import { atOnce } from '../breathe';
import { findNames, scanIndexSteps, type ScanIndex } from '../match';
import { boundedDamerau, normalizeName, unionBox } from '../ocr-normalize';
import type { RecognizedLine } from '../types';

/** What is needed of public/data/mtg/text.json (src/recommend/mtg-text.ts has the whole shape). */
export interface RulesTextFile {
  idLength: number;
  ids: string[];
  cards: { o?: string; f?: { n: string; o?: string }[] }[];
}

export interface MtgNameIndex {
  scan: ScanIndex;
  /** Scanner-normalised name (whole, or one face of "A // B") → the cards that carry it, by oracle id. */
  oidsByName: Map<string, string[]>;
  nameByOid: Map<string, string>;
  /** Words of the type line by oracle id. */
  typeByOid: Map<string, string[]>;
  /** Tokens, emblems, art cards: named like cards and like single words of cards. */
  extras: Set<string>;
  /** Cards with a tap ability, by their rules text. */
  taps: Set<string>;
  /** How many printings a card has: of two cards that fit alike, the one more people hold. */
  printings: Map<string, number>;
  /** First (or only) face of each card that is not a token, letters and digits alone, for titles read in pieces. */
  squashed: [name: string, oid: string][];
  rules?: RulesIndex;
}

interface RulesIndex {
  /** Word → positions in `oids`. */
  cards: Map<string, number[]>;
  oids: string[];
  weight: Map<string, number>;
  /** Summed weight of a card's words. */
  total: Float32Array;
  words: string[][];
}

/** Words that count in the rules box: three letters and up, each once. */
const wordsOf = (text: string): string[] => [...new Set(normalizeText(text).split(' ').filter((w) => w.length >= 3 && /^[a-z]+$/.test(w)))];

const squash = (s: string): string => normalizeName(s).replace(/ /g, '');

export const buildMtgNameIndex = (catalog: Catalog): MtgNameIndex => atOnce(nameIndexSteps(catalog));

/** Cards handled between two places where the work may pause (see ../breathe.ts). */
const STEP = 400;

export function* nameIndexSteps(catalog: Catalog): Generator<void, MtgNameIndex> {
  let done = 0;
  const oidsByName = new Map<string, string[]>();
  const nameByOid = new Map<string, string>();
  const typeByOid = new Map<string, string[]>();
  const extras = new Set<string>();
  const printings = new Map<string, number>();
  const squashed: [string, string][] = [];
  const one: CatalogCard[] = [];
  for (const c of catalog.cards) {
    if (++done % STEP === 0) yield;
    if (c.oid) printings.set(c.oid, (printings.get(c.oid) ?? 0) + 1);
    if (!c.oid || nameByOid.has(c.oid)) continue;
    nameByOid.set(c.oid, c.name);
    typeByOid.set(c.oid, wordsOf(c.sub ?? ''));
    if (c.kind) extras.add(c.oid);
    else squashed.push([squash(c.name.split(' // ')[0]), c.oid]);
    const faces = new Set([c.name, ...c.name.split(' // ')]);
    for (const f of faces) {
      const n = normalizeName(f);
      if (!n) continue;
      const list = oidsByName.get(n);
      if (list) list.push(c.oid);
      else {
        oidsByName.set(n, [c.oid]);
        one.push({ ...c, id: `${c.oid}|${n}`, name: f });
      }
    }
  }
  const scan = yield* scanIndexSteps({ ...catalog, cards: one }, { maxNameWords: 9 });
  return { scan, oidsByName, nameByOid, typeByOid, extras, taps: new Set(), printings, squashed };
}

/** Adds the rules text, so that a card whose title does not read is still found by its words. */
export const addRulesText = (index: MtgNameIndex, file: RulesTextFile): void => atOnce(rulesTextSteps(index, file));

export function* rulesTextSteps(index: MtgNameIndex, file: RulesTextFile): Generator<void, void> {
  const byKey = new Map<string, string>();
  for (const oid of index.nameByOid.keys()) byKey.set(oid.replace(/-/g, '').slice(0, file.idLength), oid);
  const cards = new Map<string, number[]>();
  const oids: string[] = [];
  const words: string[][] = [];
  for (let i = 0; i < file.ids.length; i++) {
    if (i % STEP === 0) yield;
    const oid = byKey.get(file.ids[i]);
    const row = file.cards[i];
    const rules = row.o ?? row.f?.[0]?.o ?? '';
    const ws = wordsOf(rules);
    if (oid && /\{T\}[,:]/.test(rules)) index.taps.add(oid);
    if (!oid || ws.length < 2) continue;
    for (const w of ws) {
      const list = cards.get(w);
      if (list) list.push(oids.length);
      else cards.set(w, [oids.length]);
    }
    oids.push(oid);
    words.push(ws);
  }
  yield;
  const weight = new Map<string, number>();
  for (const [w, list] of cards) weight.set(w, Math.log(oids.length / list.length));
  const total = new Float32Array(oids.length);
  words.forEach((ws, i) => ws.forEach((w) => (total[i] += weight.get(w)!)));
  index.rules = { cards, oids, weight, total, words };
}

/** A card's words must be worth this much before the share found says anything ("Flying" is on thousands). */
const RULES_PRIOR = 9;

/** How well each card's rules text is covered by the words read, 0..1, best first. */
export function rankByRules(index: MtgNameIndex, text: string, limit = 12): Map<string, number> {
  const r = index.rules;
  const out = new Map<string, number>();
  if (!r) return out;
  const found = new Float32Array(r.oids.length);
  for (const w of wordsOf(text)) {
    const list = r.cards.get(w);
    if (!list) continue;
    const v = r.weight.get(w)!;
    for (const i of list) found[i] += v;
  }
  const top: [number, number][] = [];
  for (let i = 0; i < found.length; i++) if (found[i] > RULES_PRIOR) top.push([i, found[i] / (r.total[i] + RULES_PRIOR)]);
  top.sort((a, b) => b[1] - a[1]);
  for (const [i, s] of top.slice(0, limit)) out.set(r.oids[i], s);
  return out;
}

/** The same share for one card, for a name found by its title. */
function rulesShare(index: MtgNameIndex, position: Map<string, number>, oid: string, read: ReadonlySet<string>): number {
  const r = index.rules;
  const i = position.get(oid);
  if (!r || i === undefined) return 0;
  let s = 0;
  for (const w of r.words[i]) if (read.has(w)) s += r.weight.get(w)!;
  return s / (r.total[i] + RULES_PRIOR);
}
const positions = new WeakMap<RulesIndex, Map<string, number>>();

export interface NamedCard {
  oid: string;
  name: string;
  /** 0..1, title, rules text and type line together. */
  score: number;
  /** How well the title alone fits, 0..1 (0: found by its rules text). */
  title: number;
  rules: number;
  line?: RecognizedLine;
}

/**
 * The title's lines and, where the engine broke one line into pieces ("Giant", "Spider"), the pieces put
 * together again: lines at the same height, left to right.
 */
export function joinTitle(lines: readonly RecognizedLine[]): RecognizedLine[] {
  const out = [...lines];
  const rows: RecognizedLine[][] = [];
  for (const l of [...lines].sort((a, b) => a.bbox.x - b.bbox.x)) {
    if (!/[a-z]{2}/i.test(l.text)) continue;
    const cy = l.bbox.y + l.bbox.h / 2;
    const row = rows.find((r) => {
      const last = r[r.length - 1].bbox;
      return Math.abs(last.y + last.h / 2 - cy) < 0.45 * Math.max(last.h, l.bbox.h) && l.bbox.x >= last.x + last.w * 0.7;
    });
    if (row) row.push(l);
    else rows.push([l]);
  }
  for (const r of rows) {
    if (r.length < 2) continue;
    out.push({ text: r.map((l) => l.text).join(' '), confidence: Math.min(...r.map((l) => l.confidence)), bbox: unionBox(r.map((l) => l.bbox)) });
  }
  return out;
}

/** The best likeness, 0..1, of a name to any run of a line's words; for the few cards the rules text already points at, so a badly read title still counts. */
function looseTitle(name: string, lines: readonly string[][]): number {
  const n = name.split(' ').length;
  let best = 0;
  for (const words of lines) {
    for (let i = 0; i < words.length; i++) {
      for (let k = Math.max(1, n - 1); k <= n + 1 && i + k <= words.length; k++) {
        const run = words.slice(i, i + k).join(' ');
        const len = Math.max(run.length, name.length);
        const budget = Math.floor(len * 0.45);
        const d = boundedDamerau(run, name, budget);
        if (d <= budget) best = Math.max(best, 1 - d / len);
      }
    }
  }
  return best;
}

/** Letters of a title in one piece that make it worth looking for the whole name. */
const PIECE_MIN = 7;

/** Cards whose name holds a long piece of a title line ("Rootwater Matr"), when the piece says which: a handful at most. */
function byPiece(index: MtgNameIndex, pieces: readonly string[]): string[] {
  const out: string[] = [];
  for (const piece of pieces) {
    if (piece.length < PIECE_MIN) continue;
    const hits = index.squashed.filter(([name]) => name.includes(piece));
    if (hits.length <= 6) out.push(...hits.map(([, oid]) => oid));
  }
  return out;
}

/** The share of a name's letters found in the title as pieces of four letters or more, each letter counted once. */
function pieceShare(name: string, pieces: readonly string[]): number {
  const seen = new Uint8Array(name.length);
  for (const p of pieces) {
    const at = p.length >= 4 ? name.indexOf(p) : -1;
    if (at >= 0) seen.fill(1, at, at + p.length);
  }
  return name.length ? seen.reduce((a, b) => a + b, 0) / name.length : 0;
}

/** A card is named at this score; below it nothing is offered. */
export const NAMED_MIN = 0.42;
const W_TITLE = 0.62;
const W_RULES = 0.3;
const W_TYPE = 0.08;
/** A token is rarer in the hand than the card its name is a word of. */
const EXTRA_COST = 0.08;
/** Words of the rules box that are words of some card's rules, from which a card that shares none of them is the wrong one. */
const RULES_READ = 7;
/** Share of a card's rules text, as read, that names it without a title; it is never taken as sure. */
const RULES_ALONE = 0.6;

/** What a card of the sets the user chose is given over any other. */
const CHOSEN_BONUS = 0.12;
/** What a name written out in the rules box counts as a title: until 2024 a card's text called it by its name, and now and then by another's. */
const SELF_NAMED = 0.68;

/** Cards whose whole name, two words or more, stands in the rules text ("Sacrifice Daring Apprentice: …"). */
function namedInRules(index: MtgNameIndex, lines: readonly RecognizedLine[]): string[] {
  // What follows a dash is who the flavour text quotes: Humility ends in "— Karn, silver golem".
  const words = normalizeName(lines.map((l) => l.text.replace(/(?:^|\s)[—–-]+\s*[A-Za-z].*$/, ' | ')).join(' ')).split(' ').filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    for (let k = 2; k <= 6 && i + k <= words.length; k++) {
      const name = words.slice(i, i + k).join(' ');
      if (name.length >= 9) out.push(...(index.oidsByName.get(name) ?? []).filter((oid) => !index.extras.has(oid)));
    }
  }
  return out;
}

/** The cards the strips could show, best first. `among`: the cards of the sets the user said these are from. */
export function nameCard(index: MtgNameIndex, title: readonly RecognizedLine[], type: readonly RecognizedLine[], text: readonly RecognizedLine[], among?: ReadonlySet<string>): NamedCard[] {
  const found = new Map<string, NamedCard>();
  const joined = joinTitle(title);
  for (const line of joined) {
    // A mana cost read onto the end of the line is one junk token or two; findNames looks for the name in any run of words.
    for (const hit of findNames(normalizeName(line.text), index.scan, 6)) {
      const len = hit.name.replace(/ /g, '').length;
      // A short name inside a longer line of junk is no title.
      const fit = hit.sim * (0.45 + 0.55 * hit.coverage) * (len >= 6 ? 1 : 0.7 + 0.05 * len);
      for (const oid of index.oidsByName.get(hit.name) ?? []) {
        const old = found.get(oid);
        if (!old || fit > old.title) found.set(oid, { oid, name: index.nameByOid.get(oid)!, score: 0, title: fit, rules: 0, line });
      }
    }
  }
  const words = text.map((l) => l.text).join(' ');
  for (const oid of rankByRules(index, words).keys()) if (!found.has(oid)) found.set(oid, { oid, name: index.nameByOid.get(oid)!, score: 0, title: 0, rules: 0 });
  const pieces = [...new Set(joined.map((l) => squash(l.text)).filter((p) => p.length >= 4))];
  const selfNamed = new Set(namedInRules(index, text));
  for (const oid of [...byPiece(index, pieces), ...selfNamed, ...(among ?? [])]) {
    if (!found.has(oid) && index.nameByOid.has(oid)) found.set(oid, { oid, name: index.nameByOid.get(oid)!, score: 0, title: 0, rules: 0 });
  }
  if (!found.size) return [];
  let pos = index.rules && positions.get(index.rules);
  if (index.rules && !pos) positions.set(index.rules, (pos = new Map(index.rules.oids.map((o, i) => [o, i]))));
  const read = new Set(wordsOf(words));
  const rulesRead = index.rules ? [...read].filter((w) => index.rules!.weight.has(w)).length : 0;
  const typeRead = new Set(wordsOf(type.map((l) => l.text).join(' ')));
  const titleWords = joined.map((l) => normalizeName(l.text).split(' ').filter(Boolean));
  for (const c of found.values()) {
    const front = normalizeName(c.name.split(' // ')[0]);
    if (!c.title) {
      const loose = looseTitle(front, titleWords);
      if (loose >= 0.55) c.title = loose * 0.9;
    }
    c.title = Math.max(c.title, 0.85 * pieceShare(front.replace(/ /g, ''), pieces));
    c.rules = pos ? rulesShare(index, pos, c.oid, read) : 0;
    if (selfNamed.has(c.oid) && c.rules >= 0.08) c.title = Math.max(c.title, SELF_NAMED);
    // A title found among the scraps of a picture: the rules box was read, and it is another card's.
    if (c.rules < 0.04 && rulesRead >= RULES_READ && pos?.has(c.oid)) c.title *= 0.75;
    // A name of a few letters is found in any heap of scraps ("Boo" of Boomerang), and "Where" is no title of its own.
    else if (c.rules < 0.15 && front.replace(/ /g, '').length <= 5) c.title *= 0.72;
    const tw = index.typeByOid.get(c.oid) ?? [];
    const typeFit = tw.length ? tw.filter((w) => typeRead.has(w)).length / tw.length : 0;
    c.score = W_TITLE * c.title + W_RULES * Math.min(1, c.rules * 1.25) + W_TYPE * typeFit;
    if (c.rules >= RULES_ALONE) c.score = Math.max(c.score, 0.36 + 0.14 * c.rules + W_TYPE * typeFit);
    if (index.extras.has(c.oid)) c.score -= EXTRA_COST;
    if (among?.has(c.oid) && c.score > 0) c.score += CHOSEN_BONUS;
  }
  return [...found.values()].sort((a, b) => b.score - a.score || (index.printings.get(b.oid) ?? 0) - (index.printings.get(a.oid) ?? 0) || a.name.localeCompare(b.name));
}
