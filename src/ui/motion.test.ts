// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { updateSettings } from '@/app/settings';
import { cardOfPath, navKind, pageTransition, tileArt } from './motion';

/** jsdom lays nothing out: give an element a place on (or off) the screen. */
function place(el: Element, top: number): void {
  el.getBoundingClientRect = () => ({ left: 10, right: 110, top, bottom: top + 140, width: 100, height: 140, x: 10, y: top, toJSON: () => ({}) });
}

function setPage(ids: string[]): void {
  document.body.innerHTML = `<main id="main">${ids.map((id) => `<button class="card-tile" data-card="${id}"><div class="card-art"></div></button>`).join('')}</main>`;
  document.querySelectorAll('.card-art').forEach((art, i) => place(art, 100 + i * 150));
}
function cardPage(): void {
  document.body.innerHTML = '<main id="main"><div class="card-detail-art holo"></div></main>';
}
const named = () => [...document.querySelectorAll<HTMLElement>('*')].filter((e) => e.style.viewTransitionName).map((e) => e.className);

/** A stand-in for the browser's view transition: runs the update, and finishes when told to. */
function fakeTransitions() {
  let finish = () => {};
  const during: string[][] = [];
  const start = vi.fn((update: () => void) => {
    during.push(named());
    update();
    during.push(named());
    return { finished: new Promise<void>((resolve) => (finish = resolve)) };
  });
  (document as unknown as { startViewTransition: unknown }).startViewTransition = start;
  return { start, during, finish: async () => (finish(), await Promise.resolve(), await Promise.resolve()) };
}

beforeEach(() => {
  updateSettings({ motion: true });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
});
afterEach(() => {
  delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
  delete document.documentElement.dataset.nav;
  document.body.innerHTML = '';
});

describe('navKind', () => {
  it('goes back to a page that is revisited, whatever the page', () => {
    expect(navKind('/sets', 'revisit')).toBe('back');
    expect(navKind('/card/base1-4', 'revisit')).toBe('back');
  });
  it('fades between the pages of the bottom bar and goes deeper everywhere else', () => {
    for (const tab of ['/sets', '/dex', '/archetypes', '/search', '/scan', '/collection', '/', '']) expect(navKind(tab, 'fresh')).toBe('tab');
    for (const deep of ['/sets/base1', '/card/base1-4', '/settings', '/decks/3']) expect(navKind(deep, 'fresh')).toBe('forward');
  });
});

describe('cardOfPath', () => {
  it('reads the card of a card page, decoded', () => {
    expect(cardOfPath('/card/base1-4')).toBe('base1-4');
    expect(cardOfPath('/card/ygo%3ALOB-001')).toBe('ygo:LOB-001');
    expect(cardOfPath('/card/ygo:LOB-001~123')).toBe('ygo:LOB-001~123');
    expect(cardOfPath('/card/mtg:xln-91%')).toBe('mtg:xln-91%');
  });
  it('is null for any other page', () => {
    for (const p of ['/sets', '/sets/base1', '/card', '/card/', '/cards/x', '']) expect(cardOfPath(p)).toBeNull();
  });
});

describe('tileArt', () => {
  it("finds the picture of a card's tile, a link or a button, by the card it carries", () => {
    setPage(['base1-4', 'ygo:LOB-001']);
    const tiles = document.querySelectorAll('.card-tile');
    expect(tileArt(document, 'ygo:LOB-001')).toBe(tiles[1].querySelector('.card-art'));
    expect(tileArt(document, 'base1-5')).toBeNull();
  });
  it('leaves out a tile that is scrolled off the screen, and takes the copy that is on it', () => {
    setPage(['base1-4', 'base1-4']);
    const arts = document.querySelectorAll('.card-art');
    place(arts[0], -400);
    expect(tileArt(document, 'base1-4')).toBe(arts[1]);
    place(arts[1], window.innerHeight + 50);
    expect(tileArt(document, 'base1-4')).toBeNull();
  });
});

describe('pageTransition', () => {
  it('applies the change at once where the browser has no view transitions', () => {
    setPage(['base1-4']);
    const apply = vi.fn();
    pageTransition('/sets/base1', '/card/base1-4', 'fresh', apply);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.nav).toBeUndefined();
    expect(named()).toEqual([]);
  });

  it('applies the change at once when effects are off, the page is hidden, or the page stays the same', () => {
    setPage(['base1-4']);
    const { start } = fakeTransitions();
    const apply = vi.fn();
    updateSettings({ motion: false });
    pageTransition('/sets/base1', '/card/base1-4', 'fresh', apply);
    updateSettings({ motion: true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    pageTransition('/sets/base1', '/card/base1-4', 'fresh', apply);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    pageTransition('/sets/base1', '/sets/base1', 'fresh', apply);
    pageTransition('/sets/base1', '/sets/base1x', 'same', apply);
    expect(apply).toHaveBeenCalledTimes(4);
    expect(start).not.toHaveBeenCalled();
  });

  it("sends the tapped tile's picture to the card page, and leaves no name behind", async () => {
    setPage(['base1-3', 'base1-4']);
    const tile = document.querySelectorAll<HTMLElement>('.card-tile')[1];
    const fake = fakeTransitions();
    pageTransition('/sets/base1', '/card/base1-4', 'fresh', cardPage);
    expect(fake.during).toEqual([['card-art'], ['card-detail-art holo']]);
    expect(tile.style.contentVisibility).toBe('');
    expect(document.documentElement.dataset.nav).toBe('forward');
    await fake.finish();
    expect(named()).toEqual([]);
    expect(document.documentElement.dataset.nav).toBeUndefined();
  });

  it('sends the picture back to its tile, which is made to render for the landing', async () => {
    cardPage();
    const fake = fakeTransitions();
    pageTransition('/card/base1-4', '/sets/base1', 'revisit', () => setPage(['base1-3', 'base1-4']));
    expect(fake.during).toEqual([['card-detail-art holo'], ['card-art']]);
    const tile = document.querySelectorAll<HTMLElement>('.card-tile')[1];
    expect(tile.querySelector<HTMLElement>('.card-art')!.style.viewTransitionName).toBe('card-art');
    expect(tile.style.contentVisibility).toBe('visible');
    expect(document.documentElement.dataset.nav).toBe('back');
    await fake.finish();
    expect(named()).toEqual([]);
    expect(tile.style.contentVisibility).toBe('');
  });

  it('moves the page without a travelling picture when the card has no tile on screen', async () => {
    setPage(['base1-3']);
    const fake = fakeTransitions();
    pageTransition('/sets/base1', '/card/base1-4', 'fresh', cardPage);
    expect(fake.during).toEqual([[], []]);
    expect(document.documentElement.dataset.nav).toBe('forward');
    await fake.finish();
    expect(document.documentElement.dataset.nav).toBeUndefined();
  });

  it('still changes page when the browser refuses the transition', () => {
    setPage(['base1-4']);
    (document as unknown as { startViewTransition: unknown }).startViewTransition = () => {
      throw new Error('no');
    };
    const apply = vi.fn();
    pageTransition('/sets/base1', '/card/base1-4', 'fresh', apply);
    expect(apply).toHaveBeenCalledTimes(1);
    expect(named()).toEqual([]);
    expect(document.documentElement.dataset.nav).toBeUndefined();
  });
});
