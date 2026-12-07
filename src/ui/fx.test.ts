// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildIndex } from '@/data/catalog';
import type { Catalog } from '@/data/types';

const owned = new Map<string, number>();
vi.mock('@/data/db', () => ({
  db: { collection: { bulkGet: async (ids: string[]) => ids.map((id) => (owned.has(id) ? { cardId: id, qty: owned.get(id)! } : undefined)) } },
}));

import { updateSettings } from '@/app/settings';
import { celebrateAdd, setComplete } from './fx';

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
