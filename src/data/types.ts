/**
 * Catalog schema shared by the build scripts, the app, and the scanner.
 *
 * Catalogs are prebuilt, offline snapshots that ship as static JSON in
 * public/data/: every English Pokémon TCG card (source: TCGdex) plus the
 * National Pokédex species list (source: PokéAPI), and every Yu-Gi-Oh! TCG
 * printing (source: YGOPRODeck, see src/games/ygo/catalog.ts), and every
 * paper Magic: The Gathering printing (source: Scryfall, see
 * src/games/mtg/catalog.ts). One shape serves every game; game-specific
 * fields are optional.
 *
 * Field names are deliberately short: the card lists have 20–40k entries.
 */
import type { GameId } from '@/games/ids';

export type CardCategory =
  // Pokémon TCG
  | 'Pokemon'
  | 'Trainer'
  | 'Energy'
  // Yu-Gi-Oh! TCG
  | 'Monster'
  | 'Spell'
  | 'Trap'
  | 'Skill'
  | 'Token'
  // Magic: The Gathering
  | 'Creature'
  | 'Instant'
  | 'Sorcery'
  | 'Artifact'
  | 'Enchantment'
  | 'Planeswalker'
  | 'Battle'
  | 'Land'
  | 'Other';

export interface CatalogSet {
  /** Set id: TCGdex id ("sv01"), the Yu-Gi-Oh! code slug ("lob") or the lowercase Magic set code ("lea"). Unique within a game. */
  id: string;
  /** Display name, e.g. "Scarlet & Violet". */
  name: string;
  /** Series id, e.g. "sv" (also the first path segment of TCGdex image URLs), or the release year for Yu-Gi-Oh!. */
  series: string;
  /** Series display name, e.g. "Scarlet & Violet" / "2002". */
  seriesName: string;
  /** ISO date "YYYY-MM-DD", or "" when unknown. */
  releaseDate: string;
  /** Printed card count: the denominator on the card ("123/198" → 198). 0 when the game has no such numbering. */
  official: number;
  /** Total cards in the set including secret rares. */
  total: number;
  /** Set abbreviation printed on the cards ("SVI", "LOB"), or "". */
  abbr: string;
  /** True when TCGdex has a logo for the set. A copy ships with the app at `data/set-logos/set-${id}.webp`. */
  logo?: boolean;
  /**
   * Pokémon: the set has a symbol at TCGdex, as `symbol.webp` (true) or only as `symbol.png` ('png'). A copy
   * ships with the app at `data/set-symbols/set-${id}.webp|png` (scripts/build-set-icons.mjs).
   */
  symbol?: boolean | 'png';
  /**
   * Magic: the set's symbol as Scryfall draws it, a file shipped with the app at
   * `data/mtg/set-icons/set-${icon}.svg` (scripts/build-set-icons.mjs). Many sets share one: the promo star, a
   * main set's symbol on its tokens and promos. Absent where Scryfall has only its blank stand-in.
   */
  icon?: string;
  /**
   * Yu-Gi-Oh!: YGOPRODeck has a picture of the product (the pack, box or tin). A small copy ships with the
   * app at `data/ygo/set-art/set-${abbr}.webp` (scripts/build-set-icons.mjs).
   */
  art?: boolean;
}

export interface CatalogCard {
  /** Globally unique id: TCGdex "sv01-1" for Pokémon, "ygo:LOB-EN001" for Yu-Gi-Oh!, "mtg:lea-161" for Magic (see src/games/ids.ts). */
  id: string;
  /** Set id (CatalogSet.id). */
  set: string;
  /** Number as printed: "1", "TG01", "SV001" (Pokémon), the full set code "LOB-EN001" (Yu-Gi-Oh!) or the collector number "161", "12a", "★7" (Magic). */
  num: string;
  /** Card name as printed, e.g. "Pikachu ex", "Blue-Eyes White Dragon". */
  name: string;
  cat: CardCategory;
  /** TCG energy types ["Lightning"], the monster attribute ["DARK"] for Yu-Gi-Oh!, or the colors ["Blue", "Red"] / ["Colorless"] for Magic. */
  types?: string[];
  /** Rarity string as given by the source, e.g. "Common", "Double Rare", "Ultra Rare / Ultimate Rare". */
  rarity?: string;
  /**
   * Foil finishes (Pokémon, from TCGdex's `variants`): 1 when every copy has foil (a holo or reverse
   * printing and no normal one), 2 when the card was printed both plain and holo. Absent otherwise.
   * See src/games/foil.ts for what is shown as shiny.
   */
  foil?: 1 | 2;
  /**
   * Image flag (Pokémon). When true the image lives at the predictable TCGdex
   * path `${ASSETS}/${series}/${set}/${num}/{low|high}.webp` (see cardImageUrl).
   * When a string, it is a full base URL that must be used instead: a TCGdex
   * path under another set (the Shiny Vault and gallery subsets), or, for a
   * card TCGdex has no picture of, the card's picture at Scrydex
   * (`https://images.scrydex.com/pokemon/<their id>`, see SCRYDEX_IMAGES).
   * Absent when neither source has an image for the card.
   */
  img?: true | string;

