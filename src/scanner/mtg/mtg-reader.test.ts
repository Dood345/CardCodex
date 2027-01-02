import { describe, expect, it } from 'vitest';
import type { CatalogCard, CatalogSet } from '@/data/types';
import type { RgbaImage } from '../grid';
import type { RecognizedLine } from '../types';
import { addRulesText, buildMtgNameIndex, joinTitle, NAMED_MIN, nameCard } from './names';
import { readMtgCard, readTypes, toCandidate } from './reader';
import { printingRarity, rankPrintings, readClues, signatures, stampedOf, standsAlone, type PrintingContext } from './printing';
import { matchSymbols, symbolRaster } from './symbol';

const line = (text: string, x = 10, y = 10, w = 200): RecognizedLine => ({ text, bbox: { x, y, w, h: 20 }, confidence: 0.9 });
const lines = (...t: string[]) => t.map((x, i) => line(x, 10, 10 + i * 30));

const set = (id: string, name: string, releaseDate: string, icon = id): CatalogSet => ({ id, name, series: '', releaseDate, total: 300, official: 300, abbr: '', icon }) as unknown as CatalogSet;
const SETS = [
  set('lea', 'Limited Edition Alpha', '1993-08-05'),
  set('2ed', 'Unlimited Edition', '1993-12-01'),
  set('3ed', 'Revised Edition', '1994-04-11'),
  set('4ed', 'Fourth Edition', '1995-04-01'),
  set('chr', 'Chronicles', '1995-07-01'),
  set('hml', 'Homelands', '1995-10-01'),
  set('tmp', 'Tempest', '1997-10-14'),
  set('6ed', 'Classic Sixth Edition', '1999-04-21'),
  set('m10', 'Magic 2010', '2009-07-17'),
  set('plst', 'The List', '2020-09-26'),
  set('neo', 'Kamigawa: Neon Dynasty', '2022-02-18'),
  set('pneo', 'Neon Dynasty Promos', '2022-02-18', 'neo'),
  set('leg', 'Legends', '1994-06-01'),
  set('fem', 'Fallen Empires', '1994-11-01'),
  set('ice', 'Ice Age', '1995-06-03'),
  set('5ed', 'Fifth Edition', '1997-03-24'),
  set('ath', 'Anthologies', '1998-11-01'),
];
const setById = new Map(SETS.map((s) => [s.id, s]));
const ctx: PrintingContext = { setById, rarity: printingRarity, tapWording: false };
const card = (setId: string, num: string, name: string, oid: string, extra: Partial<CatalogCard> = {}): CatalogCard =>
  ({ id: `mtg:${setId}-${num}`, set: setId, num, name, oid, sub: 'Creature', ...extra }) as unknown as CatalogCard;
const first = (cards: CatalogCard[], bottom: string[], type: string[] = [], text: string[] = [], more: Partial<PrintingContext> = {}, symbols: { icon: string; score: number }[] = []) => {
  const clues = { ...readClues(lines(...bottom), lines(...type), lines(...text)), symbols: symbols as never };
  return rankPrintings(cards, clues, { ...ctx, ...more }).map((r) => r.card.id);
};

