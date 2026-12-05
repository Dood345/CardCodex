import { describe, expect, it } from 'vitest';
import { buildIndex, printingRank } from '@/data/catalog';
import { groupsOf } from '@/data/collection';
import { decodeDeck, encodeDeck, DECK_LINK_PREFIX } from '@/data/deck-code';
import { decodeDeckText, encodeDeckFile } from '@/data/deck-file';
import { limitHint, overLimit, parseExportedDecks } from '@/data/decks';
import { routeForUrl } from '@/app/deepLinks';
import { searchCards } from '@/data/search';
import { cardImageUrl } from '@/data/types';
import { isDefaultRules, MTG_COMMANDER_RULES, MTG_DECK_RULES, POKEMON_DECK_RULES, rulesFor, sectionHint } from '../deck-rules';
import { gameOfId, isGameId } from '../ids';
import { expandMtgCatalog, isBasicLand, mtgCategory } from './catalog';
import { scryfallCards, scryfallExtras, scryfallSets } from './fixture.test-util';
import { mtg } from './index';
import { createMtgMatcher } from './match';
import { buildMtgCatalog, compareCollector, extraKind, MTG_PRINT_COMMEMORATIVE, MTG_PRINT_NO_PICTURE, MTG_PRINT_OVERSIZED, skipReason } from './scryfall';

const built = buildMtgCatalog(scryfallCards, scryfallSets, '2026-11-02T00:00:00Z');
const file = built.file;
const catalog = expandMtgCatalog(file);
const byId = new Map(catalog.cards.map((c) => [c.id, c]));

describe('buildMtgCatalog (Scryfall → file)', () => {
  it('keeps every paper card and leaves out only what exists online', () => {
    expect(file.printings).toHaveLength(7);
    expect(Object.fromEntries(built.skipped)).toEqual({ 'digital only': 1 });
    // An ordinary printing stays six fields long.
    for (const p of file.printings) expect(p).toHaveLength(6);
  });

  it('makes one row per Oracle card, sorted by name, and one per printing', () => {
    expect(file.cards.map((c) => c.name)).toEqual([
      'Delver of Secrets // Insectile Aberration',
      'Dryad Arbor',
      'Lightning Bolt',
      'Ral, Storm Conduit',
      // A reversible card's two identical faces collapse to one name.
      'Sol Ring',
    ]);
    const bolt = file.cards.findIndex((c) => c.name === 'Lightning Bolt');
    expect(file.printings.filter((p) => p[0] === bolt)).toHaveLength(3);
  });

  it('orders sets by release date and synthesizes sets /sets does not list', () => {
    expect(file.sets.map((s) => s.id)).toEqual(['lea', 'm10', 'isd', 'war', 'sld', 'xyz']);
    expect(file.sets.find((s) => s.id === 'm10')).toEqual({ id: 'm10', name: 'Magic 2010', date: '2009-07-17', total: 2 });
    expect(file.sets.at(-1)).toEqual({ id: 'xyz', name: 'Mystery Box', date: '2024-01-01', total: 1 });
    expect(built.synthesizedSets).toEqual(['xyz']);
  });

  it('reads costs, colors and stats from the front face of double-faced cards', () => {
    const delver = file.cards[0];
    expect(delver).toEqual({
      oid: 'c9ed6d45-5a5c-4b3a-bb6e-4b2f1a3f5c4e',
      name: 'Delver of Secrets // Insectile Aberration',
      tl: 'Creature — Human Wizard // Creature — Human Insect',
      cost: '{U}',
      mv: 1,
      col: 'U',
      pow: '1',
      tou: '1',
    });
    // Reversible cards carry the Oracle id on their faces; colorless cards have no `col`.
    expect(file.cards[4]).toMatchObject({ oid: '6ad8011d-3471-4369-9d68-b264cc027487', tl: 'Artifact', cost: '{1}', mv: 1 });
    expect(file.cards[4].col).toBeUndefined();
    // Colors in WUBRG order whatever order Scryfall lists them.
    expect(file.cards[3]).toMatchObject({ col: 'UR', loy: '4', mv: 4 });
  });

  it('orders printings by set, then collector number, and shares artist names', () => {
    const rows = file.printings.map((p) => `${file.sets[p[1]].id}-${p[2]}`);
    expect(rows).toEqual(['lea-161', 'm10-10a', 'm10-146', 'isd-51', 'war-211', 'sld-1638★', 'xyz-2']);
    const lea = file.printings[0];
    expect(lea[3]).toBe('c');
    expect(lea[4]).toBe('d573ef03-4730-45aa-93dd-e45ac1dbaf4a');
    expect(file.artists[lea[5]]).toBe('Christopher Rush');
    expect(file.artists.filter((a) => a === 'Christopher Rush')).toHaveLength(1);
  });

  it('refuses two cards with the same set and collector number', () => {
    const dup = { ...scryfallCards[0], id: 'ffffffff-0000-0000-0000-000000000000' };
    expect(() => buildMtgCatalog([scryfallCards[0], dup], scryfallSets, '')).toThrow(/duplicate printing m10-146/);
  });

  it('skips by reason', () => {
    expect(skipReason(scryfallCards[0])).toBeNull();
    expect(skipReason({ ...scryfallCards[0], games: ['arena'] })).toBe('digital only');
    expect(skipReason({ ...scryfallCards[0], digital: true })).toBe('digital only');
    expect(skipReason({ ...scryfallCards[0], oracle_id: undefined })).toBe('no Oracle id');
    // Paper is kept whatever it is.
    for (const c of scryfallExtras) expect(skipReason(c)).toBeNull();
    expect(skipReason({ ...scryfallCards[0], set_type: 'minigame' })).toBeNull();
    expect(skipReason({ ...scryfallCards[0], layout: 'emblem' })).toBeNull();
  });

  it('sorts collector numbers numerically, then the rest', () => {
    expect(['10', '2', '10a', 'PF19-1', '1', '★1', '2b'].sort(compareCollector)).toEqual(['1', '2', '2b', '10', '10a', '★1', 'PF19-1']);
  });
});

