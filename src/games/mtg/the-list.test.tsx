import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildIndex } from '@/data/catalog';
import { expandMtgCatalog } from './catalog';
import { scryfallCards, scryfallSets } from './fixture.test-util';
import { mtg } from './index';
import { createMtgMatcher } from './match';
import { buildMtgCatalog, type ScryfallCard } from './scryfall';
import { isListSet, LIST_MARK, listOriginal, listReprint, listTwin, mtgSetNote } from './the-list';

const BOLT = '4457ed35-7c10-48c8-9776-456485fdf070';
const base = { lang: 'en', layout: 'normal', digital: false, oversized: false, games: ['paper'], rarity: 'common', type_line: 'Instant' };
const list = (collector_number: string, name: string, oracle_id: string, id: string): ScryfallCard => ({ ...base, id, oracle_id, name, set: 'plst', set_name: 'The List', set_type: 'masters', collector_number });

const listCards: ScryfallCard[] = [
  // Magic 2010's Lightning Bolt (in the fixture as m10-146), reprinted on The List.
  list('M10-146', 'Lightning Bolt', BOLT, 'l1'),
  // Numbered after a Magic Online set, which the catalog does not hold.
  list('ME4-49', 'Lightning Bolt', BOLT, 'l2'),
  // A number that names another card's printing (isd-51 is Delver of Secrets).
  list('ISD-51', 'Lightning Bolt', BOLT, 'l3'),
  { ...base, id: 'u1', oracle_id: BOLT, name: 'Lightning Bolt', set: 'ulst', set_name: 'The List (Unfinity Foil Edition)', set_type: 'funny', collector_number: '5' },
];
const sets = [
  ...scryfallSets,
  { code: 'plst', name: 'The List', released_at: '2020-09-26', set_type: 'masters' },
  { code: 'ulst', name: 'The List (Unfinity Foil Edition)', released_at: '2022-10-07', set_type: 'funny' },
];
const catalog = expandMtgCatalog(buildMtgCatalog([...scryfallCards, ...listCards], sets, '2026-12-05T00:00:00Z').file);
const index = buildIndex(catalog, []);
const card = (id: string) => index.cardsById.get(id)!;
const set = (id: string) => index.setsById.get(id)!;
const fact = (id: string, label: string) => {
  const f = mtg.facts(card(id), set(card(id).set), index).find((x) => x.label === label);
  return f && renderToStaticMarkup(<>{f.value}</>);
};

describe('The List', () => {
  it('knows its two sets and says what they are', () => {
    expect(isListSet('plst')).toBe(true);
    expect(isListSet('ulst')).toBe(true);
    expect(isListSet('m10')).toBe(false);
    expect(mtgSetNote(set('plst'))?.tag).toBe('reprints of older cards');
    expect(mtgSetNote(set('plst'))?.text).toContain(LIST_MARK);
    expect(mtgSetNote(set('ulst'))?.text).toContain('Unfinity');
    expect(mtgSetNote(set('m10'))).toBeUndefined();
    expect(mtg.setNote?.(set('plst'))?.tag).toBe('reprints of older cards');
  });

  it('links a List printing with the printing it reprints, both ways', () => {
    expect(listOriginal(card('mtg:plst-M10-146'), index)?.id).toBe('mtg:m10-146');
    expect(listReprint(card('mtg:m10-146'), index)?.id).toBe('mtg:plst-M10-146');
    // No such printing in the catalog, another card under that number, a set numbered on its own.
    expect(listOriginal(card('mtg:plst-ME4-49'), index)).toBeUndefined();
    expect(listOriginal(card('mtg:plst-ISD-51'), index)).toBeUndefined();
    expect(listOriginal(card('mtg:ulst-5'), index)).toBeUndefined();
    expect(listOriginal(card('mtg:m10-146'), index)).toBeUndefined();
    expect(listReprint(card('mtg:isd-51'), index)).toBeUndefined();
    expect(listReprint(card('mtg:lea-161'), index)).toBeUndefined();
    expect(listReprint(card('mtg:plst-M10-146'), index)).toBeUndefined();
  });

  it('labels a List printing on its card page, naming the original', () => {
    const html = fact('mtg:plst-M10-146', 'Reprint')!;
    expect(html).toContain('From The List');
    expect(html).toContain('a reprint of <a class="text-link" href="#/card/mtg:m10-146">Magic 2010 146</a>');
    expect(html).toContain(LIST_MARK);
    // Without a known original the label stands, the link does not.
    const bare = fact('mtg:plst-ME4-49', 'Reprint')!;
    expect(bare).toContain('From The List');
    expect(bare).not.toContain('<a');
    expect(fact('mtg:ulst-5', 'Reprint')).toContain('From The List (Unfinity Foil Edition)');
    expect(fact('mtg:plst-M10-146', 'The List')).toBeUndefined();
  });

  it('points from the original printing to its List reprint', () => {
    const html = fact('mtg:m10-146', 'The List')!;
    expect(html).toContain('href="#/card/mtg:plst-M10-146"');
    expect(html).toContain(LIST_MARK);
    expect(fact('mtg:m10-146', 'Reprint')).toBeUndefined();
    expect(fact('mtg:lea-161', 'The List')).toBeUndefined();
  });
});

