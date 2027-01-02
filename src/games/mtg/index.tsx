/**
 * Magic: The Gathering profile. Set-first browsing (the Sets tab is the browse
 * tab), one catalog card per printing (set + collector number), the Oracle id
 * grouping the printings of one card, images from Scryfall's CDN.
 */
import { loadCatalog, type CatalogIndex } from '@/data/catalog';
import { normalizeText } from '@/data/normalize';
import { cardImageUrl, type CatalogCard, type CatalogSet } from '@/data/types';
import { BinderIcon } from '@/ui/icons';
import { href } from '@/ui/router';
import { MTG_DECK_RULES, MTG_RULE_SETS } from '../deck-rules';
import type { Fact, GameProfile, QuickGroup } from '../types';
import { ManaIcon, ManaWheelIcon } from './icons';
import { mtgPrintingTell } from './look-alikes';
import { createMtgMatcher } from './match';
import { isListSet, LIST_MARK, listOriginal, listReprint, listTwin, mtgSetNote } from './the-list';

/** "Ixalan 91", linking to that printing's page. */
function printingLink(card: CatalogCard, index: CatalogIndex) {
  return (
    <a className="text-link" href={href(`/card/${card.id}`)}>
      {index.setsById.get(card.set)?.name ?? card.set.toUpperCase()} {card.num}
    </a>
  );
}

/** What a card page says about The List: on a List printing, and on the printing it reprints (./the-list.ts). */
function listFact(card: CatalogCard, set: CatalogSet, index: CatalogIndex): Fact | undefined {
  if (isListSet(card.set)) {
    const original = listOriginal(card, index);
    return {
      label: 'Reprint',
      value: (
        <span data-list-note>
          From {set.name}
          {original && <>: a reprint of {printingLink(original, index)}</>}. It looks like the original printing and has {LIST_MARK}.
        </span>
      ),
    };
  }
  const reprint = listReprint(card, index);
  if (!reprint) return undefined;
  return {
    label: 'The List',
    value: (
      <span data-list-note>
        Reprinted on The List. A copy with {LIST_MARK} is{' '}
        <a className="text-link" href={href(`/card/${reprint.id}`)}>
          that printing
        </a>
        .
      </span>
    ),
  };
}

function facts(card: CatalogCard, set: CatalogSet, index: CatalogIndex): Fact[] {
  const out: Fact[] = [];
  if (card.kind) out.push({ label: 'Kind', value: `${card.kind} (not a deck card)` });
  if (card.sub) out.push({ label: 'Type', value: card.sub });
  if (card.cost) out.push({ label: 'Mana cost', value: <span className="mono">{card.cost}</span> });
  if (card.mv !== undefined) out.push({ label: 'Mana value', value: String(card.mv) });
  if (card.types?.length) {
    out.push({
      label: card.types.length > 1 ? 'Colors' : 'Color',
      value: (
        <span className="type-icon-label">
          {card.types.map((t) => (
            <ManaIcon key={t} type={t} size={20} />
          ))}{' '}
          {card.types.join(', ')}
        </span>
      ),
    });
  }
  if (card.pow !== undefined || card.tou !== undefined) out.push({ label: 'Power / Toughness', value: `${card.pow ?? '?'} / ${card.tou ?? '?'}` });
  if (card.loy !== undefined) out.push({ label: 'Loyalty', value: card.loy });
  if (card.dfn !== undefined) out.push({ label: 'Defense', value: card.dfn });
  if (card.rarity) out.push({ label: 'Rarity', value: card.rarity });
  if (card.artist) out.push({ label: 'Artist', value: card.artist });
  const printing = [card.big && 'Oversized', card.memo && 'Commemorative (not tournament legal)', card.lang].filter(Boolean).join(', ');
  if (printing) out.push({ label: 'Printing', value: printing });
  const printings = (index.cardsByName.get(normalizeText(card.name)) ?? []).filter((c) => c.oid === card.oid).length || 1;
  out.push({ label: 'Printings', value: String(printings) });
  // The early core sets print nothing that names them: say what to look at.
  const tell = mtgPrintingTell(card);
  if (tell) out.push({ label: 'Told apart by', value: <span data-printing-tell>{tell}.</span> });
  const list = listFact(card, set, index);
  if (list) out.push(list);
  return out;
}