  /* ---- Pokémon TCG ---- */
  /** National Pokédex ids featured on the card (Pokémon cards only). */
  dex?: number[];
  hp?: number;
  /** "Basic" | "Stage1" | "Stage2" | "VMAX" | ... as given by TCGdex. */
  stage?: string;

  /* ---- Yu-Gi-Oh! TCG (one CatalogCard per printing) ---- */
  /** Passcode: the 8-digit number printed bottom-left; names the card across printings and its image. */
  pc?: number;
  /** Passcodes of alternate artworks of the same card. */
  alt?: number[];
  /** Monster type ("Dragon") or Spell/Trap subtype ("Quick-Play"). */
  race?: string;
  /** Level, Rank or Link rating (see `frame`). */
  lv?: number;
  atk?: number;
  def?: number;
  /** Archetype ("Blue-Eyes"). */
  arc?: string;
  /** Frame type: "normal" | "effect" | "fusion" | "synchro" | "xyz" | "link" | "ritual" | "*_pendulum" | "spell" | "trap" | "token" | "skill". */
  frame?: string;
  /** Full type string, e.g. "Flip Tuner Effect Monster", or the Magic type line "Legendary Creature — Goblin". */
  sub?: string;

  /* ---- Magic: The Gathering (one CatalogCard per printing) ---- */
  /** Scryfall card id of this printing: names its image (see cardImageUrl). */
  sid?: string;
  /** Scryfall Oracle id: names the card across printings, as `pc` does for Yu-Gi-Oh!. */
  oid?: string;
  /** Mana value. */
  mv?: number;
  /** Mana cost in brace notation, "{2}{U}{U}". */
  cost?: string;
  /** Power and toughness as printed ("3", "*", "1+*"). */
  pow?: string;
  tou?: string;
  /** Planeswalker loyalty. */
  loy?: string;
  /** Battle defense. */
  dfn?: string;
  /** Illustrator of this printing. */
  artist?: string;
  /** What the card is when it is not a card a deck is built from: "Token", "Emblem", "Art card", "Vanguard", "Plane", "Scheme", "Insert"… Its `cat` is "Other". */
  kind?: string;
  /** An oversized printing (Vanguard, planes, schemes, oversized commanders): it cannot go in a deck. */
  big?: true;
  /** A printing from a commemorative set (World Championship decks, Collectors' Edition, 30th Anniversary Edition): not tournament legal. */
  memo?: true;
  /** Language of a printing that is not English ("Japanese"). The name stays the English one. */
  lang?: string;
  /** The source has no picture of this printing: the app draws its placeholder instead of asking for one. */
  noimg?: true;
}

export interface Species {
  /** National Pokédex number, 1..1025. */
  id: number;
  /** English name, e.g. "Mr. Mime", "Farfetch'd", "Nidoran♀". */
  name: string;
  /** Generation 1..9. */
  gen: number;
  /** Game types of the default form, lowercase, e.g. ["grass","poison"]. */
  types: string[];
}

export interface Catalog {
  /** Schema version. Bump when field semantics change. */
  version: number;
  /** ISO timestamp of the build. */
  builtAt: string;
  /** Which game this catalog describes. Absent in the original Pokémon file. */
  game?: GameId;
  sets: CatalogSet[];
  cards: CatalogCard[];
}

export interface SpeciesFile {
  version: number;
  builtAt: string;
  species: Species[];
}

/** Base of per-language TCGdex assets (card images, set logos). */
export const TCGDEX_ASSETS = 'https://assets.tcgdex.net/en';
/** PokéAPI sprite repository. */
export const POKEAPI_SPRITES =
  'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';
/**
 * YGOPRODeck card images: `${base}/cards_small/${passcode}.jpg` (~168×245) and
 * `${base}/cards/${passcode}.jpg` (~813×1185). Their guide forbids hotlinking:
 * the app fetches each image once and keeps it on the device
 * (src/data/imageCache.ts). Settings can point at a self-hosted mirror.
 */
export const YGOPRODECK_IMAGES = 'https://images.ygoprodeck.com/images';

let ygoImageBase = YGOPRODECK_IMAGES;

/** Set the Yu-Gi-Oh! image base URL (empty/undefined = YGOPRODeck). */
export function configureYgoImages(base?: string): void {
  const b = (base ?? '').trim().replace(/\/+$/, '');
  ygoImageBase = b || YGOPRODECK_IMAGES;
}

