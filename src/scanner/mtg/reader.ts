/**
 * Reads one Magic card from a still, in the order a person would: the name (with the rules text to back it),
 * then, among the printings of that card only, whatever tells them apart (./printing.ts).
 *
 * The caller gives the picture as two functions, pixels of a region and the text of a picture, so the
 * same code runs on a canvas in the app and on files in scripts/mtg-scan-bench.mjs.
 */
import type { CatalogCard } from '@/data/types';
import { breather, inSlices, type Breath } from '../breathe';
import { fitSingleCard, type RgbaImage } from '../grid';
import { boundedDamerau, median, unionBox } from '../ocr-normalize';
import { findOutlines, layFlat, OUTLINE_PAD, OUTLINE_WIDTH, quadMap, type Quad } from '../outline';
import type { Box, CardPicture, RecognizedLine, ScanAlternative, ScanCandidate } from '../types';
import { ART_PAD, ART_SAMPLE, pictureDistances, pictureOf, readPicture, type ArtTable } from './art';
import { nameCard, NAMED_MIN, type MtgNameIndex, type NamedCard } from './names';
import { printedSymbol, rankPrintings, readClues, standsAlone, type PrintingClues, type PrintingContext, type RankedPrinting } from './printing';
import { buildSheet, linesByStrip, MTG_STRIPS } from './strips';
import { matchingSymbols, SYMBOL_CARD_PX, type SymbolRaster } from './symbol';

export interface ReaderData {
  names: MtgNameIndex;
  printingsOf: (oid: string) => CatalogCard[];
  setById: PrintingContext['setById'];
  /** The drawing of a set symbol, or undefined when it cannot be had. */
  symbol: (icon: string) => Promise<SymbolRaster | undefined>;
  cardById: ReadonlyMap<string, CatalogCard>;
  /** The pictures of cards that come in several, or undefined when the table cannot be had. */
  art?: ArtTable;
  /** Oracle ids of a set's cards. */
  cardsIn: (set: string) => Iterable<string>;
  rarity: PrintingContext['rarity'];
}

export interface CardReading {
  names: NamedCard[];
  clues: PrintingClues;
  card: Box;
  lines: Record<'title' | 'type' | 'text' | 'bottom', RecognizedLine[]>;
}

const ASPECT = 63 / 88;
/** Height between the middle of the title and the middle of the type line, as a share of the card's: 0.518 to 0.526 on every frame. */
const TITLE_TO_TYPE = 0.522;
const TITLE_Y = 0.06;
/** Card types as printed on the type line over the years. */
const TYPES = ['summon', 'creature', 'enchantment', 'enchant', 'instant', 'interrupt', 'sorcery', 'artifact', 'land', 'planeswalker', 'legendary', 'legend', 'basic', 'battle', 'kindred', 'tribal'];
/**
 * The lines of the type strip with the card types spelled right: the raised lettering of the old frames reads
 * "Iastant" and "Sumnon". `typed`: the lines that hold one.
 */
export function readTypes(lines: readonly RecognizedLine[]): { lines: RecognizedLine[]; typed: RecognizedLine[] } {
  const typed: RecognizedLine[] = [];
  const out = lines.map((l) => {
    let hit = false;
    const text = l.text.replace(/[A-Za-z01|]{4,}/g, (word) => {
      const w = word.toLowerCase();
      const t = TYPES.find((x) => x === w) ?? TYPES.find((x) => x.length >= 6 && boundedDamerau(w, x, x.length >= 9 ? 2 : 1) <= (x.length >= 9 ? 2 : 1));
      if (!t) return word;
      hit = true;
      return t[0].toUpperCase() + t.slice(1);
    });
    const line = { ...l, text };
    if (hit) typed.push(line);
    return line;
  });
  return { lines: out, typed };
}

/** Margin around the guide searched for the card's edges. */
const EDGE_PAD = 0.1;

/**
 * Where the card is: the guide, moved and scaled by the two lines whose place on every card is known (`typed`:
 * lines that hold a card type). With
 * only one of them read it is moved, with neither the guide stands.
 */