describe('Magic reader: which printing', () => {
  const elf = ['lea', '2ed', '3ed', '4ed', '6ed', 'm10'].map((s) => card(s, s === 'm10' ? '189' : '210', 'Llanowar Elves', 'elf', { artist: 'Anson Maddocks' }));

  it('puts the original ahead of its copy from The List, which reads the same', () => {
    const cards = [card('plst', 'M10-189', 'Llanowar Elves', 'elf'), card('m10', '189', 'Llanowar Elves', 'elf')];
    expect(first(cards, ['189/249'])).toEqual(['mtg:m10-189', 'mtg:plst-M10-189']);
    expect(first(cards, [])).toEqual(['mtg:m10-189', 'mtg:plst-M10-189']);
  });

  it('goes by the year where no symbol is printed', () => {
    expect(first(elf, ['Illus. Anson Maddocks', '© 1995 Wizards of the Coast, Inc.'])[0]).toBe('mtg:4ed-210');
  });

  it('tells "Tap to" from the tap sign: Unlimited against Revised', () => {
    const early = elf.filter((c) => c.set === '2ed' || c.set === '3ed');
    expect(first(early, ['Illus. © Anson Maddocks'], ['Summon Elves'], ['Tap to add one green mana to your mana pool.'], { tapWording: true })[0]).toBe('mtg:2ed-210');
    expect(first(early, ['Illus. © Anson Maddocks'], ['Summon Elves'], ['@: Add one green mana to your mana pool.'], { tapWording: true })[0]).toBe('mtg:3ed-210');
  });

  it('goes by a set symbol that leads the others, and not by one that does not', () => {
    const two = elf.filter((c) => c.set === '6ed' || c.set === 'm10');
    expect(first(two, [], [], [], {}, [{ icon: '6ed', score: 0.9 }, { icon: 'm10', score: 0.5 }])[0]).toBe('mtg:6ed-210');
    expect(first(two, [], [], [], {}, [{ icon: '6ed', score: 0.3 }, { icon: 'm10', score: 0.29 }])[0]).toBe(two[0].id);
  });

  it('puts the sets the user chose first, unless the card prints another', () => {
    expect(first(elf, [], [], [], { prefer: new Set(['2ed']) })[0]).toBe('mtg:2ed-210');
    expect(first(elf, ['189/249', '© 2009 Wizards'], [], [], { prefer: new Set(['2ed']) }, [{ icon: 'm10', score: 0.9 }, { icon: '6ed', score: 0.4 }])[0]).toBe('mtg:m10-189');
  });

  it('goes by the picture where a set prints a card twice, alike in all else', () => {
    const two = [card('hml', '3a', 'Aysen Bureaucrats', 'ab', { artist: 'Alan Rabinowitz' }), card('hml', '3b', 'Aysen Bureaucrats', 'ab', { artist: 'Alan Rabinowitz' })];
    const clues = { ...readClues(lines('Illus. Alan Rabinowitz', '© 1995 Wizards of the Coast'), [], []), art: { same: new Set(['mtg:hml-3b']), other: new Set(['mtg:hml-3a']) } };
    const ranked = rankPrintings(two, clues, { setById, rarity: printingRarity, tapWording: false });
    expect(ranked.map((r) => r.card.id)).toEqual(['mtg:hml-3b', 'mtg:hml-3a']);
    expect(ranked[0].fits).toContain('the same picture');
    expect(ranked[0].score - ranked[1].score).toBeGreaterThan(3);
  });

  it('takes 1994 for a year cards print: Legends, Summer Magic, The Dark and Fallen Empires do', () => {
    const javelineers = [card('ath', '7', 'Icatian Javelineers', 'ij', { artist: 'Edward P. Beard, Jr.' }), card('fem', '8a', 'Icatian Javelineers', 'ij', { artist: 'Melissa A. Benson' })];
    const ranked = rankPrintings(javelineers, readClues(lines('Illus. Melissa Benson', '© 1994 Wizards of the Coast, Inc.'), [], []), ctx);
    expect(ranked[0].card.id).toBe('mtg:fem-8a');
    expect(ranked[0].fits).toEqual(['© 1994', 'artist Melissa A. Benson']);
    expect(first(elf.filter((c) => c.set === '3ed').concat(card('leg', '1', 'Llanowar Elves', 'elf')), ['Illus. © 1994 Pete Venters'])[0]).toBe('mtg:leg-1');
  });

  it('knows an artist without the initials our data has', () => {
    expect(signatures('Melissa A. Benson')).toEqual(['melissa a benson', 'melissa benson']);
    expect(signatures('Edward P. Beard, Jr.')[1]).toBe('edward beard');
    expect(signatures('Dan Frazier')).toEqual(['dan frazier']);
    expect(signatures('M. W. Kaluta')).toHaveLength(1); // one word alone is found too easily
  });

  it('is sure by two clues that no other printing fits, or by the picture, and not by one clue', () => {
    const bearer = [card('ice', '52', 'Shield Bearer', 'sb', { artist: 'Dan Frazier' }), card('5ed', '62', 'Shield Bearer', 'sb', { artist: 'Dan Frazier' })];
    const rank = (clues: Partial<ReturnType<typeof readClues>>, ...bottom: string[]) => rankPrintings(bearer, { ...readClues(lines(...bottom), [], []), ...clues }, ctx);
    const both = rank({ border: 'white' }, '© 1997 Wizards of the Coast');
    expect(both[0].card.id).toBe('mtg:5ed-62');
    expect(standsAlone(both[0], both)).toBe(true);
    const year = rank({}, 'Illus. Dan Frazier', '© 1997 Wizards of the Coast');
    expect(standsAlone(year[0], year)).toBe(false);
    const picture = rank({ art: { same: new Set(['mtg:5ed-62']), other: new Set(['mtg:ice-52']) } });
    expect(standsAlone(picture[0], picture)).toBe(true);
  });

  it('reads the ordinary number and code on a stamped promo, and offers it second', () => {
    const cards = [card('pneo', '255s', 'Reckoner Bankbuster', 'rb'), card('neo', '255', 'Reckoner Bankbuster', 'rb')];
    expect(first(cards, ['255/302 R', 'NEO • EN'])).toEqual(['mtg:neo-255', 'mtg:pneo-255s']);
    expect(stampedOf(cards[0], setById.get('pneo')!, setById)).toBe('neo');
    expect(stampedOf(cards[1], setById.get('neo')!, setById)).toBeUndefined();
  });

  it('does not take a creature\'s 3/5 for a collector number', () => {
    expect(readClues(lines('3/5'), [], []).numbers).toEqual([]);
    expect(readClues(lines('091/279 U'), [], []).numbers).toEqual(['91']);
  });
});

