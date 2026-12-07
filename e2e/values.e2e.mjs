/**
 * Card values: with a price list on the device, a card's page lists what each finish sells for and what
 * the owned copies come to, the collection adds itself up and can be listed dearest first, a set can be
 * sorted by value, and Settings says which day the prices are from. The checks put their own small
 * price list in (through the app's own module), so nothing here asks GitHub for the real one.
 * Values are off until turned on in Settings: a new install shows none and downloads no price list.
 */
import assert from 'node:assert/strict';
import { clickByText, openApp, overflowsSideways } from './lib/app.mjs';

const priceFile = (game, labels, cards) => ({
  version: 1,
  game,
  builtAt: '2026-12-05T21:45:00.000Z',
  asOf: '2026-12-05T12:00:00.000Z',
  currency: 'USD',
  source: 'Prices made up for a browser check',
  labels,
  cards,
});

/**
 * Per game: a price list, the cards owned (id → copies, or copies by variant), the card page to read
 * and what it must say, the card that leads the collection by value, and a card without a price.
 */
const GAMES = {
  pokemon: {
    label: 'Pokémon',
    file: priceFile(
      'pokemon',
      [
        ['Normal', 'n'],
        ['Reverse Holofoil', 'r'],
        ['Unlimited Holofoil', 'h'],
        ['1st Edition Holofoil', 'h'],
      ],
      { 'swsh3-136': [0, 30, 1, 43], 'base1-4': [2, 51349, 3, 130000], 'swsh3-1': [0, 175] },
    ),
    owned: { 'swsh3-136': { normal: 1, reverse: 2 }, 'base1-4': 1, 'swsh3-2': 1 },
    card: 'swsh3-136',
    finishes: ['Normal $0.30', 'Reverse Holofoil $0.43'],
    yours: 'Your 3 copies: about $1.16',
    total: '$515',
    dearest: 'Charizard',
    unpriced: 'swsh3-2',
    set: 'swsh3',
    setDearest: 'Butterfree V',
  },
  ygo: {
    label: 'Yu-Gi-Oh!',
    file: priceFile(
      'ygo',
      [
        ['Ultra Rare', 'n'],
        ['Ultra Rare · 1st Edition', 'n'],
        ['Common', 'n'],
      ],
      { 'LOB-001': [0, 11853, 1, 379992], 'LOB-005': [0, 6000], 'LOB-002': [2, 45] },
    ),
    owned: { 'ygo:LOB-001': 2, 'ygo:LOB-002': 4, 'ygo:LOB-003': 1 },
    card: 'ygo:LOB-001',
    finishes: ['Ultra Rare $118.53', 'Ultra Rare · 1st Edition $3,799.92'],
    yours: 'Your 2 copies: about $237.06 Counted as Ultra Rare.',
    total: '$239',
    dearest: 'Blue-Eyes White Dragon',
    unpriced: 'ygo:LOB-003',
    set: 'lob',
    setDearest: 'Blue-Eyes White Dragon',
  },
  mtg: {
    label: 'Magic',
    file: priceFile(
      'mtg',
      [
        ['Nonfoil', 'n'],
        ['Foil', 'h'],
      ],
      { 'lea-161': [0, 45000], 'lea-232': [0, 2500000], 'm10-146': [0, 125, 1, 950] },
    ),
    owned: { 'mtg:m10-146': { normal: 3, holo: 1 }, 'mtg:lea-161': 1, 'mtg:pvan-104': 1 },
    card: 'mtg:m10-146',
    finishes: ['Nonfoil $1.25', 'Foil $9.50'],
    yours: 'Your 4 copies: about $13.25',
    total: '$463',
    dearest: 'Lightning Bolt',
    unpriced: 'mtg:pvan-104',
    set: 'lea',
    setDearest: 'Black Lotus',
  },
};

/** Put the price list and the owned cards on the device, turn values on, and open `hash` afresh. */
async function seed(page, game, hash) {
  const g = GAMES[game];
  await page.leave(
    async (id, file, owned, h) => {
      const prices = await import('/src/data/prices.ts');
      const col = await import('/src/data/collection.ts');
      await prices.storePrices(id, file);
      for (const [cardId, n] of Object.entries(owned)) {
        if (typeof n === 'number') await col.setQty(cardId, n);
        else for (const [variant, copies] of Object.entries(n)) await col.adjustQty(cardId, copies, variant);
      }
      const s = JSON.parse(localStorage.getItem('cardcodex.settings') || '{}');
      s.cardValues = true;
      localStorage.setItem('cardcodex.settings', JSON.stringify(s));
      location.hash = h;
      location.reload();
    },
    game,
    g.file,
    g.owned,
    hash,
  );
}