describe('expandMtgCatalog (file → Catalog)', () => {
  it('makes prefixed printing ids with lowercase set codes', () => {
    expect(catalog.game).toBe('mtg');
    expect(catalog.cards.map((c) => c.id)).toEqual(['mtg:lea-161', 'mtg:m10-10a', 'mtg:m10-146', 'mtg:isd-51', 'mtg:war-211', 'mtg:sld-1638★', 'mtg:xyz-2']);
    for (const c of catalog.cards) expect(gameOfId(c.id)).toBe('mtg');
  });

  it('carries the card facts onto every printing', () => {
    expect(byId.get('mtg:lea-161')).toEqual({
      id: 'mtg:lea-161',
      set: 'lea',
      num: '161',
      name: 'Lightning Bolt',
      cat: 'Instant',
      types: ['Red'],
      sid: 'd573ef03-4730-45aa-93dd-e45ac1dbaf4a',
      oid: '4457ed35-7c10-48c8-9776-456485fdf070',
      sub: 'Instant',
      mv: 1,
      cost: '{R}',
      rarity: 'Common',
      artist: 'Christopher Rush',
    });
    expect(byId.get('mtg:war-211')).toMatchObject({ cat: 'Planeswalker', types: ['Blue', 'Red'], loy: '4', rarity: 'Rare' });
    expect(byId.get('mtg:xyz-2')).toMatchObject({ cat: 'Artifact', types: ['Colorless'] });
    expect(byId.get('mtg:m10-10a')).toMatchObject({ cat: 'Creature', pow: '1', tou: '1' });
  });

  it('groups sets by release year, abbreviated by their code, without a printed total', () => {
    expect(catalog.sets[0]).toMatchObject({ id: 'lea', series: '1993', seriesName: '1993', official: 0, total: 1, abbr: 'LEA' });
  });

  it('indexes the printings of one card together, newest first, and finds them by name, code and number', () => {
    const index = buildIndex(catalog, []);
    expect(index.cardsByName.get('lightning bolt')?.map((c) => c.id)).toEqual(['mtg:sld-1638★', 'mtg:m10-146', 'mtg:lea-161']);
    expect(index.types).toEqual(['Blue', 'Colorless', 'Green', 'Red']);
    expect(searchCards(index, 'lightning bolt').cards).toHaveLength(3);
    expect(searchCards(index, 'lea 161').cards.map((c) => c.id)).toEqual(['mtg:lea-161']);
    expect(searchCards(index, 'insectile').cards.map((c) => c.id)).toEqual(['mtg:isd-51']);
    expect(searchCards(index, 'wizard').cards.map((c) => c.id)).toEqual(['mtg:isd-51']);
    expect(searchCards(index, 'rush').cards.map((c) => c.id).sort()).toEqual(['mtg:lea-161', 'mtg:sld-1638★']);
    expect(searchCards(index, '', { cat: 'Creature' }).cards.map((c) => c.id).sort()).toEqual(['mtg:isd-51', 'mtg:m10-10a']);
    expect(searchCards(index, '', { type: 'Red' }).total).toBe(4);
  });

  it('counts an Oracle card once in the collection stats', () => {
    expect(groupsOf(byId.get('mtg:lea-161')!)).toEqual(['4457ed35-7c10-48c8-9776-456485fdf070']);
    expect(groupsOf(byId.get('mtg:m10-146')!)).toEqual(groupsOf(byId.get('mtg:lea-161')!));
  });
});

