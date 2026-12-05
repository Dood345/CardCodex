/**
 * The price file: one per game, built once a day by scripts/build-prices.mjs and published from the
 * repository's `prices` branch (.github/workflows/prices.yml). The app downloads it (src/data/prices.ts)
 * and never asks a marketplace anything itself.
 *
 * A price is an estimate of what one near-mint copy sells for: TCGplayer's "market price" (an average of
 * recent sales) in US cents. A card has one price per way it was printed (a "finish": normal, holofoil,
 * reverse holofoil, foil, a rarity, a first edition), listed under a label from the file's own table.
 *
 * No runtime imports: the build script loads this file through Node's type stripping.
 */

/** Which of the collection's variant counters a finish belongs to: normal, holo (any foil) or reverse holo. */
export type PriceClass = 'n' | 'h' | 'r';

/** [name shown to the user, class] */
export type PriceLabel = [string, PriceClass];

export interface PriceFile {
  /** Schema version; the app ignores a file it does not understand. */
  version: number;
  game: string;
  /** When this file was built (ISO). */
  builtAt: string;
  /** When the source last refreshed its prices (ISO): the date shown beside a value. */
  asOf: string;
  currency: 'USD';
  /** Where the numbers come from, for the credits line. */
  source: string;
  labels: PriceLabel[];
  /**
   * Card id without the game's prefix ("sv01-001", "LOB-EN001", "lea-161") → label index and cents,
   * alternating: `[0, 30, 2, 43]` is 30 cents under label 0 and 43 cents under label 2.
   */
  cards: Record<string, number[]>;
}

export const PRICE_FILE_VERSION = 1;

/** A price of one finish, read out of a card's row. */
export interface FinishPrice {
  label: string;
  cls: PriceClass;
  cents: number;
}

/** Validates a parsed price file; null for anything the app cannot use. */
export function parsePriceFile(json: unknown, game?: string): PriceFile | null {
  if (!json || typeof json !== 'object') return null;
  const f = json as Partial<PriceFile>;
  if (f.version !== PRICE_FILE_VERSION || typeof f.game !== 'string' || (game && f.game !== game)) return null;
  if (typeof f.builtAt !== 'string' || typeof f.asOf !== 'string' || Number.isNaN(Date.parse(f.asOf))) return null;
  if (f.currency !== 'USD' || typeof f.source !== 'string') return null;
  if (!Array.isArray(f.labels) || !f.cards || typeof f.cards !== 'object' || Array.isArray(f.cards)) return null;
  for (const l of f.labels) {
    if (!Array.isArray(l) || typeof l[0] !== 'string' || (l[1] !== 'n' && l[1] !== 'h' && l[1] !== 'r')) return null;
  }
  return f as PriceFile;
}

/** The finishes of one card with their prices, in the file's order; empty when the card has none. */
export function finishPrices(file: Pick<PriceFile, 'labels' | 'cards'>, key: string): FinishPrice[] {
  const row = Object.hasOwn(file.cards, key) ? file.cards[key] : undefined;
  if (!Array.isArray(row)) return [];
  const out: FinishPrice[] = [];
  for (let i = 0; i + 1 < row.length; i += 2) {
    const label = file.labels[row[i]];
    const cents = row[i + 1];
    if (!label || typeof cents !== 'number' || !(cents > 0)) continue;
    out.push({ label: label[0], cls: label[1], cents });
  }
  return out;
}

/**
 * The price a copy is counted at when nothing says which finish it is: the first one listed. The build
 * lists the plain finish first (the normal printing before the holofoil and the reverse holo, an
 * unlimited printing before a first edition, nonfoil before foil, the cheapest Yu-Gi-Oh! rarity first)
 * and a card's other versions after it, so the estimate is on the low side on purpose: counting every
 * copy as the dearest finish would flatter the collection.
 */
export function basePrice(prices: FinishPrice[]): FinishPrice | undefined {
  return prices[0];
}

/** The price of a copy recorded under a variant counter: the first listed finish of that kind, else the base price. */
export function variantPrice(prices: FinishPrice[], variant: string): FinishPrice | undefined {
  const cls: PriceClass | undefined = variant === 'normal' ? 'n' : variant === 'holo' ? 'h' : variant === 'reverse' ? 'r' : undefined;
  return (cls && prices.find((p) => p.cls === cls)) || basePrice(prices);
}

/**
 * What the owned copies of a card are estimated at, in cents; undefined when the card has no price.
 * Copies broken down by variant are each counted at that finish's price.
 */
export function ownedValue(prices: FinishPrice[], entry: { qty: number; variants?: Partial<Record<string, number>> } | undefined): number | undefined {
  if (!entry || entry.qty <= 0) return undefined;
  const base = basePrice(prices);
  if (!base) return undefined;
  if (!entry.variants) return entry.qty * base.cents;
  let cents = 0;
  for (const [variant, n] of Object.entries(entry.variants)) {
    if (!n || n <= 0) continue;
    cents += n * (variantPrice(prices, variant)?.cents ?? base.cents);
  }
  return cents;
}

/** "$0.30", "$1,204.50"; whole dollars from $100 up when `compact` ("$239", "$1,205"), for a tile or a header. */
export function formatCents(cents: number, compact = false): string {
  const dollars = cents / 100;
  const whole = compact && dollars >= 100;
  return `$${dollars.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
}
