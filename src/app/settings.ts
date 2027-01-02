/**
 * Per-device preferences in localStorage (active game, theme, grid density,
 * scanner engine). Wrapped in try/catch: storage can be unavailable in
 * private windows and the app must still render.
 */
import { useCallback, useEffect, useState } from 'react';
import { isGameId, type GameId } from '@/games/ids';
import { applyAppearance, DEFAULT_ACCENT, isAccentId, type AccentId } from './themes';

export type Theme = 'system' | 'dark' | 'light';
export type TileSize = 'small' | 'medium' | 'large';

export interface Settings {
  /** Which card game the app shows. The collection keeps every game's cards. */
  game: GameId;
  theme: Theme;
  /** The accent colour (src/app/themes.ts, ACCENTS). */
  accent: AccentId;
  /** In the dark theme, a true black background instead of the dark grey one (OLED screens). */
  trueBlack: boolean;
  tileSize: TileSize;
  /** Dim cards you don't own in set binders. */
  dimMissing: boolean;
  /**
   * An owned copy counts for one deck only: a deck sees what older decks left over (src/data/decks.ts,
   * `claimsBefore`). Off, every deck counts every owned copy, as if cards moved between decks.
   */
  reserveDeckCopies: boolean;
  /** Prefer the on-device ML Kit engine on Android when available. */
  scanEngine: 'auto' | 'tesseract';
  /** Scanner mode the Scan tab opens in. */
  scanMode: 'cards' | 'page';
  /** Single-card mode: 'snap' takes one photo and lists the matches; 'live' reads cards as they are held up. */
  cardMode: 'snap' | 'live';
  /** Per game, the sets the user is scanning cards from (src/pages/scan/SetPicker.tsx); none for any. */
  scanSets: Partial<Record<GameId, readonly string[]>>;
  /** Binder page layout id (see PAGE_LAYOUTS in src/scanner/page.ts). */
  pageLayout: string;
  /**
   * Where the page guide sat the last time a page was scanned, per layout id,
   * as fractions of the visible camera view. The next scan starts from it, so
   * a binder photographed from the same spot needs no lining up.
   */
  pageFrames: Record<string, { x: number; y: number; w: number; h: number }>;
  /** Binder-page mode presses the shutter by itself once the grid holds steady (src/scanner/autocapture.ts). */
  autoCapture: boolean;
  /** The guided tour was completed or skipped. */
  tourDone: boolean;
  /** Self-hosted mirror of the YGOPRODeck image folders ("" = YGOPRODeck itself). */
  ygoImageBase: string;
  /**
   * Show estimated card values, from the price file the app downloads once a day (src/data/prices.ts).
   * Off until the user turns it on in Settings: while it is off the app shows no value anywhere and
   * downloads and keeps no price file. (2.2.0 to 2.2.2 had this on by default under the name
   * `showPrices`; that stored value is not read, so those installs are off too until asked.)
   */
  cardValues: boolean;
  /**
   * Animations and effects: the transition between pages, the tilt and shine on a card's page, the
   * digital confetti when a card is added. They are also off while the device asks for reduced motion
   * (`effectsOn`).
   */
  motion: boolean;
}

const KEY = 'cardcodex.settings';
const DEFAULTS: Settings = {
  game: 'pokemon',
  theme: 'system',
  accent: DEFAULT_ACCENT,
  trueBlack: false,
  tileSize: 'medium',
  dimMissing: true,
  reserveDeckCopies: true,
  scanEngine: 'auto',
  scanMode: 'cards',
  cardMode: 'snap',
  scanSets: {},
  pageLayout: '3x3',
  pageFrames: {},
  autoCapture: true,
  tourDone: false,
  ygoImageBase: '',
  cardValues: false,
  motion: true,
};

function read(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const s = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
    if (!isGameId(s.game)) s.game = DEFAULTS.game;
    if (!isAccentId(s.accent)) s.accent = DEFAULTS.accent;
    return s;
  } catch {
    return DEFAULTS;
  }
}

function write(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

const listeners = new Set<() => void>();
let current = read();

export function getSettings(): Settings {
  return current;
}

export function updateSettings(patch: Partial<Settings>): void {
  current = { ...current, ...patch };
  write(current);
  applyTheme();
  for (const l of listeners) l();
}

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const [state, setState] = useState(current);
  useEffect(() => {
    const l = () => setState(current);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  const update = useCallback((patch: Partial<Settings>) => updateSettings(patch), []);
  return [state, update];
}

const reducedMotion = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Whether the app animates: the setting is on and the device does not ask for reduced motion. */
export function effectsOn(): boolean {
  return current.motion && !reducedMotion();
}

/** Put the chosen theme, accent colour and background on the document (src/app/themes.ts), and whether effects run (`data-fx`, which every effect in styles.css hangs on). */
export function applyTheme(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.toggleAttribute('data-fx', effectsOn());
  const systemDark = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyAppearance(current, systemDark, document.documentElement, document.querySelector('meta[name="theme-color"]'));
}

applyTheme();
// The status bar colour follows the device when the theme is "system" and the device changes over.
if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme());
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => applyTheme());
}
