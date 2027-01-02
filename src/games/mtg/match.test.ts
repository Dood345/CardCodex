import { describe, expect, it } from 'vitest';
import { buildIndex } from '@/data/catalog';
import { filterPrintings, printingsOfCard } from '@/pages/scan/printings';
import { expandMtgCatalog } from './catalog';
import { mtg } from './index';
import { MTG_LOOK_ALIKE_SETS, mtgPrintingTell } from './look-alikes';
import { createMtgMatcher, cuesFor, readPrintingCues } from './match';
import { buildMtgCatalog, type ScryfallCard, type ScryfallSet } from './scryfall';

/**
 * Wall of Swords as it was printed (a card of the early core sets, then of the later ones with other
 * art), and a namesake token: what a name read from the card has to be told apart from.
 */
const WALL = 'eb098958-50d3-4476-ba74-382033703ff9';
const base = { lang: 'en', layout: 'normal', digital: false, oversized: false, games: ['paper'], rarity: 'uncommon', type_line: 'Creature — Wall', oracle_id: WALL, name: 'Wall of Swords' };
const sets: ScryfallSet[] = [
  { code: 'lea', name: 'Limited Edition Alpha', released_at: '1993-08-05', set_type: 'core' },
  { code: 'leb', name: 'Limited Edition Beta', released_at: '1993-10-04', set_type: 'core' },
  { code: '2ed', name: 'Unlimited Edition', released_at: '1993-12-01', set_type: 'core' },
  { code: '3ed', name: 'Revised Edition', released_at: '1994-04-11', set_type: 'core' },
  { code: 'sum', name: 'Summer Magic / Edgar', released_at: '1994-06-21', set_type: 'core' },
  { code: '4ed', name: 'Fourth Edition', released_at: '1995-04-01', set_type: 'core' },
  { code: '5ed', name: 'Fifth Edition', released_at: '1997-03-24', set_type: 'core' },
  { code: '6ed', name: 'Classic Sixth Edition', released_at: '1999-04-21', set_type: 'core' },
  { code: '7ed', name: 'Seventh Edition', released_at: '2001-04-11', set_type: 'core' },
  { code: '10e', name: 'Tenth Edition', released_at: '2007-07-13', set_type: 'core' },
  { code: 'm14', name: 'Magic 2014', released_at: '2013-07-19', set_type: 'core' },
  { code: 'tm14', name: 'Magic 2014 Tokens', released_at: '2013-07-19', set_type: 'token' },
];
const names = Object.fromEntries(sets.map((s) => [s.code, s.name]));
const wall = (set: string, collector_number: string, artist: string): ScryfallCard => ({ ...base, id: `${set}-${collector_number}`, set, set_name: names[set], set_type: 'core', collector_number, artist });
const cards: ScryfallCard[] = [
  wall('lea', '42', 'Mark Tedin'),
  wall('leb', '43', 'Mark Tedin'),
  wall('2ed', '43', 'Mark Tedin'),
  wall('3ed', '43', 'Mark Tedin'),
  wall('sum', '43', 'Mark Tedin'),
  wall('4ed', '55', 'Mark Tedin'),
  wall('5ed', '67', 'Brian Snõddy'),
  wall('6ed', '51', 'Brian Snõddy'),
  wall('7ed', '55', 'Hannibal King'),
  wall('7ed', '55★', 'Hannibal King'),
  wall('10e', '57', 'Zoltan Boros & Gabor Szikszai'),
  wall('m14', '41', 'Zoltan Boros & Gabor Szikszai'),
  // A token that happens to share the name: not a printing of the card.
  { ...base, id: 'tok', oracle_id: 'ffffffff-0000-4000-8000-000000000001', layout: 'token', type_line: 'Token Creature — Wall', set: 'tm14', set_name: names.tm14, set_type: 'token', collector_number: '1', artist: 'Someone Else' },
];
const catalog = expandMtgCatalog(buildMtgCatalog(cards, sets, '2026-12-17T00:00:00Z').file);
const index = buildIndex(catalog, []);
const matcher = createMtgMatcher(catalog);
const line = (text: string, y = 10) => ({ text, bbox: { x: 10, y, w: 200, h: 20 }, confidence: 0.9 });
const scan = (...texts: string[]) => matcher.scanLines(texts.map((t, i) => line(t, 10 + i * 40)))[0];
const ids = (hit: { card: { id: string }; alternatives: { card: { id: string } }[] }) => [hit.card.id, ...hit.alternatives.map((a) => a.card.id)];

