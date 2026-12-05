/**
 * Magic holds every paper card: the Vanguard card Maraxus (oversized, once left out) has its page and is
 * found by search, and a printing Scryfall has no picture of shows the drawn placeholder instead of asking
 * for an image. The List (reprints filed as a set of their own) is said to be what it is wherever it shows.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openApp, overflowsSideways } from './lib/app.mjs';

/** The first printing in the shipped catalog that is marked as having no picture (bit 2 of the marks). */
function pictureless() {
  const file = JSON.parse(fs.readFileSync(new URL('../public/data/mtg/catalog.json', import.meta.url), 'utf8'));
  const p = file.printings.find((row) => (row[6] ?? 0) & 2);
  assert.ok(p, 'the catalog has a printing without a picture');
  return { id: `mtg:${file.sets[p[1]].id}-${p[2]}`, name: file.cards[p[0]].name };
}

const facts = () => Object.fromEntries([...document.querySelectorAll('.facts dt')].map((dt) => [dt.textContent.trim(), dt.nextElementSibling?.textContent.trim()]));

export default [
  {
    name: 'Magic has the Vanguard card Maraxus, marked as an oversized extra',
    async run({ page, base }) {
      await openApp(page, base, 'mtg', '#/card/mtg:pvan-104');
      await page.waitFor(() => document.querySelector('#main')?.innerText.includes('Maraxus'), { timeout: 60_000, what: 'the card page of Maraxus' });
      const f = await page.run(facts);
      assert.equal(f.Kind, 'Vanguard (not a deck card)');
      assert.equal(f.Type, 'Vanguard');
      assert.equal(f.Printing, 'Oversized');
      assert.equal(f.Printings, '1');
      assert.equal(await page.run(() => document.querySelector('#main').innerText.includes('Vanguard Series')), true, 'its set is named');
      const src = await page.waitFor(() => [...document.querySelectorAll('#main img')].map((i) => i.currentSrc || i.src).find((s) => s.includes('5724de5d-0a43-4b83-89cc-2d87a658964a')), { what: 'its picture from Scryfall' });
      assert.match(src, /^https:\/\/cards\.scryfall\.io\//);
      assert.equal(await page.run(overflowsSideways), false, 'the card page fits the phone width');
    },
  },
  {
    name: 'Magic search finds Maraxus the Vanguard card beside Maraxus of Keld',
    async run({ page, base }) {
      await openApp(page, base, 'mtg', '#/search?q=maraxus');
      const names = await page.waitFor(
        () => {
          const n = [...document.querySelectorAll('.card-grid .card-name')].map((e) => e.textContent.trim());
          return n.length >= 2 && n;
        },
        { timeout: 60_000, what: 'the search results for maraxus' },
      );
      assert.ok(names.includes('Maraxus'), `Maraxus is among ${names.join(', ')}`);
      assert.ok(names.includes('Maraxus of Keld'), 'and so is the creature');
      // "Other" is offered as a kind, and holds the Vanguard card but not the creature.
      await page.run(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Filters')).click());
      await page.waitFor(() => !!document.querySelector('.filters'), { what: 'the filters' });
      await page.run(() => [...document.querySelectorAll('.filters button')].find((c) => c.textContent.trim() === 'Other').click());
      const others = await page.waitFor(
        () => {
          const n = [...document.querySelectorAll('.card-grid .card-name')].map((e) => e.textContent.trim());
          return n.length >= 1 && !n.includes('Maraxus of Keld') && n;
        },
        { what: 'the results under Other' },
      );
      assert.deepEqual(others, ['Maraxus']);
    },
  },
  {
    name: 'A Magic printing with no picture shows the placeholder and asks for no image',
    async run({ page, base }) {
      const card = pictureless();
      await openApp(page, base, 'mtg', `#/card/${card.id}`);
      await page.waitFor((name) => document.querySelector('#main')?.innerText.includes(name), { args: [card.name], timeout: 60_000, what: `the card page of ${card.name} (${card.id})` });
      const state = await page.run(() => {
        // The card's own picture, not the tiles of its other printings further down.
        const art = document.querySelector('.card-detail-art');
        return { back: !!art.querySelector('.card-back'), scryfall: art.querySelectorAll('img').length };
      });
      assert.equal(state.back, true, 'the drawn card back stands in');
      assert.equal(state.scryfall, 0, 'no image is asked for');
      assert.match((await page.run(() => Object.fromEntries([...document.querySelectorAll('.facts dt')].map((dt) => [dt.textContent.trim(), dt.nextElementSibling?.textContent.trim()])))).Printings, /^\d+$/);
    },
  },
  {
    name: 'Magic says what The List is: in the Sets list, on its set page and on both printings of a card',
    async run({ page, base }) {
      const mark = 'a small planeswalker symbol in the bottom-left corner';
      await openApp(page, base, 'mtg', '#/sets');
      const meta = await page.waitFor(() => document.querySelector('a.set-row[href$="/sets/plst"] .set-row-meta')?.textContent.trim(), { timeout: 60_000, what: 'The List in the Sets list' });
      assert.match(meta, /^PLST · 2020 · [\d,]+ cards · reprints of older cards$/);
      // An ordinary set carries no such tag.
      assert.match(await page.run(() => document.querySelector('a.set-row[href$="/sets/xln"] .set-row-meta').textContent.trim()), /cards$/);
      assert.equal(await page.run(overflowsSideways), false, 'the Sets list fits the phone width');

      await openApp(page, base, 'mtg', '#/sets/plst');
      const note = await page.waitFor(() => document.querySelector('.set-note')?.textContent.trim(), { timeout: 60_000, what: "the note on The List's page" });
      assert.match(note, /^Reprints of cards from older sets/);
      assert.ok(note.includes(mark), 'it says how a List card is told apart');
      assert.equal(await page.run(overflowsSideways), false, 'the set page fits the phone width');

      // The List's printing names the one it reprints, and links to it.
      await openApp(page, base, 'mtg', '#/card/mtg:plst-XLN-91');
      await page.waitFor(() => !!document.querySelector('.facts [data-list-note]'), { timeout: 60_000, what: 'the card page of the List printing' });
      assert.equal((await page.run(facts)).Reprint, `From The List: a reprint of Ixalan 91. It looks like the original printing and has ${mark}.`);
      assert.equal(await page.run(() => document.querySelector('.facts [data-list-note] a').getAttribute('href')), '#/card/mtg:xln-91');
      assert.equal(await page.run(overflowsSideways), false, 'the card page fits the phone width');

      // And the original points back at it.
      await page.run(() => document.querySelector('.facts [data-list-note] a').click());
      await page.waitFor(() => document.querySelector('.facts [data-list-note] a')?.getAttribute('href') === '#/card/mtg:plst-XLN-91', { what: 'the original printing, linking to the List one' });
      const f = await page.run(facts);
      assert.equal(f['The List'], `Reprinted on The List. A copy with ${mark} is that printing.`);
      assert.equal(f.Reprint, undefined);

      // A set without a note shows none.
      await openApp(page, base, 'mtg', '#/sets/xln');
      await page.waitFor(() => document.querySelectorAll('.card-grid .card-name').length > 0, { timeout: 60_000, what: 'the cards of Ixalan' });
      assert.equal(await page.run(() => !!document.querySelector('.set-note')), false);
    },
  },
];