const lines = (selector) => [...document.querySelectorAll(selector)].map((e) => e.innerText.replace(/\s+/g, ' ').trim());
const tiles = () => [...document.querySelectorAll('.card-grid .card-tile')].map((t) => ({ name: t.querySelector('.card-name')?.textContent.trim(), sub: t.querySelector('.card-sub')?.textContent.trim() }));

export default [
  ...Object.entries(GAMES).map(([game, g]) => ({
    name: `${g.label}: a card's value, the collection's total and its dearest cards`,
    async run({ page, base }) {
      await openApp(page, base, game, '#/sets');
      await seed(page, game, `#/card/${g.card}`);

      // The card page: every finish, the day of the prices, and the owned copies added up by variant.
      await page.waitFor(() => !!document.querySelector('.value-panel .value-list'), { timeout: 60_000, what: 'the value block of the card page' });
      assert.deepEqual(await page.run(lines, '.value-list li'), g.finishes);
      assert.match((await page.run(lines, '.value-date'))[0], /^TCGplayer market price · .*2026/);
      assert.deepEqual(await page.run(lines, '.value-owned'), [g.yours]);
      assert.equal(await page.run(overflowsSideways), false, 'the card page fits the phone width');

      // A card the list has no price for says so.
      await page.run((id) => (location.hash = `#/card/${id}`), g.unpriced);
      await page.waitFor(() => document.querySelector('.value-none')?.innerText, { what: 'the card without a price' });
      assert.deepEqual(await page.run(lines, '.value-panel .value-none'), ['No price for this card']);
      assert.deepEqual(await page.run(lines, '.value-owned'), []);

      // The collection: the total among the stats, and the "Value" view with the dearest card first.
      await page.run(() => (location.hash = '#/collection'));
      const valueStat = () => [...document.querySelectorAll('.stat')].find((s) => s.querySelector('.stat-label')?.textContent === 'value')?.querySelector('.stat-value').textContent;
      // The stat is there before the collection has been read (as $0.00): wait for the cards to count.
      await page.waitFor((want) => [...document.querySelectorAll('.stat-value')].some((v) => v.textContent === want), { args: [g.total], what: `the value stat to read ${g.total}` });
      assert.equal(await page.run(valueStat), g.total);
      assert.equal(await page.run(clickByText, 'Value'), true, 'the Value view is offered');
      const ranked = await page.waitFor(() => (document.querySelector('.value-note') ? true : null), { what: 'the Value view' }).then(() => page.run(tiles));
      assert.equal(ranked.length, 3);
      assert.equal(ranked[0].name, g.dearest);
      assert.match(ranked[0].sub, /^\$[\d,.]+ · /);
      assert.match(ranked[2].sub, /^no price · /);
      assert.match((await page.run(lines, '.value-note'))[0], /for 2 of your 3 cards: TCGplayer market prices of .*2026.* An estimate, not an offer\./);
      assert.equal(await page.run(overflowsSideways), false, 'the collection fits the phone width');

      // A set sorted by value: its dearest card leads, with its price under it.
      await page.run((id) => (location.hash = `#/sets/${id}`), g.set);
      await page.waitFor(() => document.querySelectorAll('.card-grid .card-tile').length > 3, { timeout: 60_000, what: 'the cards of the set' });
      assert.equal(await page.run(clickByText, 'Value'), true, 'a set can be sorted by value');
      const first = await page.waitFor(() => (/\$/.test(document.querySelector('.card-grid .card-tile .card-sub')?.textContent ?? '') ? true : null), { what: 'the set in value order' }).then(() => page.run(tiles));
      assert.equal(first[0].name, g.setDearest);
      assert.match(first[0].sub, / · \$[\d,.]+$/);
      assert.match(first.at(-1).sub, / · no price$/);
    },
  })),
  {
    name: 'Pokémon: Settings says which day the prices are from, and turning values off removes them',
    async run({ page, base }) {
      await openApp(page, base, 'pokemon', '#/sets');
      await seed(page, 'pokemon', '#/settings');
      // The line says "No price list on this device yet." until the stored list has been read.
      const status = await page.waitFor(() => {
        const text = document.querySelector('[data-prices-status]')?.innerText;
        return text && !text.startsWith('No price list') ? text : null;
      }, { timeout: 60_000, what: 'the price list line in Settings' });
      assert.match(status, /^Pokémon prices of .*2026.*: 3 cards\. Prices made up for a browser check\.$/);
      const section = await page.run(() => [...document.querySelectorAll('.settings-section')].find((s) => s.querySelector('h2')?.textContent === 'Card values').innerText);
      assert.match(section, /an estimate, a day old at best/);
      assert.match(section, /your collection never leaves this device/);
      assert.equal(await page.run(overflowsSideways), false);

      // Off: the list is forgotten, and the card page has no value block.
      await page.run(() => [...document.querySelectorAll('.settings-section')].find((s) => s.querySelector('h2')?.textContent === 'Card values').querySelector('input[type=checkbox]').click());
      await page.waitFor(() => !document.querySelector('[data-prices-status]'), { what: 'the price list line to go' });
      const left = await page.run(async () => {
        const { db } = await import('/src/data/db.ts');
        return (await db.kv.toArray()).filter((r) => String(r.key).startsWith('prices:')).length;
      });
      assert.equal(left, 0, 'no price list is kept');
      await page.run(() => (location.hash = '#/card/swsh3-136'));
      await page.waitFor(() => document.querySelector('.owned-panel') && document.querySelector('#main').innerText.includes('Furret'), { what: 'the card page' });
      assert.equal(await page.run(() => !!document.querySelector('.value-panel')), false);
      await page.run(() => (location.hash = '#/collection'));
      await page.waitFor(() => document.querySelectorAll('.stat').length >= 5, { what: 'the collection stats' });
      assert.deepEqual(await page.run(() => [...document.querySelectorAll('.stat-label')].map((l) => l.textContent).filter((l) => l === 'value')), []);
    },
  },
  {
    name: 'Pokémon: card values are off until turned on in Settings, on a new install and on one that had them on by default',
    async run({ page, base }) {
      // A new install: no setting stored at all. An install of 2.2.0 to 2.2.2: the old on-by-default setting and a downloaded list.
      for (const [what, stored] of [
        ['a new install', { tourDone: true, game: 'pokemon' }],
        ['an install that had values on by default', { tourDone: true, game: 'pokemon', showPrices: true }],
      ]) {
        await openApp(page, base, 'pokemon', '#/sets');
        await page.leave(
          async (settings, file) => {
            const prices = await import('/src/data/prices.ts');
            const col = await import('/src/data/collection.ts');
            await prices.storePrices('pokemon', file);
            await col.setQty('swsh3-136', 2);
            localStorage.setItem('cardcodex.settings', JSON.stringify(settings));
            location.hash = '#/card/swsh3-136';
            location.reload();
          },
          stored,
          GAMES.pokemon.file,
        );
        await page.waitFor(() => document.querySelector('.owned-panel') && document.querySelector('#main').innerText.includes('Furret'), { timeout: 60_000, what: `the card page on ${what}` });
        assert.equal(await page.run(() => !!document.querySelector('.value-panel')), false, `${what}: no value on the card page`);
        assert.equal(await page.run(() => /\$\s?\d/.test(document.querySelector('#main').innerText)), false, `${what}: no dollar amount on the card page`);

        await page.run(() => (location.hash = '#/collection'));
        await page.waitFor(() => document.querySelectorAll('.stat').length >= 4 && document.querySelector('#main').innerText.includes('Furret'), { what: 'the collection' });
        const collection = await page.run(() => ({
          stats: [...document.querySelectorAll('.stat-label')].map((l) => l.textContent),
          chips: [...document.querySelectorAll('#main button')].map((b) => b.textContent.trim()),
          text: document.querySelector('#main').innerText,
        }));
        assert.equal(collection.stats.includes('value'), false, `${what}: no value among the collection stats`);
        assert.equal(collection.chips.includes('Value'), false, `${what}: no Value view`);
        assert.doesNotMatch(collection.text, /\$\s?\d/, `${what}: no dollar amount in the collection`);

        await page.run(() => (location.hash = '#/sets/swsh3'));
        await page.waitFor(() => document.querySelectorAll('.card-grid .card-tile').length > 3, { timeout: 60_000, what: 'the cards of the set' });
        assert.equal(await page.run(() => [...document.querySelectorAll('#main button')].some((b) => b.textContent.trim() === 'Value')), false, `${what}: no Value sort in a set`);

        // Nothing was asked of the price files, and the list an earlier version kept is gone.
        const asked = await page.run(() => performance.getEntriesByType('resource').filter((r) => r.name.includes('/CardCodex/prices/')).length);
        assert.equal(asked, 0, `${what}: no price list is downloaded`);
        const kept = await page.waitFor(
          async () => {
            const { db } = await import('/src/data/db.ts');
            return (await db.kv.toArray()).filter((r) => String(r.key).startsWith('prices:')).length === 0;
          },
          { what: `${what}: the stored price list to be forgotten` },
        );
        assert.equal(kept, true);

        // Settings has the switch, off, with nothing under it but what a value is.
        await page.run(() => (location.hash = '#/settings'));
        const section = await page.waitFor(
          () => {
            const s = [...document.querySelectorAll('.settings-section')].find((x) => x.querySelector('h2')?.textContent === 'Card values');
            return s && { on: s.querySelector('input[type=checkbox]').checked, status: !!s.querySelector('[data-prices-status]'), text: s.innerText };
          },
          { what: 'the Card values section of Settings' },
        );
        assert.equal(section.on, false, `${what}: the switch is off`);
        assert.equal(section.status, false);
        assert.match(section.text, /Off until you turn it on/);
      }
    },
  },
];