describe('Magic reader: which card', () => {
  const cards = [
    card('tmp', '24', 'Humility', '00000001', { sub: 'Enchantment' }),
    card('tmp', '300', 'Karn, Silver Golem', '00000002', { sub: 'Legendary Artifact Creature — Golem' }),
    card('leg', '48', 'Boomerang', '00000003', { sub: 'Instant' }),
    card('tmp', '9', 'Boo', '00000004', { sub: 'Token Creature — Hamster', kind: 'token' as never }),
    card('tmp', '83', 'Rootwater Matriarch', '00000005', { sub: 'Creature — Merfolk' }),
    card('tmp', '310', 'Brass Herald', '00000006', { sub: 'Artifact Creature — Golem' }),
  ];
  const index = buildMtgNameIndex({ cards, sets: SETS, game: 'mtg' } as never);
  addRulesText(index, {
    idLength: 8,
    ids: cards.map((c) => c.oid!),
    cards: [
      { o: 'All creatures lose all abilities and have base power and toughness 1/1.' },
      { o: 'Whenever Karn blocks, it gets -4/+4 until end of turn. Artifact creatures with power.' },
      { o: "Return target permanent to its owner's hand." },
      { o: '' },
      { o: 'Gain control of target enchanted creature for as long as it is enchanted.' },
      { o: 'As Brass Herald enters the battlefield, choose a creature type. Reveal the top four cards of your library.' },
    ],
  });
  const best = (title: string[], type: string[] = [], text: string[] = [], among?: Set<string>) => {
    const n = nameCard(index, lines(...title), lines(...type), lines(...text), among)[0];
    return n && n.score >= NAMED_MIN ? n.name : undefined;
  };

  it('allows for misread letters', () => {
    expect(best(['bumility'], ['Enchantment'])).toBe('Humility');
  });

  it('puts a title broken in two together again', () => {
    expect(joinTitle([line('Root', 10, 10, 60), line('water', 75, 12, 60)]).at(-1)!.text).toBe('Root water');
    expect(best(['er rc', 'Rootwater Matr'], ['Creature — Merfolk'])).toBe('Rootwater Matriarch');
  });

  it('does not take the speaker of the flavour text for the card', () => {
    expect(best([], ['Enchantment'], ['Each creature loses all abilities and', 'is a 1/1 creature.', '— Karn, silver golem'])).not.toBe('Karn, Silver Golem');
  });

  it('does not take a scrap of a longer title for a short name', () => {
    expect(best(['Boo'], ['Instant'], ["Return target permanent to its owner's hand."])).not.toBe('Boo');
  });

  it('names a card by its rules text when the title is lost', () => {
    expect(best(['- ~ HET'], ['Artifact Creature — Golem'], ['As Brass Herald enters the battlefield, choose a creature type.', 'Reveal the top four cards of your library.'])).toBe('Brass Herald');
  });

  it('accepts a poorer reading of a card from a set the user chose', () => {
    expect(best(['Boomxxnq'], [], [])).toBeUndefined();
    expect(best(['Boomxranq'], ['Instant'], [], new Set(['00000003']))).toBe('Boomerang');
  });
});