describe('every paper card (tokens, art cards, oversized, commemorative, not English)', () => {
  const all = buildMtgCatalog([...scryfallCards, ...scryfallExtras], scryfallSets, '2026-12-04T00:00:00Z');
  const cat = expandMtgCatalog(all.file);
  const card = (id: string) => cat.cards.find((c) => c.id === id)!;
  const index = buildIndex(cat, []);

  it('keeps all of them, each in its own set', () => {
    expect(all.file.printings).toHaveLength(15);
    expect(Object.fromEntries(all.skipped)).toEqual({ 'digital only': 1 });
    expect(cat.sets.map((s) => s.id)).toEqual(expect.arrayContaining(['pvan', 'tm10', 'ced', 'aisd', 'hop', '4bb', 'bchr']));
    expect(cat.sets.find((s) => s.id === 'pvan')).toMatchObject({ name: 'Vanguard Series', total: 1 });
  });

  it('says what a card is when it is not a deck card', () => {
    const kind = (over: object) => extraKind({ ...scryfallCards[0], ...over });
    expect(kind({})).toBeUndefined();
    expect(kind({ type_line: 'Token Creature — Goblin', layout: 'token' })).toBe('Token');
    expect(kind({ type_line: 'Token', layout: 'token' })).toBe('Token');
    expect(kind({ type_line: 'Emblem — Chandra', layout: 'emblem' })).toBe('Emblem');
    expect(kind({ type_line: 'Card // Card', layout: 'art_series' })).toBe('Art card');
    expect(kind({ type_line: 'Vanguard', layout: 'vanguard' })).toBe('Vanguard');
    expect(kind({ type_line: 'Plane — Dominaria', layout: 'planar' })).toBe('Plane');
    expect(kind({ type_line: 'Phenomenon', layout: 'planar' })).toBe('Phenomenon');
    expect(kind({ type_line: 'Ongoing Scheme', layout: 'scheme' })).toBe('Scheme');
    expect(kind({ type_line: 'Dungeon — Undercity // Card', layout: 'double_faced_token' })).toBe('Dungeon');
    expect(kind({ type_line: 'Card', layout: 'front_card' })).toBe('Insert');
    expect(kind({ type_line: 'Hero Artifact' })).toBe('Insert');
    // A game card stays one in any printing, and a planeswalker is not a plane.
    expect(kind({ type_line: 'Legendary Planeswalker — Jace' })).toBeUndefined();
    expect(kind({ type_line: 'Legendary Creature — Human Hero', oversized: true, set_type: 'memorabilia' })).toBeUndefined();
  });

  it('carries the kind on the card and the marks on the printing', () => {
    expect(card('mtg:pvan-104')).toMatchObject({ name: 'Maraxus', cat: 'Other', kind: 'Vanguard', big: true, sub: 'Vanguard', artist: 'Matthew Wilson' });
    expect(card('mtg:tm10-5')).toMatchObject({ name: 'Goblin', cat: 'Other', kind: 'Token' });
    expect(card('mtg:aisd-1')).toMatchObject({ name: 'Delver of Secrets', cat: 'Other', kind: 'Art card' });
    expect(card('mtg:hop-1')).toMatchObject({ cat: 'Other', kind: 'Plane', big: true });
    // Game cards in odd printings keep their category and their Oracle card.
    expect(card('mtg:ced-162')).toMatchObject({ name: 'Lightning Bolt', cat: 'Instant', memo: true, oid: card('mtg:lea-161').oid });
    expect(card('mtg:ced-162').kind).toBeUndefined();
    expect(card('mtg:4bb-208')).toMatchObject({ cat: 'Instant', lang: 'Spanish' });
    expect(card('mtg:bchr-9')).toMatchObject({ cat: 'Creature', lang: 'Japanese', noimg: true });
    const row = (id: string) => all.file.printings.find((p) => `mtg:${all.file.sets[p[1]].id}-${p[2]}` === id)!;
    expect(row('mtg:pvan-104')[6]).toBe(MTG_PRINT_OVERSIZED);
    expect(row('mtg:ced-162')[6]).toBe(MTG_PRINT_COMMEMORATIVE);
    expect(row('mtg:bchr-9').slice(6)).toEqual([MTG_PRINT_NO_PICTURE, 'ja']);
    expect(row('mtg:4bb-208').slice(6)).toEqual([0, 'es']);
    expect(row('mtg:lea-161')).toHaveLength(6);
    // The Oracle row is read from the English printing even when the Spanish one comes first in the file.
    const spanishFirst = buildMtgCatalog([scryfallExtras[0], ...scryfallCards], scryfallSets, '');
    expect(spanishFirst.file.cards.find((c) => c.name === 'Lightning Bolt')).toMatchObject({ cost: '{R}', mv: 1 });
  });

  it('draws the placeholder for a printing with no picture and asks for no image', () => {
    expect(cardImageUrl(card('mtg:bchr-9'), '', 'low')).toBeUndefined();
    expect(cardImageUrl(card('mtg:pvan-104'), '', 'low')).toBe('https://cards.scryfall.io/grid/front/5/7/5724de5d-0a43-4b83-89cc-2d87a658964a.webp');
  });

  it('leads a name with its game cards, so a namesake token or an odd printing never stands for the card', () => {
    expect(index.cardsByName.get('dryad arbor')?.map((c) => c.id)).toEqual(['mtg:m10-10a', 'mtg:bchr-9', 'mtg:tm10-6']);
    expect(index.cardsByName.get('lightning bolt')?.map((c) => c.id)).toEqual(['mtg:sld-1638★', 'mtg:m10-146', 'mtg:lea-161', 'mtg:4bb-208', 'mtg:ced-162']);
    expect(index.cardsByName.get('dryad arbor')?.map(printingRank)).toEqual([0, 1, 2]);
    // The scanner offers the game card first for a name it reads, the token and the odd printing as alternatives.
    const [arbor] = createMtgMatcher(cat).scanLines([{ text: 'Dryad Arbor', bbox: { x: 10, y: 10, w: 200, h: 20 }, confidence: 0.9 }]);
    expect(arbor.card.id).toBe('mtg:m10-10a');
    expect(arbor.alternatives.map((x) => x.card.id)).toEqual(['mtg:bchr-9', 'mtg:tm10-6']);
    const [delver] = createMtgMatcher(cat).scanLines([{ text: 'Delver of Secrets', bbox: { x: 10, y: 10, w: 200, h: 20 }, confidence: 0.9 }]);
    expect(delver.card.id).toBe('mtg:isd-51');
  });

  it('finds the extras by name and by kind, under Other, and keeps them out of the deck categories', () => {
    expect(searchCards(index, 'maraxus').cards.map((c) => c.id)).toEqual(['mtg:pvan-104']);
    expect(searchCards(index, 'vanguard').cards.map((c) => c.id)).toEqual(['mtg:pvan-104']);
    expect(searchCards(index, 'token').cards.map((c) => c.id).sort()).toEqual(['mtg:tm10-5', 'mtg:tm10-6']);
    expect(searchCards(index, 'oversized').cards.map((c) => c.id).sort()).toEqual(['mtg:hop-1', 'mtg:pvan-104']);
    expect(searchCards(index, '', { cat: 'Other' }).cards.map((c) => c.id).sort()).toEqual(['mtg:aisd-1', 'mtg:hop-1', 'mtg:pvan-104', 'mtg:tm10-5', 'mtg:tm10-6']);
    expect(searchCards(index, '', { cat: 'Creature' }).cards.map((c) => c.id).sort()).toEqual(['mtg:bchr-9', 'mtg:isd-51', 'mtg:m10-10a']);
    expect(mtg.categories).toContain('Other');
  });

  it('shows what the printing is on the card page and counts only the card\'s own printings', () => {
    const facts = (id: string) => Object.fromEntries(mtg.facts(card(id), cat.sets.find((s) => s.id === card(id).set)!, index).map((f) => [f.label, f.value]));
    expect(facts('mtg:pvan-104')).toMatchObject({ Kind: 'Vanguard (not a deck card)', Type: 'Vanguard', Printing: 'Oversized', Printings: '1' });
    expect(facts('mtg:ced-162')).toMatchObject({ Printing: 'Commemorative (not tournament legal)', Printings: '5' });
    expect(facts('mtg:bchr-9')).toMatchObject({ Printing: 'Japanese', Printings: '2' });
    expect(facts('mtg:tm10-6')).toMatchObject({ Kind: 'Token (not a deck card)', Printings: '1' });
    expect(facts('mtg:lea-161').Printing).toBeUndefined();
    expect(mtg.quickGroups!(index, 'dryad').map((g) => [g.name, g.sub, g.href])).toEqual([['Dryad Arbor', '2 printings', '/card/mtg:m10-10a']]);
    expect(mtg.quickGroups!(index, 'gobl').map((g) => [g.name, g.sub])).toEqual([['Goblin', 'Token · 1 printing']]);
  });
});

