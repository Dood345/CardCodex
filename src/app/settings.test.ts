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

describe('animations and effects setting', () => {
  const motionPreference = (reduce: boolean) =>
    vi.stubGlobal('window', { matchMedia: (q: string) => ({ matches: reduce && q.includes('prefers-reduced-motion'), addEventListener: () => {} }) });

  it('is on for a new install and for one from before the setting existed', async () => {
    expect((await settingsOver(null)).effectsOn()).toBe(true);
    const older = await settingsOver({ game: 'ygo', tourDone: true });
    expect(older.getSettings().motion).toBe(true);
    expect(older.effectsOn()).toBe(true);
  });

  it('stays off once turned off', async () => {
    const first = await settingsOver(null);
    first.updateSettings({ motion: false });
    expect(first.effectsOn()).toBe(false);
    const again = await settingsOver(first.saved());
    expect(again.getSettings().motion).toBe(false);
    expect(again.effectsOn()).toBe(false);
  });

  it('is off while the device asks for reduced motion, whatever the setting says', async () => {
    motionPreference(true);
    const s = await settingsOver({ motion: true });
    expect(s.getSettings().motion).toBe(true);
    expect(s.effectsOn()).toBe(false);
    motionPreference(false);
    expect(s.effectsOn()).toBe(true);
  });
});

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