export function placeCard(guide: Box, title: RecognizedLine | undefined, typed: readonly RecognizedLine[]): { card: Box; typeY?: number } {
  const mid = (l: RecognizedLine) => l.bbox.y + l.bbox.h / 2;
  const typeY = typed.length ? median(typed.map(mid)) : undefined;
  const titleY = title && mid(title);
  let h = guide.h;
  if (typeY !== undefined && titleY !== undefined) {
    const read = (typeY - titleY) / TITLE_TO_TYPE;
    if (Math.abs(read / guide.h - 1) < 0.12) h = read;
  }
  const w = h * ASPECT;
  const y = typeY !== undefined ? typeY - (TITLE_Y + TITLE_TO_TYPE) * h : titleY !== undefined ? titleY - TITLE_Y * h : guide.y + (guide.h - h) / 2;
  return { card: { x: guide.x + (guide.w - w) / 2, y, w, h }, typeY };
}

/** Brightness a border must be under or over to be called black or white, and how little colour it may hold. */
const BLACK_MAX = 78;
const WHITE_MIN = 150;

/** The border's colour from thin bands just inside the card's edges, or undefined when the bands disagree or sit between the two. */
export async function readBorder(pic: CardPicture, guide: Box): Promise<PrintingClues['border']> {
  const region = {
    x: Math.max(0, guide.x - EDGE_PAD * guide.w),
    y: Math.max(0, guide.y - EDGE_PAD * guide.h),
    w: 0,
    h: 0,
  };
  region.w = Math.min(pic.w, guide.x + guide.w * (1 + EDGE_PAD)) - region.x;
  region.h = Math.min(pic.h, guide.y + guide.h * (1 + EDGE_PAD)) - region.y;
  const img = await pic.sample(region, 200);
  const fit = fitSingleCard(img, ASPECT);
  if (!fit) return undefined;
  const band = (x0: number, y0: number, x1: number, y1: number) => {
    const v: number[] = [];
    for (let y = Math.max(0, Math.round(y0)); y < Math.min(img.height, y1); y++) {
      for (let x = Math.max(0, Math.round(x0)); x < Math.min(img.width, x1); x++) {
        const i = (y * img.width + x) * 4;
        v.push(0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2]);
      }
    }
    return v.length ? median(v) : 128;
  };
  const t = fit.w * 0.022;
  const in0 = fit.w * 0.012;
  const sides = [
    band(fit.x + in0, fit.y + fit.h * 0.2, fit.x + in0 + t, fit.y + fit.h * 0.8),
    band(fit.x + fit.w - in0 - t, fit.y + fit.h * 0.2, fit.x + fit.w - in0, fit.y + fit.h * 0.8),
    band(fit.x + fit.w * 0.2, fit.y + in0, fit.x + fit.w * 0.8, fit.y + in0 + t),
  ];
  const dark = sides.filter((s) => s < BLACK_MAX).length;
  const light = sides.filter((s) => s > WHITE_MIN).length;
  if (dark >= 2 && !light) return 'black';
  if (light >= 2 && !dark) return 'white';
  return undefined;
}

/** The set symbols of `icons` compared with the right end of the type line. */
export async function readSymbols(pic: CardPicture, card: Box, typeY: number | undefined, icons: readonly string[], symbol: ReaderData['symbol'], breath: Breath) {
  const rasters = new Map<string, SymbolRaster>();
  await Promise.all(
    icons.map(async (i) => {
      const r = await symbol(i);
      if (r) rasters.set(i, r);
    }),
  );
  if (!rasters.size) return [];
  const mid = typeY ?? card.y + 0.584 * card.h;
  const half = (typeY === undefined ? 0.062 : 0.046) * card.h;
  const x0 = Math.max(0, card.x + 0.76 * card.w);
  const x1 = Math.min(pic.w, card.x + 0.975 * card.w);
  const y0 = Math.max(0, mid - half);
  const y1 = Math.min(pic.h, mid + half);
  if (x1 - x0 < 20 || y1 - y0 < 10) return [];
  const region = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  const img = await pic.sample(region, Math.round((region.w / card.w) * SYMBOL_CARD_PX));
  return inSlices(matchingSymbols(img, rasters, SYMBOL_CARD_PX), breath);
}