describe('images', () => {
  it('uses Scryfall CDN images by Scryfall id', () => {
    const bolt = byId.get('mtg:lea-161')!;
    expect(cardImageUrl(bolt, '', 'low')).toBe('https://cards.scryfall.io/grid/front/d/5/d573ef03-4730-45aa-93dd-e45ac1dbaf4a.webp');
    expect(cardImageUrl(bolt, '', 'high')).toBe('https://cards.scryfall.io/display/front/d/5/d573ef03-4730-45aa-93dd-e45ac1dbaf4a.webp');
  });
});

describe('categories', () => {
  it('derives the category from the type line, first match wins', () => {
    expect(mtgCategory('Artifact Creature — Golem')).toBe('Creature');
    expect(mtgCategory('Land Creature — Forest Dryad')).toBe('Creature');
    expect(mtgCategory('Artifact Land')).toBe('Land');
    expect(mtgCategory('Legendary Enchantment Land — Urza’s Saga')).toBe('Land');
    expect(mtgCategory('Legendary Planeswalker — Jace')).toBe('Planeswalker');
    expect(mtgCategory('Battle — Siege')).toBe('Battle');
    expect(mtgCategory('Kindred Instant — Goblin')).toBe('Instant');
    expect(mtgCategory('Sorcery')).toBe('Sorcery');
    expect(mtgCategory('Legendary Artifact — Equipment')).toBe('Artifact');
    expect(mtgCategory('Enchantment — Aura')).toBe('Enchantment');
    expect(mtgCategory('Instant // Sorcery')).toBe('Instant');
    // Front face decides: a creature that transforms into a land is a Creature.
    expect(mtgCategory('Legendary Creature — Vampire // Legendary Land')).toBe('Creature');
    expect(mtgCategory('Conspiracy')).toBe('Other');
    expect(mtgCategory('Stickers')).toBe('Other');
  });

  it('recognises basic lands', () => {
    expect(isBasicLand({ sub: 'Basic Land — Forest' })).toBe(true);
    expect(isBasicLand({ sub: 'Basic Snow Land — Island' })).toBe(true);
    expect(isBasicLand({ sub: 'Basic Land' })).toBe(true);
    expect(isBasicLand({ sub: 'Land — Forest Island' })).toBe(false);
    expect(isBasicLand({ sub: 'Legendary Land' })).toBe(false);
  });
});

