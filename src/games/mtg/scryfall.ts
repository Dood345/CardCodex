/**
 * Scryfall card objects → the Magic catalog file (./catalog.ts). Pure, and
 * free of runtime imports so scripts/build-mtg-catalog.mjs can import this
 * file straight from Node (type stripping) while vitest tests the same code.
 *
 * Source: the `default_cards` bulk file (every card object, English where an
 * English printing exists, else the language it was printed in) and the /sets list, both from
 * https://api.scryfall.com. Only fields the catalog keeps are typed here.
 */
import type { MtgCardRow, MtgCatalogFile, MtgPrintingRow, MtgSetRow } from './catalog';

export interface ScryfallFace {
  name?: string;
  type_line?: string;
  mana_cost?: string;
  cmc?: number;
  colors?: string[];
  power?: string;
  toughness?: string;
  loyalty?: string;
  defense?: string;
  oracle_id?: string;
}

export interface ScryfallCard extends ScryfallFace {
  id: string;
  name: string;
  lang: string;
  layout: string;
  set: string;
  set_name: string;
  set_type: string;
  collector_number: string;
  released_at?: string;
  rarity: string;
  digital?: boolean;
  oversized?: boolean;
  games?: string[];
  artist?: string;
  card_faces?: ScryfallFace[];
  /** "highres_scan" | "lowres" | "placeholder" | "missing". */
  image_status?: string;
}

export interface ScryfallSet {
  code: string;
  name: string;
  released_at?: string;
  set_type: string;
  digital?: boolean;
  /** "https://svgs.scryfall.io/sets/blb.svg?1796014800": the set's symbol, shared by its tokens and promos. */
  icon_svg_uri?: string;
}

/** The icon Scryfall gives a set it has no symbol for. */
const NO_ICON = 'default';

/**
 * The name of a set's symbol file ("blb", "star"), from the address of Scryfall's drawing of it; undefined
 * for a set without one. Scryfall asks that the drawings be downloaded and shipped, not linked to
 * (scripts/build-set-icons.mjs does that), so only the name is kept.
 */
export function setIconName(set: Pick<ScryfallSet, 'icon_svg_uri'> | undefined): string | undefined {
  const name = /\/sets\/([a-z0-9_-]+)\.svg(?:\?|$)/.exec(set?.icon_svg_uri ?? '')?.[1];
  return name && name !== NO_ICON ? name : undefined;
}

/**
 * Why a Scryfall card is left out of the catalog, or null when it is kept.
 * Every card printed on paper is kept, whatever it is (a token, an art card,
 * an oversized Vanguard card, a gold-bordered World Championship card, a card
 * printed only in Japanese): a collection holds them all. `extraKind` and the
 * printing marks below say which ones are not ordinary deck cards. What is
 * left out exists only in Magic Online or Arena.
 */
export function skipReason(c: ScryfallCard): string | null {
  if (c.digital || (c.games && !c.games.includes('paper'))) return 'digital only';
  if (!oracleIdOf(c)) return 'no Oracle id';
  return null;
}

/** Layouts that are never deck cards, and what the app calls them. */
const KIND_BY_LAYOUT: Record<string, string> = {
  art_series: 'Art card',
  emblem: 'Emblem',
  vanguard: 'Vanguard',
  scheme: 'Scheme',
};

/** The type line of a card object: its own, or its faces' joined as the catalog writes it. */
export function typeLineOf(c: ScryfallCard): string {
  return c.type_line ?? (c.card_faces ?? []).map((f) => f.type_line ?? '').join(' // ');
}

/**
 * What a card is when it is not a card a deck is built from: "Token",
 * "Emblem", "Art card", "Vanguard", "Plane", "Phenomenon", "Scheme",
 * "Dungeon", or "Insert" for the rest of what comes in a booster or a box
 * beside the cards (substitute and checklist cards, player biographies,
 * punch cards, minigames, the Hero's Path and challenge-deck cards).
 * Undefined for a game card, whatever its printing (oversized, gold-bordered).
 */