/** Oracle cards whose name matches the query, each linking to its newest printing. */
function quickGroups(index: CatalogIndex, query: string): QuickGroup[] {
  const q = normalizeText(query);
  if (q.length < 2 || /^\d+$/.test(q)) return [];
  const starts: QuickGroup[] = [];
  const contains: QuickGroup[] = [];
  for (const [name, cards] of index.cardsByName) {
    const hit = name.startsWith(q) ? starts : name.includes(q) ? contains : null;
    if (!hit || contains.length >= 8) continue;
    // The group's first card is a game card where the name has one (src/data/catalog.ts); its printings are counted, not a namesake token's.
    const newest = cards[0];
    const n = cards.filter((c) => c.oid === newest.oid).length;
    hit.push({
      key: newest.oid ?? name,
      name: newest.name,
      sub: `${newest.kind ? `${newest.kind} · ` : ''}${n} ${n === 1 ? 'printing' : 'printings'}`,
      href: `/card/${newest.id}`,
      img: cardImageUrl(newest, '', 'low'),
    });
    if (starts.length >= 8) break;
  }
  return [...starts, ...contains].slice(0, 8);
}

export const mtg: GameProfile = {
  id: 'mtg',
  name: 'Magic: The Gathering',
  short: 'Magic',
  Icon: ManaWheelIcon,
  load: () => loadCatalog('mtg'),
  cardMm: { w: 63, h: 88 },
  // No Pokédex or archetypes: the sets are the way in, so the first tab is Sets (App.tsx drops the duplicate tab).
  browse: { path: '/sets', label: 'Sets', Icon: BinderIcon },
  // "Other" holds what is not a deck card type: tokens, emblems, art cards, Vanguard, planes, schemes, inserts.
  categories: ['Creature', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Planeswalker', 'Battle', 'Land', 'Other'],
  typeLabel: 'Color',
  TypeIcon: ManaIcon,
  seriesLabel: 'Year',
  groupLabel: 'distinct cards',
  facts,
  setNote: mtgSetNote,
  printingTell: mtgPrintingTell,
  scanTwin: listTwin,
  quickGroups,
  text: {
    searchPlaceholder: 'Lightning Bolt, Goblin, LEA 161…',
    searchSubtitle: 'Cards, tokens, types, sets, set codes, collector numbers or artists',
    searchEmptyHint: 'Try a shorter name, a set code like BLB, or a set code and collector number like LEA 161.',
    searchFindHint: 'Search by card name, type line, set, set code, collector number or artist.',
    scanIntro:
      'Point the camera at one card. Live reads only the name and the small print at the bottom. Snap a photo does more: it also compares the set symbol, the border and the wording, which is what tells the printings of an older card apart.',
    scanHint: 'Hold one card inside the frame. The name at the top-left and the small print at the bottom (set code and number, or the artist and copyright line on older cards) must be sharp.',
    scanPhotoHint: 'Fill the frame with one card, keep it flat and well lit, and make sure the name and the small print at the bottom are sharp.',
    tourWelcome:
      'A binder for your Magic: The Gathering collection, printing by printing. This quick tour shows the four tabs; skip it any time and restart it from Settings, where you can also switch to Pokémon or Yu-Gi-Oh!.',
    tourBrowseTitle: 'Sets',
    tourBrowse:
      'Your binders: every set by year with a completion bar. Inside a set, turn on Quick add and each tap on a card adds one copy.',
    tourSearch:
      'Find any printing by name, type line, set, set code, collector number like LEA 161, or artist. Filters narrow by owned, card type, color, rarity and year.',
    tourScan: 'Point the camera at a card: the name, set code and collector number identify it, and on older cards the set symbol, the copyright year and the border. Say which sets you are scanning and it looks there first.',
    credits:
      'Built from Scryfall bulk data. Card images and set symbol drawings from Scryfall; card images, set symbols and data © Wizards of the Coast. CardCodex is not produced by or endorsed by Scryfall.',
    disclaimer:
      'CardCodex is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.',
  },
  deckRules: MTG_DECK_RULES,
  deckRuleSets: MTG_RULE_SETS,
  scanSets: {
    why: 'Optional. The scanner looks in the sets you choose first, and still finds a card from any other. It helps most with the early core sets, which print no set symbol.',
    first: ['lea', 'leb', '2ed', '3ed', '4ed', '5ed'],
    firstLabel: 'No set symbol on the card',
  },
  createMatcher: (index) => createMtgMatcher(index.catalog),
};