describe('ids', () => {
  it('knows the three games and their id prefixes', () => {
    expect(isGameId('mtg')).toBe(true);
    expect(isGameId('magic')).toBe(false);
    expect(gameOfId('mtg:lea-161')).toBe('mtg');
    expect(gameOfId('mtg:plst-PF19-1')).toBe('mtg');
    expect(gameOfId('ygo:LOB-EN001')).toBe('ygo');
    expect(gameOfId('sv01-057')).toBe('pokemon');
  });
});

describe('createMtgMatcher (scanner seam)', () => {
  const matcher = createMtgMatcher(catalog);
  const line = (text: string, y: number) => ({ text, bbox: { x: 10, y, w: 200, h: 20 }, confidence: 0.9 });

  it('names the printing from the name plus set code and collector number', () => {
    const [c] = matcher.scanLines([line('Lightning Bolt', 10), line('Instant', 300), line('0146 C', 560), line('M10 • EN', 580)]);
    expect(c.card.id).toBe('mtg:m10-146');
    expect(c.confident).toBe(true);
    expect(c.alternatives.map((a) => a.card.id)).toEqual(['mtg:sld-1638★', 'mtg:lea-161']);
  });

  it('offers every printing when only the name is read, and matches a front-face name', () => {
    const [bolt] = matcher.scanLines([line('Lightning Bolt', 10)]);
    expect(bolt.card.id).toBe('mtg:sld-1638★');
    expect(bolt.confident).toBe(false);
    const [delver] = matcher.scanLines([line('Delver of Secrets', 10)]);
    expect(delver.card.id).toBe('mtg:isd-51');
    expect(delver.confident).toBe(true);
  });

  it('finds nothing in unrelated text and looks cards up by id', () => {
    expect(matcher.scanLines([line('Hello there', 10)])).toEqual([]);
    expect(matcher.lookup?.('mtg:lea-161')?.set.name).toBe('Limited Edition Alpha');
    expect(matcher.artworkCards).toBeUndefined();
  });
});

