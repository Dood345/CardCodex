/** A few Scryfall card objects (trimmed to the fields the builder reads) shared by the Magic tests (not a test file). */
import type { ScryfallCard, ScryfallSet } from './scryfall';

const base = { lang: 'en', layout: 'normal', digital: false, oversized: false, games: ['paper', 'mtgo'] };

export const scryfallSets: ScryfallSet[] = [
  { code: 'lea', name: 'Limited Edition Alpha', released_at: '1993-08-05', set_type: 'core' },
  { code: 'm10', name: 'Magic 2010', released_at: '2009-07-17', set_type: 'core' },
  { code: 'isd', name: 'Innistrad', released_at: '2011-09-30', set_type: 'expansion' },
  { code: 'sld', name: 'Secret Lair Drop', released_at: '2019-12-02', set_type: 'box' },
  { code: 'war', name: 'War of the Spark', released_at: '2019-05-03', set_type: 'expansion' },
];

export const scryfallCards: ScryfallCard[] = [
  {
    ...base,
    id: 'b5d3dcab-2260-479d-9ef6-dfb92d4f6061',
    oracle_id: '4457ed35-7c10-48c8-9776-456485fdf070',
    name: 'Lightning Bolt',
    set: 'm10',
    set_name: 'Magic 2010',
    set_type: 'core',
    collector_number: '146',
    rarity: 'common',
    mana_cost: '{R}',
    cmc: 1,
    type_line: 'Instant',
    colors: ['R'],
    artist: 'Christopher Moeller',
  },
  {
    ...base,
    id: 'd573ef03-4730-45aa-93dd-e45ac1dbaf4a',
    oracle_id: '4457ed35-7c10-48c8-9776-456485fdf070',
    name: 'Lightning Bolt',
    set: 'lea',
    set_name: 'Limited Edition Alpha',
    set_type: 'core',
    collector_number: '161',
    rarity: 'common',
    mana_cost: '{R}',
    cmc: 1,
    type_line: 'Instant',
    colors: ['R'],
    artist: 'Christopher Rush',
  },
  // A Secret Lair printing with a star in its collector number.
  {
    ...base,
    id: 'aaaaaaaa-1111-4222-8333-444444444444',
    oracle_id: '4457ed35-7c10-48c8-9776-456485fdf070',
    name: 'Lightning Bolt',
    set: 'sld',
    set_name: 'Secret Lair Drop',
    set_type: 'box',
    collector_number: '1638★',
    rarity: 'rare',
    mana_cost: '{R}',
    cmc: 1,
    type_line: 'Instant',
    colors: ['R'],
    artist: 'Christopher Rush',
  },
  // Transform card: costs, colors and stats live on the faces.
  {
    ...base,
    layout: 'transform',
    id: '11bf83bb-c95b-4b4f-9a56-ce7a1816307a',
    oracle_id: 'c9ed6d45-5a5c-4b3a-bb6e-4b2f1a3f5c4e',
    name: 'Delver of Secrets // Insectile Aberration',
    set: 'isd',
    set_name: 'Innistrad',
    set_type: 'expansion',
    collector_number: '51',
    rarity: 'common',
    cmc: 1,
    type_line: 'Creature — Human Wizard // Creature — Human Insect',
    artist: 'Nils Hamm',
    card_faces: [
      { name: 'Delver of Secrets', mana_cost: '{U}', type_line: 'Creature — Human Wizard', colors: ['U'], power: '1', toughness: '1' },
      { name: 'Insectile Aberration', mana_cost: '', type_line: 'Creature — Human Insect', colors: ['U'], power: '3', toughness: '2' },
    ],
  },
  // Land creature: a Creature first.
  {
    ...base,
    id: 'bbbbbbbb-1111-4222-8333-444444444444',
    oracle_id: '0b4d4ea7-0e8f-4e7c-9a0e-2c1b9c1f0a11',
    name: 'Dryad Arbor',
    set: 'm10',
    set_name: 'Magic 2010',
    set_type: 'core',
    collector_number: '10a',
    rarity: 'uncommon',
    mana_cost: '',
    cmc: 0,
    type_line: 'Land Creature — Forest Dryad',
    colors: ['G'],
    power: '1',
    toughness: '1',
    artist: 'Eric Fortune',
  },
  // Planeswalker with loyalty, two colors given out of WUBRG order.
  {
    ...base,
    id: 'cccccccc-1111-4222-8333-444444444444',
    oracle_id: '1c1f1e0e-2d2d-4c4c-8b8b-3a3a3a3a3a3a',
    name: 'Ral, Storm Conduit',
    set: 'war',
    set_name: 'War of the Spark',
    set_type: 'expansion',
    collector_number: '211',
    rarity: 'rare',
    mana_cost: '{2}{U}{R}',
    cmc: 4,
    type_line: 'Legendary Planeswalker — Ral',
    colors: ['R', 'U'],
    loyalty: '4',
    artist: 'Magali Villeneuve',
  },
  // Reversible card: no top-level Oracle id; colorless artifact; set missing from /sets.
  {
    ...base,
    layout: 'reversible_card',
    id: 'dddddddd-1111-4222-8333-444444444444',
    name: 'Sol Ring // Sol Ring',
    set: 'xyz',
    set_name: 'Mystery Box',
    set_type: 'box',
    released_at: '2024-01-01',
    collector_number: '2',
    rarity: 'uncommon',
    artist: 'Mark Tedin',
    card_faces: [
      { name: 'Sol Ring', oracle_id: '6ad8011d-3471-4369-9d68-b264cc027487', mana_cost: '{1}', cmc: 1, type_line: 'Artifact', colors: [] },
      { name: 'Sol Ring', oracle_id: '6ad8011d-3471-4369-9d68-b264cc027487', mana_cost: '{1}', cmc: 1, type_line: 'Artifact', colors: [] },
    ],
  },
  // Left out: it exists only in Magic Online.
  { ...base, digital: true, games: ['mtgo'], id: 'e2', oracle_id: '4457ed35-7c10-48c8-9776-456485fdf070', name: 'Lightning Bolt', set: 'me1', set_name: 'Masters Edition', set_type: 'masters', collector_number: '102', rarity: 'common', type_line: 'Instant' },
];