describe('Magic scan: which printing of a name', () => {
  it('offers the newest ordinary printing for a name alone, and asks', () => {
    const hit = scan('Wall of Swords');
    expect(hit.card.id).toBe('mtg:m14-41');
    expect(hit.confident).toBe(false);
    expect(hit.evidence).toEqual(['name "Wall of Swords"']);
    // Summer Magic, which hardly anyone holds, comes after every ordinary printing; the token last.
    expect(ids(hit).slice(-2)).toEqual(['mtg:sum-43', 'mtg:tm14-1']);
  });

  it('reads the name with a mana cost on the end of its line', () => {
    expect(scan('Wall of Swords 3')?.card.name).toBe('Wall of Swords');
    expect(scan('Wall of Swords 3 W')?.card.name).toBe('Wall of Swords');
    // Not a name with words missing.
    expect(scan('Wall of')).toBeUndefined();
  });

  it('goes by the artist: the early printings, the commonest first', () => {
    // What Revised prints (and Unlimited, Beta and Alpha, to the letter).
    const hit = scan('Wall of Swords', 'Summon Wall', 'Flying', 'Illus. © Mark Tedin', '3/5');
    expect(ids(hit).slice(0, 6)).toEqual(['mtg:3ed-43', 'mtg:2ed-43', 'mtg:leb-43', 'mtg:lea-42', 'mtg:sum-43', 'mtg:4ed-55']);
    // Four printings read exactly alike: the user says which.
    expect(hit.confident).toBe(false);
    expect(hit.evidence).toEqual(['name "Wall of Swords"', 'artist Mark Tedin', 'undated "Illus. ©" credit']);
    expect(hit.alternatives[0].evidence).toEqual(['same name, Unlimited Edition', 'artist Mark Tedin', 'undated "Illus. ©" credit']);
    expect(hit.score).toBeGreaterThan(scan('Wall of Swords').score);
    expect(hit.alternatives[0].score).toBeLessThan(hit.score);
    // A power/toughness is not a collector number.
    expect(hit.evidence.join(' ')).not.toMatch(/number/);
  });

  it('reads the © of the old credit however the OCR spells it, and not into a later credit', () => {
    const cues = (text: string) => readPrintingCues([line(text)], new Set(['3ed']));
    for (const text of ['Illus. © Mark Tedin', 'Illus. (c) Mark Tedin', 'Illus. @ Mark Tedin', 'Illus. O Mark Tedin', 'Illus.© Mark Tedin', 'Illus. © 1994 Mark Tedin']) {
      expect(cues(text).oldCredit, text).toBe(true);
    }
    for (const text of ['Illus. Mark Tedin', 'Illus. Christopher Rush', 'Illus. Ooi Choon']) expect(cues(text).oldCredit, text).toBe(false);
  });

  it('goes by the copyright year: Fourth Edition', () => {
    const hit = scan('Wall of Swords', 'Illus. Mark Tedin', '© 1995 Wizards of the Coast, Inc. All rights reserved.');
    expect(hit.card.id).toBe('mtg:4ed-55');
    // The artist and the year agree on one printing.
    expect(hit.confident).toBe(true);
    expect(hit.evidence).toEqual(['name "Wall of Swords"', 'artist Mark Tedin', '© 1995']);
    // A range of years names the last one.
    expect(readPrintingCues([line('™ & © 1993–2007 Wizards of the Coast, Inc.')], new Set()).year).toBe(2007);
  });

  it('tells two printings by one artist apart by the year, and asks when a foil shares both', () => {
    expect(scan('Wall of Swords', 'Illus. Brian Snoddy', '© 1997 Wizards of the Coast, Inc.').card.id).toBe('mtg:5ed-67');
    const sixth = scan('Wall of Swords', 'Illus. Brian Snoddy');
    // The artist alone: Sixth and Fifth Edition, newest first, and no certainty.
    expect(ids(sixth).slice(0, 2)).toEqual(['mtg:6ed-51', 'mtg:5ed-67']);
    expect(sixth.confident).toBe(false);
    const seventh = scan('Wall of Swords', 'Illus. Hannibal King', '™ & © 1993-2001 Wizards of the Coast, Inc.');
    expect(ids(seventh).slice(0, 2)).toEqual(['mtg:7ed-55', 'mtg:7ed-55★']);
    expect(seventh.confident).toBe(false);
  });

  it('takes a collector number or a set code read on its own', () => {
    const byNumber = scan('Wall of Swords', '57/383');
    expect(byNumber.card.id).toBe('mtg:10e-57');
    expect(byNumber.confident).toBe(true);
    expect(byNumber.evidence).toContain('number 57');
    const byCode = scan('Wall of Swords', 'M14 • EN');
    expect(byCode.card.id).toBe('mtg:m14-41');
    expect(byCode.confident).toBe(true);
    // A set code in the rules text is not one: only the one before the language.
    expect(readPrintingCues([line('Draw a card for each 10E you control')], new Set(['10e'])).codes).toEqual([]);
  });

  it('still names a printing outright from its set code and number', () => {
    const hit = scan('Wall of Swords', '041/249 U', 'M14 • EN');
    expect(hit.card.id).toBe('mtg:m14-41');
    expect(hit.confident).toBe(true);
    expect(hit.score).toBe(0.95);
  });

  it('says which cues a printing agrees with', () => {
    const cues = readPrintingCues([line('Illus. © Mark Tedin')], new Set(sets.map((s) => s.code)));
    const kinds = (id: string) => cuesFor(index.cardsById.get(id)!, index.setsById.get(index.cardsById.get(id)!.set)!, cues);
    expect(kinds('mtg:3ed-43')).toEqual(['artist', 'oldCredit']);
    expect(kinds('mtg:4ed-55')).toEqual(['artist']);
    expect(kinds('mtg:m14-41')).toEqual([]);
  });
});