describe('scanning a card that is also on The List', () => {
  const line = (text: string, y: number) => ({ text, bbox: { x: 10, y, w: 200, h: 20 }, confidence: 0.9 });
  const matcher = createMtgMatcher(catalog);

  it('names the twin of a printing and the question that tells them apart, both ways', () => {
    const fromOriginal = listTwin(card('mtg:m10-146'), index)!;
    expect(fromOriginal.card.id).toBe('mtg:plst-M10-146');
    expect(fromOriginal.ask).toBe(`Is there ${LIST_MARK}? Then it is the copy from The List:`);
    const fromList = mtg.scanTwin!(card('mtg:plst-M10-146'), index)!;
    expect(fromList.card.id).toBe('mtg:m10-146');
    expect(fromList.ask).toMatch(/^No small planeswalker symbol/);
    // Only where there is a twin: a printing The List never reprinted, a List card whose original the catalog lacks.
    expect(listTwin(card('mtg:lea-161'), index)).toBeUndefined();
    expect(listTwin(card('mtg:plst-ME4-49'), index)).toBeUndefined();
    expect(listTwin(card('mtg:ulst-5'), index)).toBeUndefined();
  });

  it('reads a List card as the original, with the List copy as the first other choice', () => {
    // What both cards print: the name, and "146/249 C" over "M10 • EN".
    const [hit] = matcher.scanLines([line('Lightning Bolt', 10), line('146/249 C', 300), line('M10 • EN', 320)]);
    expect(hit.card.id).toBe('mtg:m10-146');
    expect(hit.confident).toBe(true);
    expect(hit.alternatives[0].card.id).toBe('mtg:plst-M10-146');
    expect(hit.alternatives[0].evidence).toEqual(['same set code and number, The List']);
    expect(hit.alternatives.filter((a) => a.card.id === 'mtg:plst-M10-146')).toHaveLength(1);
    // Without the name the List copy is still offered.
    const [byNumber] = matcher.scanLines([line('146/249 C', 300), line('M10 • EN', 320)]);
    expect(byNumber.card.id).toBe('mtg:m10-146');
    expect(byNumber.alternatives.map((a) => a.card.id)).toEqual(['mtg:plst-M10-146']);
  });

  it('offers nothing of the kind for a printing with no List copy', () => {
    const [hit] = matcher.scanLines([line('Lightning Bolt', 10), line('161 C', 300), line('LEA • EN', 320)]);
    expect(hit.card.id).toBe('mtg:lea-161');
    expect(hit.alternatives[0].evidence[0]).toMatch(/^same name/);
    expect(hit.alternatives.every((a) => a.evidence[0].startsWith('same name'))).toBe(true);
  });
});
