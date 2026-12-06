import { afterEach, describe, expect, it, vi } from 'vitest';

/** The settings module reads localStorage once, when it is loaded: load it afresh over a given store. */
async function settingsOver(stored: Record<string, unknown> | null) {
  const store = new Map<string, string>();
  if (stored) store.set('cardcodex.settings', JSON.stringify(stored));
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  vi.resetModules();
  const mod = await import('./settings');
  return { ...mod, saved: () => JSON.parse(store.get('cardcodex.settings') ?? 'null') as Record<string, unknown> | null };
}

afterEach(() => vi.unstubAllGlobals());

describe('card values setting', () => {
  it('is off on a new install', async () => {
    const { getSettings } = await settingsOver(null);
    expect(getSettings().cardValues).toBe(false);
  });

  it('is off on an install that had values on by default (2.2.0 to 2.2.2), and keeps the other settings', async () => {
    const { getSettings } = await settingsOver({ game: 'mtg', tourDone: true, showPrices: true });
    expect(getSettings().cardValues).toBe(false);
    expect(getSettings().game).toBe('mtg');
    expect(getSettings().tourDone).toBe(true);
  });

  it('stays on once turned on, and off once turned off again', async () => {
    const first = await settingsOver({ game: 'ygo' });
    first.updateSettings({ cardValues: true });
    expect(first.getSettings().cardValues).toBe(true);
    const again = await settingsOver(first.saved());
    expect(again.getSettings().cardValues).toBe(true);
    again.updateSettings({ cardValues: false });
    expect((await settingsOver(again.saved())).getSettings().cardValues).toBe(false);
  });
});