export function extraKind(c: ScryfallCard): string | undefined {
  const byLayout = KIND_BY_LAYOUT[c.layout];
  if (byLayout) return byLayout;
  const front = typeLineOf(c).split(' // ')[0].split(' — ')[0].trim();
  const has = (w: string) => new RegExp(`\\b${w}\\b`, 'i').test(front);
  if (has('Token')) return 'Token';
  if (has('Emblem')) return 'Emblem';
  if (has('Phenomenon')) return 'Phenomenon';
  if (c.layout === 'planar' && !has('Rank')) return 'Plane';
  if (has('Plane')) return 'Plane';
  if (has('Scheme')) return 'Scheme';
  if (has('Dungeon')) return 'Dungeon';
  if (has('Vanguard')) return 'Vanguard';
  if (front === 'Card' || front === '' || has('Hero') || has('Boss') || has('Elite') || has('Event') || has('Rank')) return 'Insert';
  // A token layout whose type line names no card type at all (a blank "Copy" token reads "Token", handled above).
  if (c.layout === 'token' || c.layout === 'double_faced_token') return 'Token';
  return undefined;
}

/** Marks of a printing (a bit set, the seventh field of a printing row; absent when none apply). */
export const MTG_PRINT_OVERSIZED = 1;
/** Scryfall has no picture of this printing (or only its "no image" stand-in): the app draws its own placeholder. */
export const MTG_PRINT_NO_PICTURE = 2;
/** From a commemorative set (World Championship decks, Collectors' Edition, 30th Anniversary Edition): not tournament legal. */
export const MTG_PRINT_COMMEMORATIVE = 4;

/** The marks of a card object's printing. */
export function printMarks(c: ScryfallCard, kind = extraKind(c)): number {
  let marks = 0;
  if (c.oversized) marks |= MTG_PRINT_OVERSIZED;
  if (c.image_status === 'missing' || c.image_status === 'placeholder') marks |= MTG_PRINT_NO_PICTURE;
  if (c.set_type === 'memorabilia' && !kind) marks |= MTG_PRINT_COMMEMORATIVE;
  return marks;
}

/** Reversible cards carry their Oracle id on the faces only. */
export function oracleIdOf(c: ScryfallCard): string | undefined {
  return c.oracle_id ?? c.card_faces?.[0]?.oracle_id;
}

/** The Oracle-level row of a card (same for every printing). */
export function cardRowOf(c: ScryfallCard): MtgCardRow {
  const front = c.card_faces?.[0] ?? {};
  const pick = <K extends keyof ScryfallFace>(k: K): ScryfallFace[K] => c[k] ?? front[k];
  const typeLine = typeLineOf(c);
  // Reversible cards print the same card on both sides ("Sol Ring // Sol Ring"): name it once, like its other printings.
  const same = (s: string) => {
    const parts = s.split(' // ');
    return parts.length > 1 && parts.every((p) => p === parts[0]) ? parts[0] : s;
  };
  const row: MtgCardRow = {
    oid: oracleIdOf(c) ?? '',
    name: same(c.name.trim()),
    tl: same(typeLine),
    mv: pick('cmc') ?? 0,
  };
  const cost = pick('mana_cost');
  if (cost) row.cost = cost;
  const colors = pick('colors') ?? [];
  const col = 'WUBRG'.split('').filter((l) => colors.includes(l)).join('');
  if (col) row.col = col;
  const pow = pick('power');
  const tou = pick('toughness');
  if (pow !== undefined) row.pow = pow;
  if (tou !== undefined) row.tou = tou;
  const loy = pick('loyalty');
  if (loy !== undefined) row.loy = loy;
  const def = pick('defense');
  if (def !== undefined) row.def = def;
  return row;
}

/** Collector-number order: plain numbers by value ("2" < "10" < "10a"), then the rest ("PF19-1", "★1"). */
export function compareCollector(a: string, b: string): number {
  const ma = /^(\d+)(.*)$/.exec(a);
  const mb = /^(\d+)(.*)$/.exec(b);
  if (ma && mb) return Number(ma[1]) - Number(mb[1]) || ma[2].localeCompare(mb[2], 'en');
  if (ma) return -1;
  if (mb) return 1;
  return a.localeCompare(b, 'en', { numeric: true });
}

export interface BuildResult {
  file: MtgCatalogFile;
  /** Cards left out, by reason. */
  skipped: Map<string, number>;
  /** Set codes the cards named that /sets did not list (built from the cards instead). */
  synthesizedSets: string[];
}

/**
 * Builds the catalog file. `cards` may be any iterable (the script streams the
 * bulk file); `sets` is Scryfall's /sets list. Throws on a duplicate printing id.
 */