describe('deck rules', () => {
  const index = buildIndex(catalog, []);
  const forest = { ...byId.get('mtg:m10-146')!, id: 'mtg:m10-246', name: 'Forest', cat: 'Land' as const, sub: 'Basic Land — Forest' };
  index.cardsById.set(forest.id, forest);

  it('gives Magic a deck of at least 60 cards and a sideboard of at most 15', () => {
    expect(mtg.deckRules).toBe(MTG_DECK_RULES);
    const [main, side] = MTG_DECK_RULES.sections;
    expect(MTG_DECK_RULES.sections).toHaveLength(2);
    expect(MTG_DECK_RULES.side).toBe(true);
    expect(MTG_DECK_RULES.sectionOf(undefined, {})).toBe('main');
    expect(MTG_DECK_RULES.sectionOf(undefined, { zone: 'side' })).toBe('side');
    expect(sectionHint(side, 15)).toBeNull();
    expect(sectionHint(side, 16)).toBe('A sideboard has at most 15 cards: 1 over.');
    expect(sectionHint(main, 59)).toBe('A Magic deck has at least 60 cards: 1 to go.');
    expect(sectionHint(main, 60)).toBeNull();
    expect(sectionHint(main, 75)).toBeNull();
  });

  it('allows four copies of a card over all its printings, any number of basic lands', () => {
    const cards = [
      { cardId: 'mtg:lea-161', qty: 2 },
      { cardId: 'mtg:m10-146', qty: 3 },
      { cardId: forest.id, qty: 24 },
    ];
    expect(MTG_DECK_RULES.copyLimit(forest)).toBe(Infinity);
    expect(limitHint(MTG_DECK_RULES, overLimit(MTG_DECK_RULES, cards, index))).toBe('4 copies at most: Lightning Bolt ×5.');
    // The sideboard counts toward the limit.
    const split = [
      { cardId: 'mtg:lea-161', qty: 3 },
      { cardId: 'mtg:lea-161', qty: 2, zone: 'side' as const },
    ];
    expect(limitHint(MTG_DECK_RULES, overLimit(MTG_DECK_RULES, split, index))).toBe('4 copies at most: Lightning Bolt ×5.');
  });

  it('offers Commander as a second rule set: exactly 100 cards, one copy of each, any number of basic lands', () => {
    expect(mtg.deckRuleSets?.map((r) => r.id)).toEqual(['constructed', 'commander']);
    expect(rulesFor(mtg, undefined)).toBe(MTG_DECK_RULES);
    expect(rulesFor(mtg, 'constructed')).toBe(MTG_DECK_RULES);
    expect(rulesFor(mtg, 'commander')).toBe(MTG_COMMANDER_RULES);
    expect(rulesFor(mtg, 'no-such-set')).toBe(MTG_DECK_RULES);
    expect(rulesFor({ deckRules: POKEMON_DECK_RULES }, 'commander')).toBe(POKEMON_DECK_RULES);
    expect(isDefaultRules(mtg, undefined)).toBe(true);
    expect(isDefaultRules(mtg, 'constructed')).toBe(true);
    expect(isDefaultRules(mtg, 'commander')).toBe(false);
    expect(isDefaultRules(mtg, 'no-such-set')).toBe(true);
    expect(isDefaultRules({}, 'commander')).toBe(true);

    const [main] = MTG_COMMANDER_RULES.sections;
    expect(MTG_COMMANDER_RULES.sections).toHaveLength(1);
    expect(MTG_COMMANDER_RULES.side).toBe(false);
    expect(sectionHint(main, 99)).toBe('A Commander deck has exactly 100 cards, the commander included: 1 to go.');
    expect(sectionHint(main, 100)).toBeNull();
    expect(sectionHint(main, 101)).toBe('A Commander deck has exactly 100 cards, the commander included: 1 over.');
    const cards = [
      { cardId: 'mtg:lea-161', qty: 1 },
      { cardId: 'mtg:m10-146', qty: 1 },
      { cardId: forest.id, qty: 30 },
    ];
    expect(MTG_COMMANDER_RULES.copyLimit(forest)).toBe(Infinity);
    expect(limitHint(MTG_COMMANDER_RULES, overLimit(MTG_COMMANDER_RULES, cards, index))).toBe('1 copy of each card: Lightning Bolt ×2.');
  });
});

