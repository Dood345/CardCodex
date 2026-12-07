/**
 * The transition between pages, on the browser's View Transitions: the old page gives way to the new
 * one in the direction of travel (deeper: from the right; back: from the left; another tab: a fade),
 * and a card's picture travels between its tile and its page.
 *
 * It wraps the router's state change and nothing else: scroll memory still measures the old page
 * before and settles the new one in its layout effect, inside the same update. Where the browser has
 * no View Transitions, the page is hidden, or effects are off (Settings, or the device's reduced
 * motion), the change is applied at once, as before.
 */
import { flushSync } from 'react-dom';
import { effectsOn } from '@/app/settings';
import { mainPane } from './pane';
import type { Arrival } from './scroll-memory';

export type NavKind = 'forward' | 'back' | 'tab';

/** The one name a travelling card picture has, on both pages. */
const CARD_ART = 'card-art';
/** The top-level pages, reached from the bottom bar. */
const TABS = new Set(['', '/', '/dex', '/archetypes', '/sets', '/search', '/scan', '/collection']);

interface ViewTransition {
  finished: Promise<void>;
}
type StartViewTransition = (update: () => void | Promise<void>) => ViewTransition;

/** How a change of page should look: going back, switching tab, or going deeper. */
export function navKind(to: string, arrival: Arrival): NavKind {
  if (arrival === 'revisit') return 'back';
  return TABS.has(to) ? 'tab' : 'forward';
}

/** The card a route path shows ("/card/<id>"), decoded, or null. */
export function cardOfPath(path: string): string | null {
  const m = /^\/card\/(.+)$/.exec(path);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

function onScreen(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
}

/** The picture of a card's tile in `pane`, when one is on screen. */
export function tileArt(pane: ParentNode, cardId: string): HTMLElement | null {
  for (const tile of pane.querySelectorAll<HTMLElement>('.card-tile[data-card]')) {
    if (tile.dataset.card !== cardId) continue;
    const art = tile.querySelector<HTMLElement>('.card-art');
    if (art && onScreen(art)) return art;
  }
  return null;
}

/**
 * Change page from `from` to `to` (route paths) by calling `apply`, animated when it can be. `apply`
 * must commit the new page before it returns to the browser; it is called inside `flushSync`.
 */
export function pageTransition(from: string, to: string, arrival: Arrival, apply: () => void): void {
  const start = (document as unknown as { startViewTransition?: StartViewTransition }).startViewTransition;
  if (from === to || arrival === 'same' || typeof start !== 'function' || document.visibilityState !== 'visible' || !effectsOn()) {
    apply();
    return;
  }
  const root = document.documentElement;
  const kind = navKind(to, arrival);
  const named: HTMLElement[] = [];
  const name = (el: HTMLElement | null | undefined): boolean => {
    if (!el) return false;
    el.style.viewTransitionName = CARD_ART;
    // A tile leaves its contents unrendered until the browser has seen it on screen (content-visibility),
    // which a page that has just come back has not had the time for: without this it has no picture to land on.
    const tile = el.closest<HTMLElement>('.card-tile');
    if (tile) tile.style.contentVisibility = 'visible';
    named.push(el);
    return true;
  };
  const unname = () => {
    for (const el of named.splice(0)) {
      el.style.viewTransitionName = '';
      const tile = el.closest<HTMLElement>('.card-tile');
      if (tile) tile.style.contentVisibility = '';
    }
  };
  const toCard = cardOfPath(to);
  const fromCard = cardOfPath(from);
  const pane = mainPane();
  // The picture that travels: out of the tile that was tapped, or out of the card page on the way back.
  let travelling = false;
  if (pane) {
    if (kind === 'back' && fromCard) travelling = name(pane.querySelector<HTMLElement>('.card-detail-art'));
    else if (toCard) travelling = name(tileArt(pane, toCard));
  }
  root.dataset.nav = kind;
  let transition: ViewTransition;
  try {
    transition = start.call(document, () => {
      flushSync(apply);
      unname();
      if (!travelling) return;
      const next = mainPane();
      if (!next) return;
      if (kind === 'back' && fromCard) {
        // The page that comes back has already put itself where it was scrolled (a layout effect).
        name(tileArt(next, fromCard) ?? (toCard ? next.querySelector<HTMLElement>('.card-detail-art') : null));
      } else name(next.querySelector<HTMLElement>('.card-detail-art'));
    });
  } catch {
    unname();
    delete root.dataset.nav;
    apply();
    return;
  }
  const done = () => {
    unname();
    if (root.dataset.nav === kind) delete root.dataset.nav;
  };
  transition.finished.then(done, done);
}
