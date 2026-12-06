/**
 * Card values in the app: the day's price file of the active game (src/prices/format.ts), downloaded
 * from the repository's `prices` branch, kept on the device and read by the pages.
 *
 * Values are off until turned on in Settings ("Show estimated values"). The app asks nobody but that
 * one static file for prices, at most every few hours and only while the setting is on; while it is
 * off no page shows a value and no price file is kept (src/main.tsx forgets one left by an earlier version). The file last downloaded stays in IndexedDB (the `kv` table), so values
 * show offline with the date they are from. A failed download changes nothing: the stored file stays.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useCatalog } from '@/app/context';
import { useSettings } from '@/app/settings';
import { gameOfId, MTG_ID_PREFIX, YGO_ID_PREFIX, type GameId } from '@/games/ids';
import { basePrice, finishPrices, ownedValue, parsePriceFile, type FinishPrice, type PriceFile } from '@/prices/format';
import { db, type CollectionEntry } from './db';

/** Where the price files are published (.github/workflows/prices.yml). */
export const PRICES_BASE = 'https://raw.githubusercontent.com/Dood345/CardCodex/prices';

/** The source refreshes once a day; a stored file this old is asked for again. */
export const PRICES_REFRESH_MS = 6 * 3600 * 1000;
/** After a failed download, wait this long before the next try. */
export const PRICES_RETRY_MS = 15 * 60 * 1000;

const ID_PREFIX: Record<GameId, string> = { pokemon: '', ygo: YGO_ID_PREFIX, mtg: MTG_ID_PREFIX };

/** The price file's key of a card: its id without the game's prefix. */
export function priceKey(game: GameId, cardId: string): string {
  const prefix = ID_PREFIX[game];
  return prefix && cardId.startsWith(prefix) ? cardId.slice(prefix.length) : cardId;
}

export interface StoredPrices {
  file: PriceFile;
  /** When this device downloaded it (ms since epoch). */
  fetchedAt: number;
}

export type PriceStatus = 'idle' | 'loading' | 'error';

export interface PriceState {
  stored: StoredPrices | null;
  status: PriceStatus;
  /** When the last download failed (ms since epoch), 0 when it did not. */
  failedAt: number;
  /** Whether the stored file has been read from the device yet. */
  ready: boolean;
}

const EMPTY: PriceState = { stored: null, status: 'idle', failedAt: 0, ready: false };
const states = new Map<GameId, PriceState>();
const listeners = new Set<() => void>();
const hydrating = new Map<GameId, Promise<void>>();
const downloading = new Map<GameId, Promise<boolean>>();

const stateOf = (game: GameId): PriceState => states.get(game) ?? EMPTY;

function setState(game: GameId, patch: Partial<PriceState>): void {
  states.set(game, { ...stateOf(game), ...patch });
  for (const l of listeners) l();
}

const kvKey = (game: GameId): string => `prices:${game}`;

/** Read the stored file of a game into memory, once. */
function hydrate(game: GameId): Promise<void> {
  let p = hydrating.get(game);
  if (!p) {
    p = db.kv
      .get(kvKey(game))
      .then((row) => {
        const value = row?.value as Partial<StoredPrices> | undefined;
        const file = parsePriceFile(value?.file, game);
        // A file put there meanwhile (a download that finished first) is newer than the stored one.
        if (file && !stateOf(game).stored) setState(game, { stored: { file, fetchedAt: Number(value?.fetchedAt) || 0 } });
      })
      .catch(() => undefined)
      .then(() => setState(game, { ready: true }));
    hydrating.set(game, p);
  }
  return p;
}

/** Whether a download is due: nothing stored, or the stored file is old, and the last failure is not recent. */
export function pricesDue(state: Pick<PriceState, 'stored' | 'failedAt'>, now: number): boolean {
  if (state.failedAt && now - state.failedAt < PRICES_RETRY_MS) return false;
  return !state.stored || now - state.stored.fetchedAt >= PRICES_REFRESH_MS;
}

