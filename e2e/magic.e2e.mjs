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
  {
    name: 'Magic scan: a card that is also on The List is offered as the List copy, and a card that is not is asked nothing',
    async run({ page, base }) {
      // The scanner's result for the text a card prints, put on the Scan tab as a scanned photo: no camera, no OCR.
      const scan = (texts) =>
        page.run(async (lines) => {
          const { loadCatalog } = await import('/src/data/catalog.ts');
          const { mtg } = await import('/src/games/mtg/index.tsx');
          const { patchScanSession } = await import('/src/pages/scan/session.ts');
          const matcher = mtg.createMatcher(await loadCatalog('mtg'));
          const results = matcher.scanLines(lines.map((text, i) => ({ text, bbox: { x: 40, y: 40 + i * 300, w: 300, h: 24 }, confidence: 0.9 })));
          const url = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
          patchScanSession({ still: { url, w: 600, h: 840, results, busy: false, lineCount: lines.length, source: 'file' } });
          return results.map((r) => r.card.id);
        }, texts);

      await openApp(page, base, 'mtg', '#/scan');
      // Ixalan's Bishop of the Bloodstained, as printed: the List copy prints the same lines.
      assert.deepEqual(await scan(['Bishop of the Bloodstained', '091/279 U', 'XLN • EN']), ['mtg:xln-91']);
      const twin = await page.waitFor(
        () => {
          const el = document.querySelector('[data-scan-twin]');
          return el && { id: el.dataset.scanTwin, ask: el.querySelector('.cand-ask').textContent.trim(), sub: el.querySelector('.cand-sub').textContent.trim() };
        },
        { what: 'the question about the List copy' },
      );
      assert.equal(twin.id, 'mtg:plst-XLN-91');
      assert.equal(twin.ask, 'Is there a small planeswalker symbol in the bottom-left corner? Then it is the copy from The List:');
      assert.equal(twin.sub, 'The List · XLN-91');
      assert.equal(await page.run(() => document.querySelector('.scan-candidate .cand-sub').textContent.includes('Ixalan')), true, 'the original is the first answer');
      // The List copy is asked about once: not again among the other printings.
      assert.equal(await page.run(() => [...document.querySelectorAll('.cand-runner .cand-sub')].filter((e) => e.textContent.startsWith('The List')).length), 1);
      assert.equal(await page.run(overflowsSideways), false, 'the Scan tab fits the phone width');

      // Tapping it adds the List printing, not the original.
      await page.run(() => document.querySelector('[data-scan-twin] .cand-runner').click());
      const owned = await page.waitFor(
        async () => {
          const { db } = await import('/src/data/db.ts');
          const rows = (await db.collection.toArray()).filter((e) => e.qty > 0).map((e) => e.cardId);
          return rows.length > 0 && rows;
        },
        { what: 'the card to be added' },
      );
      assert.deepEqual(owned, ['mtg:plst-XLN-91']);

      // A printing The List never reprinted: no question.
      const plain = await page.run(async () => {
        const { loadCatalog } = await import('/src/data/catalog.ts');
        const index = await loadCatalog('mtg');
        const c = index.cardsBySet.get('xln').find((x) => /^\d+$/.test(x.num) && !x.kind && !index.cardsById.has(`mtg:plst-XLN-${x.num}`));
        return { name: c.name, num: c.num, id: c.id };
      });
      assert.deepEqual(await scan([plain.name, `${plain.num.padStart(3, '0')}/279 C`, 'XLN • EN']), [plain.id]);
      await page.waitFor((name) => document.querySelector('.scan-candidate .cand-name')?.textContent.trim() === name, { args: [plain.name], what: `the scan of ${plain.name}` });
      assert.equal(await page.run(() => !!document.querySelector('[data-scan-twin]')), false);
    },
  },
  {
    name: 'Magic scan: an early core-set card is narrowed by its artist credit, the look-alikes say how they differ, and every printing can be picked',
    async run({ page, base }) {
      await openApp(page, base, 'mtg', '#/scan');
      // What a Revised Wall of Swords prints, the mana cost read onto the name line: Unlimited, Beta and Alpha print the same.
      const ids = await page.run(async () => {
        const { loadCatalog } = await import('/src/data/catalog.ts');
        const { mtg } = await import('/src/games/mtg/index.tsx');
        const { patchScanSession } = await import('/src/pages/scan/session.ts');
        const matcher = mtg.createMatcher(await loadCatalog('mtg'));
        const lines = ['Wall of Swords 3', 'Summon Wall', 'Flying', 'Illus. © Mark Tedin', '3/5'];
        const results = matcher.scanLines(lines.map((text, i) => ({ text, bbox: { x: 40, y: 40 + i * 150, w: 300, h: 24 }, confidence: 0.9 })));
        const url = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
        patchScanSession({ still: { url, w: 600, h: 840, results, busy: false, lineCount: lines.length, source: 'file' } });
        return { best: results[0].card.id, confident: results[0].confident, runners: results[0].alternatives.slice(0, 3).map((a) => a.card.id) };
      });
      assert.deepEqual(ids, { best: 'mtg:3ed-43', confident: false, runners: ['mtg:2ed-43', 'mtg:leb-43', 'mtg:lea-42'] });

      const shown = await page.waitFor(
        () => {
          const text = (sel) => [...document.querySelectorAll(sel)].map((e) => e.textContent.trim());
          const all = document.querySelector('[data-all-printings-open]');
          return all && { ask: text('[data-ask-printing]'), tells: text('.scan-bottom [data-printing-tell]'), runners: text('.cand-runner .cand-printing'), all: all.textContent.trim() };
        },
        { what: 'the scan of Wall of Swords' },
      );
      assert.equal(shown.ask.length, 1, 'the choice of printing is put to the user');
      assert.deepEqual(shown.runners, ['Unlimited Edition · 43', 'Limited Edition Beta · 43', 'Limited Edition Alpha · 42']);
      assert.deepEqual(shown.tells, [
        'White border, pale colours, a flat frame, no date at the bottom',
        'White border, deep colours, a bevelled edge around the frame',
        'Black border, ordinary corners',
        'Black border, corners rounder than on any later printing',
      ]);
      const total = Number(/^All (\d+) printings of Wall of Swords$/.exec(shown.all)?.[1]);
      assert.ok(total >= 23, `every printing is counted: ${shown.all}`);
      assert.equal(await page.run(overflowsSideways), false, 'the Scan tab fits the phone width');

      // The sheet holds them all: the scanner's guesses, then the rest.
      await page.run(() => document.querySelector('[data-all-printings-open]').click());
      const sheet = await page.waitFor(
        () => {
          const el = document.querySelector('.sheet [data-all-printings]');
          return el && { guesses: document.querySelectorAll('.sheet .correction-body .scan-candidate').length, others: el.querySelectorAll('.scan-candidate').length, label: el.querySelector('.scan-section-label').textContent.trim() };
        },
        { what: 'the other printings in the sheet' },
      );
      assert.equal(sheet.guesses + sheet.others, total);
      assert.equal(sheet.label, `The other ${sheet.others} printings of Wall of Swords`);

      // A year narrows them: Fifth Edition is one of the two printings of 1997, and says how it is told.
      await page.run(() => {
        const input = document.querySelector('.sheet .search-input');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '1997');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const narrowed = await page.waitFor(
        () => {
          const rows = [...document.querySelectorAll('.sheet [data-all-printings] .scan-candidate')];
          return rows.length === 2 && rows.map((r) => ({ id: r.dataset.printing, tell: r.querySelector('[data-printing-tell]')?.textContent.trim() ?? null }));
        },
        { what: 'the printings of 1997' },
      );
      assert.deepEqual(narrowed, [
        { id: 'mtg:por-37', tell: null },
        { id: 'mtg:5ed-67', tell: 'White border, "© 1997" at the bottom' },
      ]);
      assert.equal(await page.run(() => document.querySelector('.sheet').scrollWidth > document.querySelector('.sheet').clientWidth), false, 'the sheet fits the phone width');

      // Picking one adds that printing.
      await page.run(() => document.querySelector('.sheet [data-printing="mtg:5ed-67"]').click());
      const owned = await page.waitFor(
        async () => {
          const { db } = await import('/src/data/db.ts');
          const rows = (await db.collection.toArray()).filter((e) => e.qty > 0).map((e) => e.cardId);
          return rows.length > 0 && rows;
        },
        { what: 'the card to be added' },
      );
      assert.deepEqual(owned, ['mtg:5ed-67']);

      // The card pages of the two the user could not tell apart say what to look at.
      await openApp(page, base, 'mtg', '#/card/mtg:3ed-43');
      await page.waitFor(() => !!document.querySelector('.facts [data-printing-tell]'), { timeout: 60_000, what: 'the Revised card page' });
      assert.equal((await page.run(facts))['Told apart by'], 'White border, pale colours, a flat frame, no date at the bottom.');
      await openApp(page, base, 'mtg', '#/card/mtg:2ed-43');
      await page.waitFor(() => !!document.querySelector('.facts [data-printing-tell]'), { timeout: 60_000, what: 'the Unlimited card page' });
      assert.equal((await page.run(facts))['Told apart by'], 'White border, deep colours, a bevelled edge around the frame.');
      assert.equal(await page.run(overflowsSideways), false, 'the card page fits the phone width');
    },
  },
  {
    name: 'Magic scan: the sets to scan from are chosen before scanning, kept, and come first; a photo is read strip by strip',
    async run({ page, base }) {
      await openApp(page, base, 'mtg', '#/scan');
      const label = () => document.querySelector('[data-scan-sets]')?.textContent.trim();
      assert.equal(await page.waitFor(label, { what: 'the button for the sets' }), 'Set: Any set ▾');
      await page.run(() => document.querySelector('[data-scan-sets]').click());
      const first = await page.waitFor(() => { const r = [...document.querySelectorAll('.sheet [data-scan-set]')]; return r.length > 6 && r.slice(0, 6).map((e) => e.dataset.scanSet); }, { what: 'the list of sets' });
      assert.deepEqual(first, ['lea', 'leb', '2ed', '3ed', '4ed', '5ed'], 'the sets without a symbol are on top');
      // Once the sheet has slid up, Done is in view without scrolling through the sets.
      await page.waitFor(
        () => {
          const r = [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === 'Done').getBoundingClientRect();
          return r.top >= 0 && r.bottom <= window.innerHeight;
        },
        { what: 'Done to be in view' },
      );
      assert.equal(await page.run(() => document.querySelector('.sheet').scrollWidth > document.querySelector('.sheet').clientWidth), false, 'the sheet fits the phone width');
      await page.run(() => {
        const input = document.querySelector('.sheet .search-input');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'unlimited');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.waitFor(() => { const r = [...document.querySelectorAll('.sheet [data-scan-set]')]; return r.length > 0 && r.length < 4 && r.some((e) => e.dataset.scanSet === '2ed'); }, { what: 'the sets called unlimited' });
      await page.run(() => document.querySelector('.sheet [data-scan-set="2ed"]').click());
      await page.waitFor(() => document.querySelector('.sheet [data-scan-set="2ed"]').getAttribute('aria-checked') === 'true', { what: 'Unlimited to be ticked' });
      await page.run(() => [...document.querySelectorAll('.sheet button')].find((b) => b.textContent.trim() === 'Done').click());
      assert.equal(await page.waitFor(label, { what: 'the button for the sets' }), 'Set: Unlimited Edition ▾');
      await openApp(page, base, 'mtg', '#/scan');
      assert.equal(await page.waitFor(label, { what: 'the button after a restart' }), 'Set: Unlimited Edition ▾', 'the choice is kept');

      // A drawn card (no camera, a text engine that says what each strip holds), through the reader the app uses on photos.
      const read = (sets) =>
        page.run(async (chosen) => {
          const { loadCatalog } = await import('/src/data/catalog.ts');
          const { mtg } = await import('/src/games/mtg/index.tsx');
          const { canvasPicture } = await import('/src/scanner/picture.ts');
          const { buildSheet, MTG_STRIPS } = await import('/src/scanner/mtg/strips.ts');
          const card = document.createElement('canvas');
          card.width = 1000;
          card.height = 1397;
          const g = card.getContext('2d');
          g.fillStyle = '#f4f4ef';
          g.fillRect(0, 0, 1000, 1397);
          g.fillStyle = '#b9a98a';
          g.fillRect(45, 45, 910, 1307);
          const guide = { x: 0, y: 0, w: 1000, h: 1397 };
          const say = { title: 'Wall of Swords', type: 'Summon Wall', text: 'Flying', bottom: 'Illus. © Mark Tedin' };
          // The engine answers in the sheet's own pixels: one line in the middle of each strip.
          const plain = canvasPicture(card, { recognize: async () => [] });
          const { parts } = await buildSheet(MTG_STRIPS, guide, plain, (r, w) => plain.sample(r, w));
          const lines = parts.map((p) => ({ text: say[p.id], bbox: { x: 60, y: p.y + p.h / 2 - 20, w: 500, h: 40 }, confidence: 0.9 }));
          let sheets = 0;
          const picture = canvasPicture(card, { engine: 'test', recognize: async (c) => (sheets++, c.width > 0 ? lines : []) });
          const matcher = mtg.createMatcher(await loadCatalog('mtg'));
          matcher.chooseSets(chosen);
          const [hit] = await matcher.readCard(picture, guide);
          return { id: hit?.card.id, sheets, name: hit?.card.name, others: hit?.alternatives.slice(0, 3).map((a) => a.card.id), evidence: hit?.evidence };
        }, sets);
      const any = await read([]);
      assert.equal(any.name, 'Wall of Swords');
      assert.equal(any.sheets, 1, 'the text engine runs once');
      assert.equal(any.id, 'mtg:3ed-43', `Revised, the common one of those that read alike: ${JSON.stringify(any)}`);
      assert.equal((await read(['2ed'])).id, 'mtg:2ed-43');

      // Another game asks for no set.
      await openApp(page, base, 'pokemon', '#/scan');
      assert.equal(await page.run(() => !!document.querySelector('[data-scan-sets]')), false);
    },
  },
  {
    name: 'Snap a card: the picture kept is the one on screen at the press, whatever the camera shows a moment later',
    async run({ page, base }) {
      await openApp(page, base, 'mtg', '#/scan');
      await page.run(() => {
        // A camera that is a canvas: a red square in the middle, which the hand moves away as soon as the shutter is pressed.
        const c = document.createElement('canvas');
        c.width = 1440;
        c.height = 1920;
        window.__at = [620, 860];
        setInterval(() => {
          const g = c.getContext('2d');
          g.fillStyle = '#777';
          g.fillRect(0, 0, 1440, 1920);
          g.fillStyle = '#f00';
          g.fillRect(...window.__at, 200, 200);
        }, 30);
        navigator.mediaDevices.getUserMedia = async () => c.captureStream(30);
        window.__photos = 0;
        if (window.ImageCapture) window.ImageCapture.prototype.takePhoto = () => (window.__photos++, Promise.reject(new Error('no photo')));
        [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Start camera').click();
      });
      await page.waitFor(() => !!document.querySelector('.snap-guide') && !document.querySelector('.shutter').disabled, { what: 'the camera' });
      await new Promise((r) => setTimeout(r, 400));
      const view = await page.run(() => {
        const v = document.querySelector('.scan-view').getBoundingClientRect();
        document.querySelector('.shutter').click();
        setTimeout(() => (window.__at = [100, 100]), 450);
        return { w: v.width, h: v.height };
      });
      const kept = await page.waitFor(
        async () => {
          const img = document.querySelector('.scan-still');
          if (!img?.naturalWidth) return null;
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          const px = g.getImageData(0, 0, c.width, c.height).data;
          let [x0, x1, y0, y1] = [1, 0, 1, 0];
          for (let y = 0; y < c.height; y += 4) {
            for (let x = 0; x < c.width; x += 4) {
              const i = (y * c.width + x) * 4;
              if (px[i] > 200 && px[i + 1] < 80) [x0, x1, y0, y1] = [Math.min(x0, x / c.width), Math.max(x1, x / c.width), Math.min(y0, y / c.height), Math.max(y1, y / c.height)];
            }
          }
          return { aspect: c.width / c.height, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, photos: window.__photos };
        },
        { what: 'the picture' },
      );
      assert.ok(Math.abs(kept.aspect / (view.w / view.h) - 1) < 0.02, `all of what was on screen, and no more: ${JSON.stringify({ kept, view })}`);
      assert.ok(Math.abs(kept.cx - 0.5) < 0.02 && Math.abs(kept.cy - 0.5) < 0.02, `the square is where it was: ${JSON.stringify(kept)}`);
      assert.equal(kept.photos, 0, 'no second photo is asked of the camera');

      // A wide screen (an unfolded phone, a tablet) shows more table, and must not shrink the card that is read.
      const wide = await page.run(async () => {
        const { cropTo } = await import('/src/pages/scan/SnapScan.tsx');
        const c = document.createElement('canvas');
        c.width = 2560;
        c.height = 1920;
        const { canvas, guide } = cropTo(c, { x: 0, y: 200, w: 2560, h: 1500 }, { x: 850, y: 350, w: 860, h: 1201 });
        return { w: canvas.width, h: canvas.height, guide: guide.w };
      });
      assert.deepEqual(wide, { w: 2560, h: 1500, guide: 860 });
    },
  },
  {
    name: 'Snap a card: the press is answered at once in every game, and the camera rests while the card is read',
    async run({ page, base }) {
      for (const game of ['mtg', 'pokemon', 'ygo']) {
        await openApp(page, base, game, '#/scan');
        await page.run(() => {
          // Chrome encodes for toBlob only when the page is idle, and with a camera on a phone that took four seconds: here it never does.
          HTMLCanvasElement.prototype.toBlob = () => {};
          const c = document.createElement('canvas');
          c.width = 1440;
          c.height = 1920;
          setInterval(() => {
            const g = c.getContext('2d');
            g.fillStyle = '#777';
            g.fillRect(0, 0, 1440, 1920);
          }, 30);
          window.__streams = [];
          navigator.mediaDevices.getUserMedia = async () => (window.__streams.push(c.captureStream(30)), window.__streams.at(-1));
          [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Start camera').click();
        });
        const ready = () => !!document.querySelector('.snap-guide') && !document.querySelector('.shutter').disabled;
        await page.waitFor(ready, { what: `the camera (${game})` });
        await new Promise((r) => setTimeout(r, 300));
        const seen = await page.run(async () => {
          const at = () => document.querySelector('.scan-view').getBoundingClientRect().height;
          const before = at();
          const t0 = performance.now();
          document.querySelector('.shutter').click();
          while (!document.querySelector('[data-snap-taken]') && performance.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 5));
          const sign = document.querySelector('[data-snap-taken]');
          const frozen = document.querySelector('[data-snap-frozen]');
          const out = { ms: performance.now() - t0, text: sign?.textContent, frozen: !!frozen && !frozen.hidden && frozen.width > 300, off: document.querySelector('.shutter')?.disabled, moved: at() - before };
          // × while the card is read: the camera again, not out of the scanner.
          while (!document.querySelector('.scan-view img[src^="blob:"]') && performance.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 5));
          out.resting = window.__streams.every((m) => m.getTracks().every((t) => t.readyState === 'ended'));
          document.querySelector('[aria-label="Stop scanning"]')?.click();
          return out;
        });
        assert.ok(seen.frozen && seen.off && /Got it/.test(seen.text) && /move the phone/.test(seen.text), `${game}: the press is seen to have worked: ${JSON.stringify(seen)}`);
        assert.ok(seen.ms < 1500, `${game}: at once: ${JSON.stringify(seen)}`);
        assert.equal(seen.moved, 0, `${game}: the picture stays where it was`);
        assert.ok(seen.resting, `${game}: the camera is off while the card is read`);
        await page.waitFor(() => window.__streams.some((m) => m.active) && !document.querySelector('[data-snap-taken]') && !document.querySelector('.shutter')?.disabled, { what: `the camera again after × (${game})` });
      }
    },
  },
  {
    name: 'Capture a binder page: the frame is kept at once, without waiting for an idle page',
    async run({ page, base }) {
      await openApp(page, base, 'mtg', '#/sets');
      await page.leave(() => {
        const s = JSON.parse(localStorage.getItem('cardcodex.settings') || '{}');
        s.scanMode = 'page';
        localStorage.setItem('cardcodex.settings', JSON.stringify(s));
        location.hash = '#/scan';
        location.reload();
      });
      const button = (label) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(label));
      await page.waitFor(() => !!document.querySelector('.scan-page button'), { timeout: 60_000, what: 'the scanner' });
      await page.run(() => {
        HTMLCanvasElement.prototype.toBlob = () => {};
        const c = document.createElement('canvas');
        c.width = 1440;
        c.height = 1920;
        setInterval(() => {
          const g = c.getContext('2d');
          g.fillStyle = '#777';
          g.fillRect(0, 0, 1440, 1920);
        }, 30);
        navigator.mediaDevices.getUserMedia = async () => c.captureStream(30);
        if (window.ImageCapture) window.ImageCapture.prototype.takePhoto = () => Promise.reject(new Error('no photo'));
      });
      await page.waitFor(new Function(`const b = (${button})('Start camera') ?? (${button})('Capture page'); if (b?.textContent.includes('Start')) b.click(); return !!b && b.textContent.includes('Capture') && !b.disabled;`), { what: 'the camera' });
      await page.run(new Function(`(${button})('Capture page').click()`));
      await page.waitFor(() => !!document.querySelector('.scan-page img[src^="blob:"], .scan-page [style*="blob:"]'), { timeout: 15_000, what: 'the captured page' });
    },
  },
];