/**
 * Paper cards that are not ordinary English deck cards, all kept: a printing only in Spanish, a token, a
 * commemorative printing, an art card, an oversized plane, a Vanguard card with its namesake's first name, a
 * token that shares a real card's name, and a printing Scryfall has no picture of.
 */
export const scryfallExtras: ScryfallCard[] = [
  { ...base, lang: 'es', id: 'e1', oracle_id: '4457ed35-7c10-48c8-9776-456485fdf070', name: 'Lightning Bolt', set: '4bb', set_name: 'Fourth Edition Foreign Black Border', set_type: 'core', collector_number: '208', rarity: 'common', type_line: 'Instant' },
  { ...base, layout: 'token', id: 'e3', oracle_id: 'e3e3e3e3-0000-0000-0000-000000000000', name: 'Goblin', set: 'tm10', set_name: 'Magic 2010 Tokens', set_type: 'token', collector_number: '5', rarity: 'common', type_line: 'Token Creature — Goblin' },
  { ...base, id: 'e4', oracle_id: '4457ed35-7c10-48c8-9776-456485fdf070', name: 'Lightning Bolt', set: 'ced', set_name: "Collectors' Edition", set_type: 'memorabilia', collector_number: '162', rarity: 'common', type_line: 'Instant' },
  { ...base, layout: 'art_series', id: 'e5', oracle_id: 'e5e5e5e5-0000-0000-0000-000000000000', name: 'Delver of Secrets // Delver of Secrets', set: 'aisd', set_name: 'Innistrad Art Series', set_type: 'expansion', collector_number: '1', rarity: 'common', type_line: 'Card // Card' },
  { ...base, oversized: true, layout: 'planar', id: 'e6', oracle_id: 'e6e6e6e6-0000-0000-0000-000000000000', name: 'Academy at Tolaria West', set: 'hop', set_name: 'Planechase', set_type: 'planechase', collector_number: '1', rarity: 'common', type_line: 'Plane — Dominaria' },
  { ...base, oversized: true, layout: 'vanguard', id: '5724de5d-0a43-4b83-89cc-2d87a658964a', oracle_id: '9d00fef4-d417-4c6d-87a0-88765c3d1e97', name: 'Maraxus', set: 'pvan', set_name: 'Vanguard Series', set_type: 'vanguard', collector_number: '104', rarity: 'rare', type_line: 'Vanguard', artist: 'Matthew Wilson' },
  { ...base, layout: 'token', id: 'e8', oracle_id: 'e8e8e8e8-0000-0000-0000-000000000000', name: 'Dryad Arbor', set: 'tm10', set_name: 'Magic 2010 Tokens', set_type: 'token', collector_number: '6', rarity: 'common', type_line: 'Token Land Creature — Forest Dryad', colors: ['G'] },
  { ...base, lang: 'ja', image_status: 'placeholder', id: 'e9', oracle_id: '0b4d4ea7-0e8f-4e7c-9a0e-2c1b9c1f0a11', name: 'Dryad Arbor', set: 'bchr', set_name: 'Chronicles Foreign Black Border', set_type: 'masters', collector_number: '9', rarity: 'common', type_line: 'Land Creature — Forest Dryad', colors: ['G'] },
];