/** Which of the named card's pictures it shows: the printings with that one, and those with another. Nothing when all share one. */
async function readArt(pic: CardPicture, places: readonly Box[], cards: readonly CatalogCard[], table: ArtTable): Promise<PrintingClues['art']> {
  const pictures = new Map(cards.flatMap((c) => pictureOf(table, c.set, c.num) ?? []).map((p) => [p, 64]));
  if (pictures.size < 2) return undefined;
  for (const card of places) {
    const region = { x: card.x - ART_PAD * card.w, y: card.y - ART_PAD * card.h, w: card.w * (1 + 2 * ART_PAD), h: card.h * (1 + 2 * ART_PAD) };
    if (region.x < 0 || region.y < 0 || region.x + region.w > pic.w || region.y + region.h > pic.h) continue;
    for (const [p, d] of pictureDistances(await pic.sample(region, ART_SAMPLE), pictures.keys(), table)) if (d < pictures.get(p)!) pictures.set(p, d);
  }
  const read = readPicture(pictures);
  const having = (set: ReadonlySet<number>) => new Set(cards.filter((c) => set.has(pictureOf(table, c.set, c.num) ?? -1)).map((c) => c.id));
  return read && { same: having(read.same), other: having(read.other) };
}

/** Width, px, of the card in the coordinates of a picture laid flat, and the margin around it. */
const FLAT_W = 1000;
const FLAT_PAD = 0.1;
/** The card's pixels are taken at no more than this width: what the sheet can use, and no more memory than a phone has. */
const SOURCE_MAX = 1700;

/** The card with corners `quad` (px of `pic`) as a picture of its own, square to the camera; `back` takes its boxes to `pic`. */
async function flatPicture(pic: CardPicture, quad: Quad): Promise<{ pic: CardPicture; guide: Box; back: (b: Box) => Box }> {
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const mx = (Math.max(...xs) - Math.min(...xs)) * FLAT_PAD;
  const my = (Math.max(...ys) - Math.min(...ys)) * FLAT_PAD;
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - mx));
  const y0 = Math.max(0, Math.floor(Math.min(...ys) - my));
  const region = { x: x0, y: y0, w: Math.min(pic.w, Math.ceil(Math.max(...xs) + mx)) - x0, h: Math.min(pic.h, Math.ceil(Math.max(...ys) + my)) - y0 };
  const src: RgbaImage = await pic.sample(region, Math.min(SOURCE_MAX, region.w));
  const k = src.width / region.w;
  const inSrc = quad.map((p) => ({ x: (p.x - x0) * k, y: (p.y - y0) * k })) as unknown as Quad;
  const guide = { x: FLAT_W * FLAT_PAD, y: (FLAT_W / ASPECT) * FLAT_PAD, w: FLAT_W, h: FLAT_W / ASPECT };
  const share = (b: Box): Box => ({ x: (b.x - guide.x) / guide.w, y: (b.y - guide.y) / guide.h, w: b.w / guide.w, h: b.h / guide.h });
  const at = quadMap(quad);
  return {
    pic: {
      w: guide.w + 2 * guide.x,
      h: guide.h + 2 * guide.y,
      sample: (r, width) => layFlat(src, inSrc, share(r), width, ASPECT),
      recognize: (img) => pic.recognize(img),
    },
    guide,
    back(b) {
      const s = share(b);
      const ps = [at(s.x, s.y), at(s.x + s.w, s.y), at(s.x + s.w, s.y + s.h), at(s.x, s.y + s.h)];
      const x = Math.min(...ps.map((p) => p.x));
      const y = Math.min(...ps.map((p) => p.y));
      return { x, y, w: Math.max(...ps.map((p) => p.x)) - x, h: Math.max(...ps.map((p) => p.y)) - y };
    },
  };
}

/** The corners of the card in `pic`, likeliest first: nobody fills the guide to the edge, or holds the phone quite level. */
async function cornersNear(pic: CardPicture, guide: Box): Promise<Quad[]> {
  const x0 = Math.max(0, guide.x - OUTLINE_PAD * guide.w);
  const y0 = Math.max(0, guide.y - OUTLINE_PAD * guide.h);
  const region = { x: x0, y: y0, w: Math.min(pic.w, guide.x + guide.w * (1 + OUTLINE_PAD)) - x0, h: Math.min(pic.h, guide.y + guide.h * (1 + OUTLINE_PAD)) - y0 };
  const img = await pic.sample(region, OUTLINE_WIDTH);
  const k = region.w / img.width;
  const inImg = { x: (guide.x - x0) / k, y: (guide.y - y0) / k, w: guide.w / k, h: guide.h / k };
  return findOutlines(img, inImg, ASPECT, 2).map((o) => o.quad.map((p) => ({ x: x0 + p.x * k, y: y0 + p.y * k })) as unknown as Quad);
}