export function buildMtgCatalog(cards: Iterable<ScryfallCard>, sets: ScryfallSet[], builtAt: string): BuildResult {
  const skipped = new Map<string, number>();
  const setInfo = new Map(sets.map((s) => [s.code.toLowerCase(), s]));
  const rows = new Map<string, MtgCardRow>();
  interface Pending {
    oid: string;
    set: string;
    num: string;
    rarity: string;
    sid: string;
    artist: string;
    marks: number;
    lang: string;
  }
  const pending: Pending[] = [];
  /** How plain the printing a card's row was read from is (0 = an ordinary English printing), and whether every printing is an extra. */
  const rowFrom = new Map<string, number>();
  const kinds = new Map<string, string | undefined>();
  const seen = new Set<string>();
  const synthesized = new Map<string, { name: string; date: string }>();

  for (const c of cards) {
    const reason = skipReason(c);
    if (reason) {
      skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
      continue;
    }
    const set = c.set.toLowerCase();
    const num = c.collector_number.trim();
    const key = `${set}-${num}`;
    if (seen.has(key)) throw new Error(`duplicate printing ${key} (${c.name})`);
    seen.add(key);
    const oid = oracleIdOf(c)!;
    const kind = extraKind(c);
    const marks = printMarks(c, kind);
    const lang = c.lang && c.lang !== 'en' ? c.lang : '';
    // The row is read from the plainest printing: an English, ordinary-sized one where the card has one.
    const odd = (lang ? 2 : 0) + (marks & MTG_PRINT_OVERSIZED ? 1 : 0);
    if (!rows.has(oid) || odd < rowFrom.get(oid)!) {
      rows.set(oid, cardRowOf(c));
      rowFrom.set(oid, odd);
    }
    // A card is an extra only when every printing of it is.
    kinds.set(oid, kinds.has(oid) && kinds.get(oid) !== kind ? undefined : kind);
    if (!setInfo.has(set) && !synthesized.has(set)) synthesized.set(set, { name: c.set_name, date: c.released_at ?? '' });
    pending.push({ oid, set, num, rarity: (c.rarity || '').charAt(0), sid: c.id, artist: (c.artist ?? '').trim(), marks, lang });
  }

  // Sets that have printings, oldest first (then by code), as the other games' files.
  const countBySet = new Map<string, number>();
  for (const p of pending) countBySet.set(p.set, (countBySet.get(p.set) ?? 0) + 1);
  const setRows: MtgSetRow[] = [...countBySet.keys()]
    .map((id) => {
      const s = setInfo.get(id);
      const syn = synthesized.get(id);
      const icon = setIconName(s);
      return { id, name: s?.name ?? syn?.name ?? id.toUpperCase(), date: s?.released_at ?? syn?.date ?? '', total: countBySet.get(id) ?? 0, ...(icon ? { icon } : {}) };
    })
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.id.localeCompare(b.id));
  const setIndex = new Map(setRows.map((s, i) => [s.id, i]));

  for (const [oid, kind] of kinds) if (kind) rows.get(oid)!.x = kind;

  // Cards by name (then Oracle id) and artists by name: stable across rebuilds, so diffs stay small.
  const cardRows = [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, 'en') || a.oid.localeCompare(b.oid));
  const cardIndex = new Map(cardRows.map((r, i) => [r.oid, i]));
  const artists = [...new Set(pending.map((p) => p.artist).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en'));
  const artistIndex = new Map(artists.map((a, i) => [a, i]));

  const printings: MtgPrintingRow[] = pending.map((p) => {
    const row: MtgPrintingRow = [cardIndex.get(p.oid)!, setIndex.get(p.set)!, p.num, p.rarity, p.sid, p.artist ? artistIndex.get(p.artist)! : -1];
    // The marks and the language only where there is something to say: 98 printings in 100 stay six fields long.
    if (p.marks || p.lang) row.push(p.marks);
    if (p.lang) row.push(p.lang);
    return row;
  });
  printings.sort((a, b) => a[1] - b[1] || compareCollector(a[2], b[2]));

  return {
    file: { version: 1, game: 'mtg', builtAt, sets: setRows, cards: cardRows, artists, printings },
    skipped,
    synthesizedSets: [...synthesized.keys()],
  };
}