describe('Magic reader: set symbols', () => {
  const draw = (w: number, h: number, on: (x: number, y: number) => boolean): RgbaImage => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([0, 0, 0, on(x / w, y / h) ? 255 : 0], (y * w + x) * 4);
    return { width: w, height: h, data };
  };
  const disc = (x: number, y: number) => (x - 0.5) ** 2 + (y - 0.5) ** 2 < 0.24;
  const cross = (x: number, y: number) => Math.abs(x - 0.5) < 0.15 || Math.abs(y - 0.5) < 0.15;
  const symbols = new Map([
    ['disc', symbolRaster(draw(96, 96, disc))!],
    ['cross', symbolRaster(draw(96, 96, cross))!],
  ]);
  /** A strip of card, mid-brown, with a symbol 20 px wide on it. */
  const strip = (shape: (x: number, y: number) => boolean, ink: number): RgbaImage => {
    const W = 84;
    const H = 48;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const u = (x - 50) / 20;
        const v = (y - 14) / 20;
        const inside = u >= 0 && u < 1 && v >= 0 && v < 1 && shape(u, v);
        const c = inside ? ink : 150 + ((x * 7 + y * 13) % 9);
        data.set([c, c, c, 255], (y * W + x) * 4);
      }
    }
    return { width: W, height: H, data };
  };

  it('finds the symbol that is printed, dark or light', () => {
    expect(matchSymbols(strip(disc, 15), symbols, 380)[0].icon).toBe('disc');
    expect(matchSymbols(strip(cross, 15), symbols, 380)[0].icon).toBe('cross');
    expect(matchSymbols(strip(cross, 245), symbols, 380)[0].icon).toBe('cross');
  });
});

describe('Magic reader: the strips', () => {
  it('spells misread card types right', () => {
    const { lines: out, typed } = readTypes(lines('Iastant', 'Sumnon Wall', 'nap a card'));
    expect(out.map((l) => l.text)).toEqual(['Instant', 'Summon Wall', 'nap a card']);
    expect(typed).toHaveLength(2);
  });

  it('compares no set symbols for a card it has not recognised: with sets chosen that guess is a basic land, with 190 of them', async () => {
    const island = card('tmp', '335', 'Island', '00000009', { sub: 'Basic Land — Island' });
    const names = buildMtgNameIndex({ cards: [island], sets: SETS, game: 'mtg' } as never);
    let asked = 0;
    const data = {
      names,
      printingsOf: () => [island],
      setById,
      symbol: async () => (asked++, undefined),
      cardById: new Map([[island.id, island]]),
      cardsIn: () => ['00000009'],
      rarity: () => 0,
    };
    const grey = (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(128) });
    const pic = { w: 1000, h: 1400, sample: (r: { w: number; h: number }, w: number) => grey(Math.round(w), Math.round((w * r.h) / r.w)), recognize: async () => lines('xq', 'zz', 'vv') };
    const reading = await readMtgCard(pic, { x: 100, y: 140, w: 800, h: 1117 }, data, ['tmp']);
    expect(toCandidate(reading, data, ['tmp'])).toBeUndefined();
    expect(asked).toBe(0);
  });
});
