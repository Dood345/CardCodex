/**
 * Reads one Magic card from a still, in the order a person would: the name (with the rules text to back it),
 * then, among the printings of that card only, whatever tells them apart (./printing.ts).
 *
 * The caller gives the picture as two functions, pixels of a region and the text of a picture, so the
 * same code runs on a canvas in the app and on files in scripts/mtg-scan-bench.mjs.
 */
import type { CatalogCard } from '@/data/types';
import { fitSingleCard } from '../grid';
import { median, unionBox } from '../ocr-normalize';
import type { Box, CardPicture, RecognizedLine, ScanAlternative, ScanCandidate } from '../types';
import { nameCard, NAMED_MIN, type MtgNameIndex, type NamedCard } from './names';
import { printedSymbol, rankPrintings, readClues, type PrintingClues, type PrintingContext, type RankedPrinting } from './printing';
import { buildSheet, linesByStrip, MTG_STRIPS } from './strips';
import { matchSymbols, SYMBOL_CARD_PX, type SymbolRaster } from './symbol';

export interface ReaderData {
  names: MtgNameIndex;
  printingsOf: (oid: string) => CatalogCard[];
  setById: PrintingContext['setById'];
  /** The drawing of a set symbol, or undefined when it cannot be had. */
  symbol: (icon: string) => Promise<SymbolRaster | undefined>;
  cardById: ReadonlyMap<string, CatalogCard>;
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
const TYPE_RE = /\b(summon|creature|enchant\w*|instant|interrupt|sorcery|artifact|land|planeswalker|legendary|legend|basic|battle|kindred|tribal)\b/i;
/** Margin around the guide searched for the card's edges. */
const EDGE_PAD = 0.1;

/**
 * Where the card is: the guide, moved and scaled by the two lines whose place on every card is known. With
 * only one of them read it is moved, with neither the guide stands.
 */
export function placeCard(guide: Box, title: RecognizedLine | undefined, type: readonly RecognizedLine[]): { card: Box; typeY?: number } {
  const mid = (l: RecognizedLine) => l.bbox.y + l.bbox.h / 2;
  const typed = type.filter((l) => TYPE_RE.test(l.text));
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
export async function readSymbols(pic: CardPicture, card: Box, typeY: number | undefined, icons: readonly string[], symbol: ReaderData['symbol']) {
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
  return matchSymbols(img, rasters, SYMBOL_CARD_PX);
}

/** Everything the card says about itself. `chosen`: ids of the sets the user said the cards are from. */
export async function readMtgCard(pic: CardPicture, guide: Box, data: ReaderData, chosen: readonly string[] = []): Promise<CardReading> {
  const sheet = await buildSheet(MTG_STRIPS, guide, pic, (r, w) => pic.sample(r, w));
  const lines = linesByStrip(await pic.recognize(sheet.img), sheet.parts);
  const among = chosen.length ? new Set(chosen.flatMap((s) => [...data.cardsIn(s)])) : undefined;
  const names = nameCard(data.names, lines.title, lines.type, lines.text, among);
  const clues = readClues(lines.bottom, lines.type, lines.text);
  const { card, typeY } = placeCard(guide, names[0]?.line, lines.type);
  if (names[0]) {
    const sets = data.printingsOf(names[0].oid).flatMap((c) => data.setById.get(c.set) ?? []);
    const icons = [...new Set(sets.map(printedSymbol).filter((i): i is string => !!i))];
    if (icons.length) clues.symbols = await readSymbols(pic, card, typeY, icons, data.symbol);
    clues.border = await readBorder(pic, guide);
  }
  return { names, clues, card, lines };
}

/** The card is taken as read at this score with this good a title; a printing may be added unasked only then. */
const NAME_SURE = 0.6;
const TITLE_SURE = 0.75;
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
  const nameSure = !!printed || (named.score >= NAME_SURE && named.title >= TITLE_SURE);
  const chosen = sets.includes(top.card.set) && ranked.filter((r) => sets.includes(r.card.set)).length === 1;
  const confident = nameSure && (ranked.length === 1 || (lead >= LEAD_SURE && (top.named || chosen || top.fits.length >= 3)));
  const share = Math.min(1, Math.max(0, named.score));
  const scoreOf = (r: RankedPrinting) => Math.max(0.05, share * (0.72 + 0.28 * Math.max(0, Math.min(1, 1 - (top.score - r.score) / 6))) * (r === top && confident ? 1 : 0.9));
  const evidence = [named.title >= 0.5 ? `name "${named.name.split(' // ')[0]}"` : `rules text of ${named.name}`, ...top.fits];
  const alternatives: ScanAlternative[] = ranked.slice(1, MAX_ALTERNATIVES + 1).map((r) => ({
    card: r.card,
    set: r.set,
    score: scoreOf(r),
    evidence: [`same name, ${r.set.name}`, ...r.fits],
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