/** Keep a downloaded (or, in tests, a made-up) price file as the game's current one. */
export async function storePrices(game: GameId, file: PriceFile, fetchedAt = Date.now()): Promise<void> {
  const stored: StoredPrices = { file, fetchedAt };
  setState(game, { stored, status: 'idle', failedAt: 0, ready: true });
  await db.kv.put({ key: kvKey(game), value: stored, at: fetchedAt }).catch(() => undefined);
}

/** Download the game's price file now. Resolves true when a usable file arrived. */
export function downloadPrices(game: GameId): Promise<boolean> {
  let p = downloading.get(game);
  if (!p) {
    setState(game, { status: 'loading' });
    p = (async () => {
      try {
        // `no-cache`: a conditional request, so an unchanged file costs a 304 and not a megabyte.
        const res = await fetch(`${PRICES_BASE}/${game}.json`, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const file = parsePriceFile(await res.json(), game);
        if (!file) throw new Error('not a price file this app understands');
        await storePrices(game, file);
        return true;
      } catch {
        setState(game, { status: 'error', failedAt: Date.now() });
        return false;
      } finally {
        downloading.delete(game);
      }
    })();
    downloading.set(game, p);
  }
  return p;
}

/** Read what is stored and, when a download is due, start one. */
export async function refreshPrices(game: GameId): Promise<void> {
  await hydrate(game);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (pricesDue(stateOf(game), Date.now())) await downloadPrices(game);
}

/** Forget the stored price files of every game (Settings: values turned off). */
export async function clearPrices(): Promise<void> {
  for (const game of [...states.keys()]) setState(game, { stored: null, status: 'idle', failedAt: 0 });
  await db.kv.where('key').startsWith('prices:').delete().catch(() => undefined);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The price state of a game (Settings shows its date and status). */
export function usePriceState(game: GameId): PriceState {
  return useSyncExternalStore(
    subscribe,
    () => stateOf(game),
    () => EMPTY,
  );
}

/** What the pages read: the prices of the active game's cards. */
export interface Prices {
  game: GameId;
  /** When the source last refreshed the prices (ISO). */
  asOf: string;
  source: string;
  /** Every finish of a card with its price; empty when it has none. */
  of(cardId: string): FinishPrice[];
  /** What one copy of unknown finish is counted at, in cents. */
  each(cardId: string): number | undefined;
  /** What the owned copies of an entry are estimated at, in cents. */
  owned(entry: CollectionEntry | undefined): number | undefined;
}

export function pricesOf(game: GameId, file: PriceFile): Prices {
  // The collection holds every game's cards: another game's card has no price here, whatever its id looks like.
  const of = (cardId: string) => (gameOfId(cardId) === game ? finishPrices(file, priceKey(game, cardId)) : []);
  return {
    game,
    asOf: file.asOf,
    source: file.source,
    of,
    each: (cardId) => basePrice(of(cardId))?.cents,
    owned: (entry) => (entry ? ownedValue(of(entry.cardId), entry) : undefined),
  };
}

/**
 * The active game's prices, or null while there are none (values turned off, nothing downloaded yet).
 * Mounting it anywhere keeps the stored file fresh.
 */
export function usePrices(): Prices | null {
  const game = useCatalog().game;
  const [settings] = useSettings();
  const state = usePriceState(game);
  const on = settings.cardValues;
  useEffect(() => {
    if (on) void refreshPrices(game);
  }, [game, on]);
  const file = on ? state.stored?.file : undefined;
  return useMemo(() => (file ? pricesOf(game, file) : null), [game, file]);
}

/** "4 Dec 2026" for the date a price is from. */
export function formatAsOf(asOf: string): string {
  const d = new Date(asOf);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * The sum of what the owned copies are estimated at, and how many of the owned cards have a price.
 * Only the cards of the prices' own game count: the collection holds the other games' cards too.
 */
export function collectionValue(prices: Prices, entries: Iterable<CollectionEntry | undefined>): { cents: number; priced: number; owned: number } {
  let cents = 0;
  let priced = 0;
  let owned = 0;
  for (const e of entries) {
    if (!e || e.qty <= 0 || gameOfId(e.cardId) !== prices.game) continue;
    owned++;
    const v = prices.owned(e);
    if (v === undefined) continue;
    cents += v;
    priced++;
  }
  return { cents, priced, owned };
}
