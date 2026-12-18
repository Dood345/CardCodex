/**
 * The small picture beside each set: a symbol from TCGdex (Pokémon), a symbol shipped with the app
 * (Magic), the product's picture (Yu-Gi-Oh!), and the set code where there is none.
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
    name: 'Pokémon: the symbol of a set far down the list is asked for once the list is scrolled to it',
    async run({ page, base }) {
      await openApp(page, base, 'pokemon', '#/sets');
      await waitForSets(page);
      // Brilliant Stars is some sixty sets down: off the first screen by several thousand pixels.
      assert.ok((await scrollTo(page, 'swsh9')) > 2000, 'the list scrolled a long way');
      // With the network it becomes the picture; without it (a closed-off test machine) the request fails and the
      // set code stands in. Either way the picture was asked for: the bug left the shimmer for good.
      const settled = await page.waitFor(
        (sel) => {
          const badge = document.querySelector(`${sel} .set-badge`);
          return !badge.querySelector('.img-skeleton') && (badge.querySelector('img') ? 'picture' : 'text');
        },
        { args: [rowOf('swsh9')], timeout: 30_000, what: 'the symbol of Brilliant Stars to be asked for' },
      );
      assert.ok(['picture', 'text'].includes(settled));
      // Every set on screen is past its shimmer too, or on its way: its picture is asked for, not waiting to be seen.
      const waiting = await page.waitFor(
        () => {
          const stuck = [...document.querySelectorAll('.set-row')].filter((row) => {
            const r = row.getBoundingClientRect();
            const img = row.querySelector('.set-badge img');
            return r.bottom > 80 && r.top < innerHeight - 80 && row.querySelector('.img-skeleton') && img && img.loading !== 'eager';
          });
          return stuck.length === 0 ? 'none' : null;
        },
        { timeout: 30_000, what: 'every symbol on screen to be asked for' },
      );
      assert.equal(waiting, 'none');
      // A symbol TCGdex has only as a PNG (Vivid Voltage) is asked for as one.
      await scrollTo(page, 'swsh4');
      const viv = await page.waitFor((sel) => document.querySelector(`${sel} .set-badge img`)?.getAttribute('src') ?? document.querySelector(`${sel} .set-badge`)?.textContent.trim(), {
        args: [rowOf('swsh4')],
        what: 'the badge of Vivid Voltage',
      });
      assert.ok(viv === 'VIV' || viv.endsWith('/swsh/swsh4/symbol.png'), `Vivid Voltage shows its PNG symbol (or its code without the network): ${viv}`);
      assert.equal(await page.run(overflowsSideways), false, 'the Sets list fits the phone width');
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
    name: "Yu-Gi-Oh!: a set shows the picture of its product, and its code where there is none",
    async run({ page, base }) {
      await openApp(page, base, 'ygo', '#/sets');
      // A mirror on this machine that has no pictures: the check sees what is asked for and asks YGOPRODeck for nothing.
      const mirror = `${base}/e2e-no-pictures`;
      await page.leave((m) => {
        const s = JSON.parse(localStorage.getItem('cardcodex.settings') || '{}');
        s.ygoImageBase = m;
        localStorage.setItem('cardcodex.settings', JSON.stringify(s));
        location.reload();
      }, mirror);
      await waitForSets(page);
      await scrollTo(page, 'lob');
      const asked = await page.waitFor((url) => performance.getEntriesByType('resource').some((e) => e.name === url) && url, {
        args: [`${mirror}/sets/LOB.jpg`],
        timeout: 30_000,
        what: 'the picture of Legend of Blue Eyes White Dragon to be asked for',
      });
      assert.equal(asked, `${mirror}/sets/LOB.jpg`);
      // The mirror has no such picture, so the set code stands in.
      const lob = await page.waitFor((sel) => {
        const badge = document.querySelector(`${sel} .set-badge`);
        return !badge.querySelector('.img-skeleton') && !badge.querySelector('img') && badge.textContent.trim();
      }, { args: [rowOf('lob')], what: 'the set code to stand in for a missing picture' });
      assert.equal(lob, 'LOB');
      // A set YGOPRODeck has no picture of asks for none.
      await scrollTo(page, 'dds');
      assert.deepEqual(await badgeOf(page, 'dds'), { state: 'text', text: 'DDS' });
      assert.equal(await page.run((url) => performance.getEntriesByType('resource').some((e) => e.name === url), `${mirror}/sets/DDS.jpg`), false, 'no picture is asked for where there is none');
      assert.equal(await page.run(overflowsSideways), false, 'the Sets list fits the phone width');
    },
  },
];
