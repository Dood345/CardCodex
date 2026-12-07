// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildIndex } from '@/data/catalog';
import type { Catalog } from '@/data/types';

const owned = new Map<string, number>();
vi.mock('@/data/db', () => ({
  db: { collection: { bulkGet: async (ids: string[]) => ids.map((id) => (owned.has(id) ? { cardId: id, qty: owned.get(id)! } : undefined)) } },
}));

import { updateSettings } from '@/app/settings';
import { celebrateAdd, confetti, pixelBurst, setComplete } from './fx';

const catalog: Catalog = {
  version: 1,
  builtAt: '2026-01-01T00:00:00Z',
  sets: [
    { id: 'a', name: 'Alpha', series: 's', seriesName: 'S', releaseDate: '2020-01-01', official: 2, total: 2, abbr: 'A' },
    { id: 'b', name: 'Beta', series: 's', seriesName: 'S', releaseDate: '2021-01-01', official: 1, total: 1, abbr: 'B' },
  ],
  cards: [
    { id: 'a-1', set: 'a', num: '1', name: 'Pikachu', cat: 'Pokemon', dex: [25] },
    { id: 'a-2', set: 'a', num: '2', name: 'Raichu', cat: 'Pokemon', dex: [26] },
    { id: 'b-1', set: 'b', num: '1', name: 'Mew', cat: 'Pokemon', dex: [151] },
  ],
};
const index = buildIndex(catalog, []);
const card = (id: string) => index.cardsById.get(id)!;
const bannerText = () => document.querySelector('.fx-banner')?.textContent ?? null;

beforeEach(() => {
  owned.clear();
  updateSettings({ motion: true });
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('setComplete', () => {
  it('is true only when every card of the set is owned', async () => {
    owned.set('a-1', 1);
    expect(await setComplete(index, card('a-1'))).toBe(false);
    owned.set('a-2', 0);
    expect(await setComplete(index, card('a-1'))).toBe(false);
    owned.set('a-2', 3);
    expect(await setComplete(index, card('a-2'))).toBe(true);
  });
  it('never calls a set of one card complete', async () => {
    owned.set('b-1', 1);
    expect(await setComplete(index, card('b-1'))).toBe(false);
  });
});

describe('digital confetti', () => {
  // jsdom has no Web Animations: stand in for it, and keep what each pixel was told to do.
  const flights: Keyframe[][] = [];
  beforeEach(() => {
    flights.length = 0;
    Element.prototype.animate = function (frames: Keyframe[]) {
      flights.push(frames);
      return {} as Animation;
    } as typeof Element.prototype.animate;
  });
  afterEach(() => {
    delete (Element.prototype as { animate?: unknown }).animate;
  });
  const px = (v: string) => Number(v.replace('px', ''));

  it('throws a burst of square pixels on a grid, in steps, out of the button', () => {
    const button = document.createElement('button');
    button.getBoundingClientRect = () => ({ left: 101, top: 203, right: 141, bottom: 243, width: 40, height: 40, x: 101, y: 203, toJSON: () => ({}) });
    document.body.append(button);
    pixelBurst(button);
    const pixels = [...document.querySelectorAll<HTMLElement>('.fx-layer .fx-pixel')];
    expect(pixels).toHaveLength(26);
    expect(document.querySelector('.fx-layer')!.getAttribute('aria-hidden')).toBe('true');
    for (const p of pixels) {
      // Every pixel starts at the middle of the button, snapped to the 5 px grid, and is one or more whole cells in size.
      expect([px(p.style.left), px(p.style.top)]).toEqual([120, 225]);
      expect(px(p.style.width) % 5).toBe(0);
      expect(px(p.style.height) % 5).toBe(0);
      expect(p.style.color).not.toBe('');
    }
    expect(flights).toHaveLength(26);
    for (const frames of flights) {
      expect(frames.every((f) => f.easing === 'steps(1, end)')).toBe(true);
      for (const f of frames) for (const n of String(f.transform).match(/-?\d+(\.\d+)?(?=px)/g)!) expect(Math.abs(Number(n)) % 5).toBe(0);
      expect(frames[0].transform).toBe('translate(0px, 0px)');
      expect(frames.at(-1)!.opacity).toBe(0);
    }
  });

  it('rains pixels from above the screen when a set is finished', () => {
    confetti();
    const rain = [...document.querySelectorAll<HTMLElement>('.fx-pixel.fx-confetti')];
    expect(rain).toHaveLength(80);
    expect(rain.every((p) => px(p.style.top) < 0)).toBe(true);
  });

  it('draws nothing while effects are off', () => {
    updateSettings({ motion: false });
    pixelBurst(document.body);
    confetti();
    expect(document.querySelector('.fx-layer')).toBeNull();
  });
});

describe('celebrateAdd', () => {
  it('announces the set that the first copy of its last card completes', async () => {
    owned.set('a-1', 1);
    owned.set('a-2', 1);
    await celebrateAdd(index, card('a-2'), 0);
    expect(bannerText()).toBe('Set complete: Alpha');
    expect(document.querySelector('.fx-banner')!.getAttribute('role')).toBe('status');
  });
  it('announces it with effects off too, since it is news and not decoration', async () => {
    updateSettings({ motion: false });
    owned.set('a-1', 1);
    owned.set('a-2', 1);
    await celebrateAdd(index, card('a-2'), 0, document.body);
    expect(bannerText()).toBe('Set complete: Alpha');
    expect(document.querySelector('.fx-layer')).toBeNull();
  });
  it('says nothing for another copy of a card, or while the set lacks a card', async () => {
    owned.set('a-1', 2);
    owned.set('a-2', 1);
    await celebrateAdd(index, card('a-1'), 1);
    expect(bannerText()).toBeNull();
    owned.delete('a-2');
    await celebrateAdd(index, card('a-1'), 0);
    expect(bannerText()).toBeNull();
  });
  it('does nothing without a catalog or a card to go by', async () => {
    await celebrateAdd(null, card('a-1'), 0);
    await celebrateAdd(index, undefined, 0);
    expect(bannerText()).toBeNull();
  });
});
