/**
 * Animations and effects: a card's picture travels between its tile and its page, the picture leans
 * after the pointer (and is left alone in Magic), a first copy throws sparks, the last card of a set
 * brings the banner and confetti, and the switch in Settings turns all of it off.
 */
import assert from 'node:assert/strict';
import { openApp } from './lib/app.mjs';

const SETS = { pokemon: 'base1', ygo: 'lob', mtg: 'xln' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Scroll the list, then go to a card (tap a tile) or back, and report what moved while the page changed. */
const travel = async (act) => {
  const main = () => document.querySelector('#main');
  // Where a tile's picture is under the sticky top bar. The bar itself can grow between two looks (a set's logo
  // arrives when the network gets to it), which moves the list on the screen and not under the bar.
  const top = (id) => {
    const r = main().querySelector(`.card-tile[data-card="${CSS.escape(id)}"] .card-art`)?.getBoundingClientRect();
    return r ? Math.round(r.top - main().firstElementChild.getBoundingClientRect().bottom) : null;
  };
  const seen = new Set();
  let nav = null;
  if (act === 'open') {
    const line = main().firstElementChild.getBoundingClientRect().bottom;
    const tile = [...main().querySelectorAll('.card-tile')].find((t) => {
      const r = t.getBoundingClientRect();
      return r.top > line + 40 && r.left > 150;
    });
    window.__card = tile.dataset.card;
    window.__top = top(window.__card);
    tile.click();
  } else history.back();
  const gone = () => (act === 'open' ? location.hash.includes('/card/') : !location.hash.includes('/card/'));
  const t0 = performance.now();
  // Until the page has changed and nothing of the transition is left (a slow machine takes its time over a long list).
  while (performance.now() - t0 < 15_000) {
    await new Promise((r) => setTimeout(r, 16));
    nav = document.documentElement.dataset.nav ?? nav;
    const now = document.getAnimations().map((a) => a.effect?.pseudoElement).filter((p) => p?.startsWith('::view-transition'));
    for (const p of now) seen.add(p);
    if (gone() && seen.size && !now.length && !document.documentElement.dataset.nav) break;
  }
  await new Promise((r) => setTimeout(r, 120));
  return {
    hash: location.hash,
    card: window.__card,
    nav,
    seen: [...seen].sort(),
    left: [...document.querySelectorAll('[style*="view-transition-name"], [style*="content-visibility"]')].length,
    navLeft: document.documentElement.dataset.nav ?? null,
    arrival: main().dataset.arrival ?? null,
    topBefore: window.__top,
    topNow: act === 'open' ? null : top(window.__card),
  };
};

const lean = async () => {
  const holo = document.querySelector('.holo');
  const r = holo.getBoundingClientRect();
  holo.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX: r.right - 20, clientY: r.top + 40, bubbles: true }));
  await new Promise((res) => setTimeout(res, 500));
  const style = getComputedStyle(holo);
  return { cls: holo.className, tilt: Number(holo.style.getPropertyValue('--tilt')), transform: style.transform, shadow: style.boxShadow, layers: holo.querySelectorAll('.holo-glare, .holo-foil, .holo-sweep').length };
};

const travelCheck = (game, label) => ({
  name: `${label}: a card's picture travels to its page and back to its tile, and the list is where it was`,
  async run({ page, base }) {
    await openApp(page, base, game, `#/sets/${SETS[game]}`);
    await page.waitFor(() => document.querySelectorAll('.card-grid .card-tile').length > 30, { timeout: 60_000, what: 'the cards of the set' });
    assert.equal(await page.run(() => document.documentElement.hasAttribute('data-fx')), true, 'effects are on for a new install');
    await page.run(() => (document.querySelector('#main').scrollTop = 900));
    await sleep(400);

    const there = await page.run(travel, 'open');
    assert.equal(there.hash, `#/card/${there.card}`);
    assert.equal(there.nav, 'forward');
    for (const part of ['::view-transition-group(card-art)', '::view-transition-new(card-art)', '::view-transition-old(card-art)', '::view-transition-new(root)', '::view-transition-old(root)'])
      assert.ok(there.seen.includes(part), `${part} while the card opens (saw ${there.seen.join(' ')})`);
    assert.equal(there.left, 0, 'no transition name is left on the card page');
    assert.equal(there.navLeft, null);

    // The picture leans after a mouse, with a glare over it; a Magic picture is left as Scryfall serves it, and only its shadow moves.
    const leaned = await page.run(lean);
    assert.ok(leaned.tilt > 0.5, `the picture follows the pointer (${leaned.tilt})`);
    assert.notEqual(leaned.shadow, 'none');
    if (game === 'mtg') {
      assert.match(leaned.cls, /holo-plain/);
      assert.equal(leaned.transform, 'none', 'a Magic picture is not turned');
      assert.equal(leaned.layers, 0, 'nothing is drawn over a Magic picture');
    } else {
      assert.doesNotMatch(leaned.cls, /holo-plain/);
      assert.match(leaned.transform, /^matrix3d/);
      assert.equal(leaned.layers, 3);
    }

    const back = await page.run(travel, 'back');
    assert.equal(back.hash, `#/sets/${SETS[game]}`);
    assert.equal(back.nav, 'back');
    for (const part of ['::view-transition-group(card-art)', '::view-transition-new(card-art)', '::view-transition-old(card-art)'])
      assert.ok(back.seen.includes(part), `${part} on the way back (saw ${back.seen.join(' ')})`);
    assert.equal(back.left, 0, 'no transition name or forced rendering is left on the list');
    assert.equal(back.arrival, 'revisit');
    assert.ok(Math.abs(back.topNow - back.topBefore) <= 2, `the tile is back where it was under the top bar (${back.topBefore} → ${back.topNow})`);
  },
});