export function ygoImageUrl(passcode: number, quality: ImageQuality = 'low'): string {
  return `${ygoImageBase}/${quality === 'high' ? 'cards' : 'cards_small'}/${passcode}.jpg`;
}

/**
 * Scryfall card images: `${base}/<format>/front/<id[0]>/<id[1]>/<id>.webp`, where
 * the format "grid" is 488×680 (tiles) and "display" 672×936 (the card page).
 * Scryfall allows apps to show its images, served from its CDN with a long
 * cache lifetime, and asks for credit (Settings → Catalog, README).
 */
export const SCRYFALL_IMAGES = 'https://cards.scryfall.io';

export function scryfallImageUrl(scryfallId: string, quality: ImageQuality = 'low'): string {
  return `${SCRYFALL_IMAGES}/${quality === 'high' ? 'display' : 'grid'}/front/${scryfallId[0]}/${scryfallId[1]}/${scryfallId}.webp`;
}

/**
 * Scrydex card images, for the Pokémon cards TCGdex has no picture of:
 * `${base}/pokemon/<id>/small` (245 px wide, the tile size) and `/large`. Used
 * with Scrydex's written permission (docs/scrydex-permission.md), which covers
 * loading them from this host with local caching: the app fetches each once
 * and keeps it on the device (src/data/imageCache.ts). The ids are Scrydex's
 * own (`me6-48`, `mcd21-3`), so the catalog stores the whole base URL in `img`
 * (scripts/scrydex-images.mjs) and nothing here derives one.
 */
export const SCRYDEX_IMAGES = 'https://images.scrydex.com';

/** Whether an image URL (or a catalog `img` base) points at Scrydex. */
export function isScrydexImage(url: unknown): url is string {
  return typeof url === 'string' && url.startsWith(`${SCRYDEX_IMAGES}/`);
}

export type ImageQuality = 'low' | 'high';

/** URL of a card's image, or undefined when the catalog has none. */
export function cardImageUrl(
  card: Pick<CatalogCard, 'img' | 'set' | 'num' | 'pc' | 'sid' | 'noimg'>,
  series: string,
  quality: ImageQuality = 'low',
): string | undefined {
  if (card.pc !== undefined) return ygoImageUrl(card.pc, quality);
  if (card.sid) return card.noimg ? undefined : scryfallImageUrl(card.sid, quality);
  if (!card.img) return undefined;
  if (isScrydexImage(card.img)) return `${card.img}/${quality === 'high' ? 'large' : 'small'}`;
  const base = card.img === true ? `${TCGDEX_ASSETS}/${series}/${card.set}/${card.num}` : card.img;
  return `${base}/${quality}.webp`;
}

/** Small pixel sprite (96px) used as the Pokédex icon. */
export function speciesSpriteUrl(id: number): string {
  return `${POKEAPI_SPRITES}/${id}.png`;
}

/** Large official artwork used on the species page. */
export function speciesArtworkUrl(id: number): string {
  return `${POKEAPI_SPRITES}/other/official-artwork/${id}.png`;
}

export function setLogoUrl(set: CatalogSet): string | undefined {
  return set.logo ? shipped(`set-logos/set-${set.id}.webp`) : undefined;
}

/**
 * The set pictures of all three games ship with the app (scripts/build-set-icons.mjs), under the app's
 * base: the Sets list shows them at once and without a connection, and asks no other site for them.
 * Every file is named "set-…": Conflux's Magic symbol is "con", a file name Windows cannot hold.
 */
const shipped = (path: string): string => `${import.meta.env.BASE_URL.replace(/\/$/, '')}/data/${path}`;

/** The Pokémon set symbol, a copy of TCGdex's file. */
export function setSymbolUrl(set: CatalogSet): string | undefined {
  return set.symbol ? shipped(`set-symbols/set-${set.id}.${set.symbol === 'png' ? 'png' : 'webp'}`) : undefined;
}

/** The Magic set symbol, as Scryfall draws it. */
export function setIconUrl(set: CatalogSet): string | undefined {
  return set.icon ? shipped(`mtg/set-icons/set-${set.icon}.svg`) : undefined;
}

/** The picture of a Yu-Gi-Oh! product, a small copy of YGOPRODeck's (their guide asks that pictures be downloaded and kept, not linked to). */
export function setArtUrl(set: CatalogSet): string | undefined {
  return set.art && set.abbr ? shipped(`ygo/set-art/set-${set.abbr}.webp`) : undefined;
}

/** The small picture that stands for a set in lists: its symbol (Pokémon) or its product picture (Yu-Gi-Oh!). Magic's is `setIconUrl`. */
export function setBadgeUrl(set: CatalogSet): string | undefined {
  return setSymbolUrl(set) ?? setArtUrl(set);
}