/** With the type line in its strip, the bottom line in its own, or a title or rules text read as well as this, means the outline was right, and no other is tried. */
const PLACED_TITLE = 0.7;
const PLACED_RULES = 0.45;
/** What a strip that holds what it should (a card type; a year, a credit or a number) adds to a reading. */
const IN_PLACE = 0.12;
/** A later outline must read this much better than an earlier, likelier one. */
const BETTER_BY = 0.03;

/**
 * Everything the card says about itself. `chosen`: ids of the sets the user said the cards are from.
 *
 * The strips are cut from the card's own outline, laid flat. Where the title or the type line is then not in
 * its strip, the outline was the wrong one, and the next is tried, the guide last; the best reading counts.
 */
export async function readMtgCard(pic: CardPicture, guide: Box, data: ReaderData, chosen: readonly string[] = []): Promise<CardReading> {
  const breath = breather();
  const among = chosen.length ? new Set(chosen.flatMap((s) => [...data.cardsIn(s)])) : undefined;
  const places: (Quad | undefined)[] = [...(await cornersNear(pic, guide)), undefined];
  let best: { view: CardPicture; guide: Box; back: (b: Box) => Box; lines: CardReading['lines']; typed: RecognizedLine[]; names: NamedCard[]; worth: number } | undefined;
  for (const quad of places) {
    const flat = quad ? await flatPicture(pic, quad) : { pic, guide, back: (b: Box) => b };
    await breath();
    const sheet = await buildSheet(MTG_STRIPS, flat.guide, flat.pic, async (r, w) => {
      await breath();
      return flat.pic.sample(r, w);
    });
    const lines = linesByStrip(await flat.pic.recognize(sheet.img), sheet.parts);
    const types = readTypes(lines.type);
    lines.type = types.lines;
    const typed = types.typed.length > 0;
    const names = nameCard(data.names, lines.title, lines.type, lines.text, among);
    await breath();
    const foot = readClues(lines.bottom, lines.type, lines.text);
    const signed = foot.year !== undefined || foot.illus || foot.numbers.length > 0;
    const worth = (names[0]?.score ?? 0) + (typed ? IN_PLACE : 0) + (signed ? IN_PLACE : 0);
    if (!best || worth > best.worth + BETTER_BY) best = { view: flat.pic, guide: flat.guide, back: flat.back, lines, typed: types.typed, names, worth };
    // Hardly a word anywhere is an empty pocket, not a card in the wrong place.
    if (Object.values(lines).flat().length < 2) break;
    if (typed && names[0] && names[0].score >= NAMED_MIN && (signed || names[0].title >= PLACED_TITLE || names[0].rules >= PLACED_RULES)) break;
  }
  const { view, back, lines, names } = best!;
  const clues = readClues(lines.bottom, lines.type, lines.text);
  const { card, typeY } = placeCard(best!.guide, names[0]?.line, best!.typed);
  // A name nobody would be offered is a guess, and with sets chosen mostly a basic land's: no symbols are compared for it.
  if (names[0] && names[0].score >= NAMED_MIN) {
    const printings = data.printingsOf(names[0].oid);
    const sets = printings.flatMap((c) => data.setById.get(c.set) ?? []);
    const icons = [...new Set(sets.map(printedSymbol).filter((i): i is string => !!i))];
    if (icons.length) clues.symbols = await readSymbols(view, card, typeY, icons, data.symbol, breath);
    clues.border = await readBorder(view, best!.guide);
    await breath();
    if (data.art) clues.art = await readArt(view, [best!.guide, card], printings, data.art);
  }
  const moved = (l: RecognizedLine): RecognizedLine => ({ ...l, bbox: back(l.bbox) });
  return {
    names: names.map((n) => (n.line ? { ...n, line: moved(n.line) } : n)),
    clues,
    card: back(card),
    lines: { title: lines.title.map(moved), type: lines.type.map(moved), text: lines.text.map(moved), bottom: lines.bottom.map(moved) },
  };
}

