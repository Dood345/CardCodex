/**
 * The small picture beside each set, shipped with the app for all three games: a symbol (Pokémon, Magic)
 * or the product's picture (Yu-Gi-Oh!), and the set code where there is none. No other site is asked.
 *
 * The Pokémon check is the one that would have caught the blank symbols of 2.4.1: a picture that is
 * still loading was placed against the page, not its badge, so the browser's lazy loading never took a
 * badge further down the list to be on screen and never asked for its picture.
 */
import assert from 'node:assert/strict';
import { openApp, overflowsSideways } from './lib/app.mjs';

const rowOf = (id) => `a.set-row[href$="/sets/${id}"]`;
const waitForSets = (page) => page.waitFor(() => document.querySelectorAll('.set-row').length > 20, { timeout: 60_000, what: 'the list of sets' });
/** Brings a set's row to the top of the list, as a finger would by scrolling. */
const scrollTo = (page, id) =>
  page.run((sel) => {
    const row = document.querySelector(sel);
    row.scrollIntoView({ block: 'start' });
    return document.querySelector('#main').scrollTop;
  }, rowOf(id));
/** What a set's badge shows: 'loading' (the grey shimmer), 'picture' (and where from), 'icon' or 'text'. */
const badgeOf = (page, id) =>
  page.run((sel) => {
    const badge = document.querySelector(`${sel} .set-badge`);
    if (!badge) return null;
    const img = badge.querySelector('img');
    const icon = badge.querySelector('.set-icon');
    if (icon) return { state: 'icon', url: icon.dataset.setIcon ?? '', mask: getComputedStyle(icon).webkitMaskImage || getComputedStyle(icon).maskImage };
    if (badge.querySelector('.img-skeleton')) return { state: 'loading', src: img?.getAttribute('src') ?? '', loading: img?.loading };
    if (img) return { state: 'picture', src: img.getAttribute('src'), width: img.naturalWidth };
    return { state: 'text', text: badge.textContent.trim() };
  }, rowOf(id));