describe('Magic printings that look alike', () => {
  it('says how each early core set is told apart, and nothing for a set that prints its own code', () => {
    for (const id of MTG_LOOK_ALIKE_SETS) expect(mtgPrintingTell({ set: id, num: '1' }), id).toMatch(/border|corners|Revised/);
    expect(mtgPrintingTell({ set: '2ed', num: '1' })).toMatch(/deep colours.*bevelled/);
    expect(mtgPrintingTell({ set: '3ed', num: '1' })).toMatch(/pale colours.*flat frame/);
    expect(mtgPrintingTell({ set: 'm14', num: '1' })).toBeUndefined();
    const revised = index.cardsById.get('mtg:3ed-43')!;
    expect(mtg.printingTell?.(revised, index.setsById.get('3ed')!)).toBe(mtgPrintingTell(revised));
    // The card page says it too.
    expect(mtg.facts(revised, index.setsById.get('3ed')!, index).some((f) => f.label === 'Told apart by')).toBe(true);
    const m14 = index.cardsById.get('mtg:m14-41')!;
    expect(mtg.facts(m14, index.setsById.get('m14')!, index).some((f) => f.label === 'Told apart by')).toBe(false);
  });
});

describe('every printing of a scanned card', () => {
  it('lists the printings of the card, not the token of the same name', () => {
    const all = printingsOfCard(index.cardsById.get('mtg:3ed-43')!, index);
    expect(all).toHaveLength(12);
    expect(all.some((c) => c.id === 'mtg:tm14-1')).toBe(false);
    expect(all[0].id).toBe('mtg:m14-41');
  });

  it('narrows them by set name, set code, number or year', () => {
    const all = printingsOfCard(index.cardsById.get('mtg:3ed-43')!, index);
    const narrowed = (q: string) => filterPrintings(all, index, q).map((c) => c.id);
    expect(narrowed('revised')).toEqual(['mtg:3ed-43']);
    expect(narrowed('2ed')).toEqual(['mtg:2ed-43']);
    expect(narrowed('1993').sort()).toEqual(['mtg:2ed-43', 'mtg:lea-42', 'mtg:leb-43']);
    expect(narrowed('edition 55')).toEqual(['mtg:7ed-55', 'mtg:7ed-55★', 'mtg:4ed-55']);
    expect(narrowed('')).toHaveLength(12);
    expect(narrowed('zendikar')).toEqual([]);
  });
});