describe('deck sharing', () => {
  // Collector numbers may carry ★ (and †, Φ): the ids must survive every way a deck travels.
  const deck = {
    game: 'mtg' as const,
    name: 'Burn',
    cards: [
      { cardId: 'mtg:sld-1638★', qty: 4 },
      { cardId: 'mtg:plst-PF19-1', qty: 1 },
      { cardId: 'mtg:lea-294', qty: 20 },
    ],
  };

  it('round-trips a Magic deck through the share code, the link and the .ccdeck file', async () => {
    const code = await encodeDeck(deck);
    expect(code).toMatch(/^CCD1\.[A-Za-z0-9_-]+$/);
    expect(await decodeDeck(code)).toEqual(deck);
    const link = `${DECK_LINK_PREFIX}${code}`;
    expect(routeForUrl(link)).toBe(`/decks/import/${code}`);
    expect(await decodeDeckText(encodeDeckFile(deck))).toEqual(deck);
  });

  it('carries the rule set in the deck file and the backup, and drops a malformed one', async () => {
    const commander = { ...deck, rules: 'commander' };
    expect(await decodeDeckText(encodeDeckFile(commander))).toEqual(commander);
    expect(encodeDeckFile(deck)).not.toContain('"rules"');
    const bad = JSON.parse(encodeDeckFile(commander)) as Record<string, unknown>;
    bad.rules = 'Not A Rule Set!';
    expect(await decodeDeckText(JSON.stringify(bad))).toEqual(deck);
    const [kept, plain, dropped] = parseExportedDecks([
      { id: 'a', game: 'mtg', name: 'A', cards: deck.cards.map((c) => ({ ...c })), rules: 'commander', createdAt: 1, updatedAt: 2 },
      { id: 'b', game: 'mtg', name: 'B', cards: [], createdAt: 1, updatedAt: 2 },
      { id: 'c', game: 'mtg', name: 'C', cards: [], rules: 42, createdAt: 1, updatedAt: 2 },
    ]);
    expect(kept.rules).toBe('commander');
    expect('rules' in plain).toBe(false);
    expect('rules' in dropped).toBe(false);
  });
});