/** The card is taken as read at this score with this good a title; a printing may be added unasked only then. */
const NAME_SURE = 0.6;
const TITLE_SURE = 0.75;
/** Or with a title this good when no other card comes near: a card of one word of rules ("Banding") never scores as high as one with a text. */
const TITLE_ALONE = 0.84;
const ALONE_BY = 0.3;
/** Lead over the next printing, in the points of ./printing.ts, at which the first is added unasked. */
const LEAD_SURE = 1.5;
const MAX_ALTERNATIVES = 12;

/**
 * A set code and a number read side by side at the bottom name a card outright. Trusted only when the title
 * or the rules text agrees at least a little: junk spells short codes easily.
 */
function byCodeAndNumber(reading: CardReading, data: ReaderData): NamedCard | undefined {
  const near = new Map(reading.names.map((n) => [n.oid, n]));
  for (const code of reading.clues.codes) {
    for (const num of reading.clues.numbers) {
      const card = data.cardById.get(`mtg:${code}-${num}`);
      const n = card?.oid ? near.get(card.oid) : undefined;
      if (n && (n.title >= 0.5 || n.rules >= 0.25)) return n;
    }
  }
  return undefined;
}

/** A reading as the scanner's candidate: the best printing, the others as alternatives. */
export function toCandidate(reading: CardReading, data: ReaderData, sets: readonly string[] = []): ScanCandidate | undefined {
  const printed = byCodeAndNumber(reading, data);
  const named = printed ?? reading.names[0];
  if (!named || (!printed && named.score < NAMED_MIN)) return undefined;
  const cards = data.printingsOf(named.oid);
  const isArtifact = cards.some((c) => /\bArtifact\b/.test(c.sub ?? ''));
  const ctx: PrintingContext = {
    setById: data.setById,
    rarity: data.rarity,
    tapWording: isArtifact || data.names.taps.has(named.oid),
    prefer: sets.length ? new Set(sets) : undefined,
  };
  const ranked = rankPrintings(cards, reading.clues, ctx);
  const top = ranked[0];
  if (!top) return undefined;
  const lead = ranked.length > 1 ? top.score - ranked[1].score : Infinity;
  const next = reading.names.find((n) => n.oid !== named.oid)?.score ?? 0;
  const nameSure = !!printed || (named.title >= TITLE_SURE && named.score >= NAME_SURE) || (named.title >= TITLE_ALONE && named.score >= next + ALONE_BY);
  const chosen = sets.includes(top.card.set) && ranked.filter((r) => sets.includes(r.card.set)).length === 1;
  const confident = nameSure && (ranked.length === 1 || (lead >= LEAD_SURE && (top.named || chosen || top.fits.length >= 3 || standsAlone(top, ranked))));
  const share = Math.min(1, Math.max(nameSure ? NAME_SURE : 0, named.score));
  const scoreOf = (r: RankedPrinting) => Math.max(0.05, share * (0.72 + 0.28 * Math.max(0, Math.min(1, 1 - (top.score - r.score) / 6))) * (r === top && confident ? 1 : 0.9));
  const evidence = [named.title >= 0.5 ? `name "${named.name.split(' // ')[0]}"` : `rules text of ${named.name}`, ...top.fits];
  const alternatives: ScanAlternative[] = ranked.slice(1, MAX_ALTERNATIVES + 1).map((r) => ({
    card: r.card,
    set: r.set,
    score: scoreOf(r),
    evidence: ['same name', ...r.fits],
  }));
  // Another card whose name fits about as well is a choice too, ahead of the long tail of printings.
  const rival = reading.names.find((n) => n.oid !== named.oid && n.score >= NAMED_MIN && n.score > named.score - 0.12);
  const other = !nameSure && rival ? rankPrintings(data.printingsOf(rival.oid), reading.clues, { ...ctx, tapWording: false })[0] : undefined;
  if (rival && other) alternatives.splice(2, 0, { card: other.card, set: other.set, score: rival.score * 0.8, evidence: [`name "${rival.name}"`] });
  const all = [...reading.lines.title, ...reading.lines.type, ...reading.lines.text, ...reading.lines.bottom];
  const score = scoreOf(top);
  return {
    key: top.card.id,
    card: top.card,
    set: top.set,
    score,
    margin: alternatives.length ? Math.max(0, score - alternatives[0].score) : score,
    confident,
    evidence,
    bbox: named.line?.bbox ?? (all.length ? unionBox(all.map((l) => l.bbox)) : reading.card),
    cardBox: reading.card,
    alternatives: alternatives.slice(0, MAX_ALTERNATIVES),
  };
}