/** Own every card of the smallest set of at least five cards but one, and open that one's page. */
const almostComplete = async (game) => {
  const { loadCatalog } = await import('/src/data/catalog.ts');
  const col = await import('/src/data/collection.ts');
  const index = await loadCatalog(game);
  const [setId, cards] = [...index.cardsBySet].filter(([, c]) => c.length >= 5).sort((a, b) => a[1].length - b[1].length || a[0].localeCompare(b[0]))[0];
  for (const c of cards.slice(1)) await col.setQty(c.id, 1);
  location.hash = `#/card/${cards[0].id}`;
  return { set: index.setsById.get(setId).name, cards: cards.length };
};
const plus = () => document.querySelector('.stepper-lg [aria-label="Add one"]').click();
const fx = () => ({
  sparks: document.querySelectorAll('.fx-spark').length,
  confetti: document.querySelectorAll('.fx-confetti').length,
  banner: document.querySelector('.fx-banner')?.textContent ?? null,
  bump: !!document.querySelector('.owned-status.fx-bump'),
  owned: document.querySelector('.owned-status')?.textContent.trim(),
  foil: !!document.querySelector('.holo.holo-owned'),
});

export default [
  travelCheck('pokemon', 'Pokémon'),
  travelCheck('ygo', 'Yu-Gi-Oh!'),
  travelCheck('mtg', 'Magic'),
  {
    name: "Pokémon: a first copy throws sparks, a set's last card brings the banner and confetti, and another copy brings nothing",
    async run({ page, base }) {
      await openApp(page, base, 'pokemon', '#/sets');
      const seeded = await page.run(almostComplete, 'pokemon');
      await page.waitFor(() => !!document.querySelector('.stepper-lg') && !!document.querySelector('.holo'), { what: 'the card page' });
      assert.equal((await page.run(fx)).foil, false, 'no foil on a card that is not owned');

      await page.run(plus);
      const first = await page.waitFor(() => (document.querySelector('.fx-banner') && document.querySelectorAll('.fx-confetti').length ? true : null), { what: 'the banner and the confetti' }).then(() => page.run(fx));
      assert.equal(first.banner, `Set complete: ${seeded.set}`);
      assert.ok(first.sparks >= 10, `sparks out of the button (${first.sparks})`);
      assert.ok(first.confetti >= 40, `confetti (${first.confetti})`);
      assert.equal(first.owned, '1 copy');
      assert.equal(first.bump, true, 'the count bumps when it changes');
      assert.equal(first.foil, true, 'an owned card has foil in it');

      // Everything that was added removes itself.
      await page.waitFor(() => !document.querySelector('.fx-layer') && !document.querySelector('.fx-banner'), { timeout: 8000, what: 'the celebration to clear' });
      await page.run(plus);
      await page.waitFor(() => document.querySelector('.owned-status')?.textContent.trim() === '2 copies', { what: 'the second copy' });
      await sleep(400);
      const second = await page.run(fx);
      assert.deepEqual([second.sparks, second.confetti, second.banner], [0, 0, null], 'a second copy is not celebrated');
    },
  },
  {
    name: 'Pokémon: the switch in Settings turns animations and effects off, and the news of a finished set still shows',
    async run({ page, base }) {
      await openApp(page, base, 'pokemon', '#/settings');
      const state = await page.waitFor(() => {
        const input = document.querySelector('input[data-setting="motion"]');
        return input ? { checked: input.checked, label: input.closest('label, .setting-row, .switch-row')?.innerText.replace(/\s+/g, ' ').trim() ?? '' } : null;
      }, { what: 'the Animations and effects switch' });
      assert.equal(state.checked, true);
      assert.match(state.label, /Animations and effects/);
      await page.run(() => document.querySelector('input[data-setting="motion"]').click());
      await page.waitFor(() => !document.documentElement.hasAttribute('data-fx'), { what: 'effects to go off' });
      assert.equal(await page.run(() => JSON.parse(localStorage.getItem('cardcodex.settings')).motion), false);

      // No page transition: the change of page is made at once.
      const moved = await page.run(async () => {
        let started = 0;
        const orig = document.startViewTransition.bind(document);
        document.startViewTransition = (cb) => (started++, orig(cb));
        location.hash = '#/sets';
        await new Promise((r) => setTimeout(r, 400));
        return { started, nav: document.documentElement.dataset.nav ?? null, hash: location.hash };
      });
      assert.deepEqual(moved, { started: 0, nav: null, hash: '#/sets' });

      const seeded = await page.run(almostComplete, 'pokemon');
      await page.waitFor(() => !!document.querySelector('.stepper-lg') && !!document.querySelector('.holo'), { what: 'the card page' });
      const still = await page.run(() => {
        const holo = document.querySelector('.holo');
        holo.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX: 300, clientY: 200, bubbles: true }));
        return { transform: getComputedStyle(holo).transform, glare: getComputedStyle(holo.querySelector('.holo-glare')).display };
      });
      assert.deepEqual(still, { transform: 'none', glare: 'none' });
      await page.run(plus);
      await page.waitFor(() => !!document.querySelector('.fx-banner'), { what: 'the banner' });
      const off = await page.run(fx);
      assert.equal(off.banner, `Set complete: ${seeded.set}`);
      assert.deepEqual([off.sparks, off.confetti], [0, 0]);
      assert.equal(await page.run(() => getComputedStyle(document.querySelector('.fx-banner')).animationName), 'none');

      // And it stays off after a reload.
      await page.leave(() => location.reload());
      await page.waitFor(() => document.readyState === 'complete' && !!document.querySelector('#main'), { what: 'the reload' });
      assert.equal(await page.run(() => document.documentElement.hasAttribute('data-fx')), false);
    },
  },
];