export default [
  {
    name: 'Pokémon: the symbol of a set far down the list shows once the list is scrolled to it, and the logo on its page, from the files shipped with the app',
    async run({ page, base }) {
      await openApp(page, base, 'pokemon', '#/sets');
      await waitForSets(page);
      // Brilliant Stars is some sixty sets down: off the first screen by several thousand pixels.
      assert.ok((await scrollTo(page, 'swsh9')) > 2000, 'the list scrolled a long way');
      // The bug left the shimmer for good: the picture was never asked for.
      const picture = await page.waitFor(
        (sel) => {
          const img = document.querySelector(`${sel} .set-badge img`);
          return img && !img.classList.contains('img-hidden') && img.naturalWidth > 0 ? { src: img.getAttribute('src'), sameOrigin: new URL(img.src).origin === location.origin } : null;
        },
        { args: [rowOf('swsh9')], timeout: 30_000, what: 'the symbol of Brilliant Stars to show' },
      );
      assert.match(picture.src, /\/data\/set-symbols\/set-swsh9\.webp$/);
      assert.equal(picture.sameOrigin, true, 'the symbol is the app\'s own file');
      // Every set on screen that has a symbol shows it.
      const shown = await page.waitFor(
        () => {
          const rows = [...document.querySelectorAll('.set-row')].filter((row) => {
            const r = row.getBoundingClientRect();
            return r.bottom > 80 && r.top < innerHeight - 80;
          });
          return rows.some((row) => row.querySelector('.img-skeleton')) ? null : rows.filter((row) => row.querySelector('.set-badge img')).length;
        },
        { timeout: 30_000, what: 'every symbol on screen to show' },
      );
      assert.ok(shown >= 3, `${shown} symbols on screen`);
      // A symbol TCGdex has only as a PNG (Vivid Voltage) ships as one.
      await scrollTo(page, 'swsh4');
      const viv = await page.waitFor((sel) => {
        const img = document.querySelector(`${sel} .set-badge img`);
        return img && img.naturalWidth > 0 && img.getAttribute('src');
      }, { args: [rowOf('swsh4')], what: 'the symbol of Vivid Voltage' });
      assert.match(viv, /\/data\/set-symbols\/set-swsh4\.png$/);
      // A set without a symbol shows its code.
      assert.deepEqual(await badgeOf(page, 'swsh9tg'), { state: 'text', text: 'BRS:TG' });
      // Nothing was asked of TCGdex for a set symbol.
      const asked = await page.run(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /symbol\.(webp|png)/.test(n) && !n.startsWith(location.origin)));
      assert.deepEqual(asked, [], 'no symbol is asked of another site');
      assert.equal(await page.run(overflowsSideways), false, 'the Sets list fits the phone width');
      // The set's own page shows its logo, a file of the app's as well.
      await openApp(page, base, 'pokemon', '#/sets/swsh9');
      const logo = await page.waitFor(
        () => {
          const img = document.querySelector('img.set-logo');
          return img && !img.classList.contains('img-hidden') && img.naturalWidth > 0
            ? { src: img.getAttribute('src'), sameOrigin: new URL(img.src).origin === location.origin, height: Math.round(img.getBoundingClientRect().height), natural: img.naturalHeight }
            : null;
        },
        { timeout: 60_000, what: 'the logo of Brilliant Stars' },
      );
      assert.match(logo.src, /\/data\/set-logos\/set-swsh9\.webp$/);
      assert.equal(logo.sameOrigin, true, "the logo is the app's own file");
      assert.ok(logo.height > 20 && logo.height <= 64, `the logo is ${logo.height} px high`);
      assert.ok(logo.natural <= 192, `the file is ${logo.natural} px high`);
      const fromTcgdex = await page.run(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\/(logo|symbol)\.(webp|png)/.test(n)));
      assert.deepEqual(fromTcgdex, [], 'no logo or symbol is asked of TCGdex');
    },
  },
  {
    name: 'Magic: a set shows its symbol from the files shipped with the app, and its code where Scryfall has none',
    async run({ page, base }) {
      await openApp(page, base, 'mtg', '#/sets');
      await waitForSets(page);
      // Far from the screen nothing has been asked for yet.
      const before = await badgeOf(page, 'lea');
      assert.deepEqual({ state: before.state, url: before.url }, { state: 'icon', url: '' }, 'Alpha, at the far end of the list, has not asked for its file');
      await scrollTo(page, 'xln');
      const icon = await page.waitFor(
        (sel) => {
          const el = document.querySelector(`${sel} .set-icon`);
          return el?.dataset.setIcon ? { url: el.dataset.setIcon, mask: getComputedStyle(el).webkitMaskImage || getComputedStyle(el).maskImage, colour: getComputedStyle(el).backgroundColor, w: el.getBoundingClientRect().width } : null;
        },
        { args: [rowOf('xln')], what: "Ixalan's symbol" },
      );
      assert.match(icon.url, /\/data\/mtg\/set-icons\/set-xln\.svg$/);
      assert.ok(icon.mask.includes('/data/mtg/set-icons/set-xln.svg'), `the file is the mask: ${icon.mask}`);
      assert.notEqual(icon.colour, 'rgba(0, 0, 0, 0)', 'it is painted in the colour of the text');
      assert.ok(icon.w > 20, 'it fills the badge');
      // The file is the app's own, and a drawing.
      const file = await page.run(async (url) => {
        const res = await fetch(url);
        return { ok: res.ok, sameOrigin: new URL(res.url).origin === location.origin, svg: (await res.text()).trimStart().startsWith('<svg') };
      }, icon.url);
      assert.deepEqual(file, { ok: true, sameOrigin: true, svg: true });
      // A set's promos carry the main set's symbol.
      await scrollTo(page, 'pxln');
      const promo = await page.waitFor((sel) => document.querySelector(`${sel} .set-icon`)?.dataset.setIcon, { args: [rowOf('pxln')], what: "the symbol of Ixalan's promos" });
      assert.match(promo, /\/set-icons\/set-xln\.svg$/);
      // World Championship Decks 1997 has no symbol at Scryfall: the code stands in, and no file is asked for.
      await scrollTo(page, 'wc97');
      assert.deepEqual(await badgeOf(page, 'wc97'), { state: 'text', text: 'WC97' });
      assert.equal(await page.run(overflowsSideways), false, 'the Sets list fits the phone width');
      // The set's own page carries the symbol in its top bar.
      await openApp(page, base, 'mtg', '#/sets/xln');
      const bar = await page.waitFor(() => document.querySelector('.topbar .set-icon, header .set-icon')?.dataset.setIcon, { timeout: 60_000, what: "the symbol on Ixalan's page" });
      assert.match(bar, /\/set-icons\/set-xln\.svg$/);
    },
  },
  {
    name: 'Yu-Gi-Oh!: a set shows the picture of its product from the files shipped with the app, and its code where there is none',
    async run({ page, base }) {
      await openApp(page, base, 'ygo', '#/sets');
      await waitForSets(page);
      await scrollTo(page, 'lob');
      const lob = await page.waitFor(
        (sel) => {
          const img = document.querySelector(`${sel} .set-badge img`);
          return img && !img.classList.contains('img-hidden') && img.naturalWidth > 0
            ? { src: img.getAttribute('src'), sameOrigin: new URL(img.src).origin === location.origin, side: Math.max(img.naturalWidth, img.naturalHeight) }
            : null;
        },
        { args: [rowOf('lob')], timeout: 30_000, what: 'the picture of Legend of Blue Eyes White Dragon' },
      );
      assert.match(lob.src, /\/data\/ygo\/set-art\/set-LOB\.webp$/);
      assert.equal(lob.sameOrigin, true, "the picture is the app's own file");
      assert.ok(lob.side > 60 && lob.side <= 132, `a small copy: ${lob.side} px`);
      // A set YGOPRODeck has no picture of shows its code.
      await scrollTo(page, 'dds');
      assert.deepEqual(await badgeOf(page, 'dds'), { state: 'text', text: 'DDS' });
      // YGOPRODeck is asked for no set picture.
      const asked = await page.run(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.includes('/images/sets/')));
      assert.deepEqual(asked, [], 'no set picture is asked of YGOPRODeck');
      assert.equal(await page.run(overflowsSideways), false, 'the Sets list fits the phone width');
    },
  },
  {
    name: 'In each game a set and the collection can be listed by rarity, rarest first',
    async run({ page, base }) {
      const headings = () => [...document.querySelectorAll('#main [data-rarity]')].map((e) => e.dataset.rarity);
      const choose = () => [...document.querySelectorAll('.chip')].find((c) => c.textContent.trim() === 'Rarity')?.click();
      for (const [game, set, first, last] of [
        ['mtg', 'm10', 'Mythic Rare', 'Common'],
        ['pokemon', 'base1', 'Rare', 'Common'],
        ['ygo', null, null, null],
      ]) {
        let id = set;
        await openApp(page, base, game, id ? `#/sets/${id}` : '#/sets');
        if (!id) {
          id = await page.run(async (g) => {
            const { loadCatalog } = await import('/src/data/catalog.ts');
            const index = await loadCatalog(g);
            return [...index.cardsBySet].find(([, cards]) => new Set(cards.map((c) => c.rarity)).size > 4)[0];
          }, game);
          await openApp(page, base, game, `#/sets/${encodeURIComponent(id)}`);
        }
        await page.waitFor(() => document.querySelectorAll('.card-grid .card-name').length > 0, { timeout: 60_000, what: `the cards of ${id}` });
        await page.run(choose);
        const shown = await page.waitFor(
          () => {
            const h = [...document.querySelectorAll('#main [data-rarity]')].map((e) => e.dataset.rarity);
            return h.length > 1 && h;
          },
          { what: `the rarities of ${id}` },
        );
        if (first) assert.equal(shown[0], first, `${game}: ${shown.join(', ')}`);
        if (last) assert.ok(shown.includes(last));
        assert.equal(await page.run(overflowsSideways), false, 'the set page fits the phone width');
        // Two cards of different rarity in the collection: the rarer one first.
        await page.run(
          async (g, setId) => {
            const { loadCatalog } = await import('/src/data/catalog.ts');
            const { adjustQty } = await import('/src/data/collection.ts');
            const { groupByRarity } = await import('/src/data/rarity.ts');
            const index = await loadCatalog(g);
            const groups = groupByRarity(g, index.cardsBySet.get(setId), (c) => c);
            await adjustQty(groups[1].items[0].id, 1);
            await adjustQty(groups[0].items[0].id, 2);
          },
          game,
          id,
        );
        await openApp(page, base, game, '#/collection');
        await page.waitFor(() => [...document.querySelectorAll('.chip')].some((c) => c.textContent.trim() === 'Rarity'), { what: 'the Rarity view' });
        await page.run(choose);
        await page.waitFor(() => document.querySelectorAll('#main [data-rarity]').length === 2, { what: 'the two rarities owned' });
        assert.deepEqual(await page.run(headings), shown.slice(0, 2));
        assert.equal(await page.run(overflowsSideways), false, 'the collection fits the phone width');
      }
    },
  },
];
