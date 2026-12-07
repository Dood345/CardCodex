/**
 * A Yu-Gi-Oh! card page says what its picture is. The source has one rendering per card, in today's card
 * layout, so the picture is the same for every printing and is not a scan of the copy in hand; Pokémon and
 * Magic show a picture of the printing itself and say nothing.
 */
import assert from 'node:assert/strict';
import { openApp, overflowsSideways } from './lib/app.mjs';

const facts = () => Object.fromEntries([...document.querySelectorAll('.facts dt')].map((dt) => [dt.textContent.trim(), dt.nextElementSibling?.textContent.trim()]));

export default [
  {
    name: 'Yu-Gi-Oh! says its picture is a rendering shared by every printing; Pokémon and Magic, which show the printing, say nothing',
    async run({ page, base }) {
      // Blue-Eyes White Dragon in its first English set: the card has several artworks.
      await openApp(page, base, 'ygo', '#/card/ygo:LOB-001');
      await page.waitFor(() => !!document.querySelector('.facts [data-picture-note]'), { timeout: 60_000, what: 'the card page of LOB-001' });
      const first = (await page.run(facts)).Picture;
      assert.match(first, /^A modern rendering of the card from YGOPRODeck, the same for every printing, not a scan of this one\./);
      assert.match(first, /or another of this card's \d+ artworks\. The set code under the artwork is what names the printing\.$/);
      assert.equal(await page.run(overflowsSideways), false, 'the card page fits the phone width');

      // A card with one artwork is not told about others.
      await openApp(page, base, 'ygo', '#/card/ygo:LOB-002');
      await page.waitFor(() => !!document.querySelector('.facts [data-picture-note]'), { timeout: 60_000, what: 'the card page of LOB-002' });
      const single = (await page.run(facts)).Picture;
      assert.match(single, /another year in the copyright line\. The set code under the artwork is what names the printing\.$/);
      assert.doesNotMatch(single, /artworks/);

      // The Scan tab says it where printings are picked: above the results of a scan (here the lines a card prints, no camera).
      const scan = (game, lines) =>
        page.run(
          async (game, lines) => {
            const { loadCatalog } = await import('/src/data/catalog.ts');
            const { gameById } = await import('/src/games/index.ts');
            const { patchScanSession } = await import('/src/pages/scan/session.ts');
            const matcher = gameById(game).createMatcher(await loadCatalog(game));
            const results = matcher.scanLines(lines.map((text, i) => ({ text, bbox: { x: 40, y: 40 + i * 300, w: 300, h: 24 }, confidence: 0.9 })));
            const url = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
            patchScanSession({ still: { url, w: 600, h: 840, results, busy: false, lineCount: lines.length, source: 'file' } });
            return results.map((r) => r.card.id);
          },
          game,
          lines,
        );
      await openApp(page, base, 'ygo', '#/scan');
      assert.deepEqual(await scan('ygo', ['Blue-Eyes White Dragon', 'LOB-001', '89631139']), ['ygo:LOB-001']);
      const said = await page.waitFor(() => document.querySelector('.scan-candidates [data-scan-picture-note]')?.textContent.trim(), { what: 'the note above the scan results' });
      assert.equal(said, 'The pictures are modern renderings, the same for every printing of a card: tell printings apart by the set code.');
      assert.equal(await page.run(overflowsSideways), false, 'the Scan tab fits the phone width');
      // And the set code is there to go by: whole on every row, however long the set's name is.
      const codes = await page.run(() =>
        [...document.querySelectorAll('.scan-candidates .cand-printing, .scan-chip .cand-printing')].map((line) => {
          const num = line.querySelector('.cand-num');
          return { text: num.textContent, whole: num.getBoundingClientRect().right <= line.getBoundingClientRect().right + 0.5 && num.scrollWidth <= num.clientWidth + 1 };
        }),
      );
      assert.ok(codes.length >= 2, `${codes.length} rows with a set code`);
      assert.match(codes[0].text, /^ · LOB-001/);
      assert.deepEqual(codes.filter((c) => !c.whole), [], 'no set code is cut off');

      // Magic shows the printing itself and says nothing above its results.
      await openApp(page, base, 'mtg', '#/scan');
      assert.deepEqual(await scan('mtg', ['Bishop of the Bloodstained', '091/279 U', 'XLN • EN']), ['mtg:xln-91']);
      await page.waitFor(() => !!document.querySelector('.scan-candidates .scan-candidate'), { what: 'the Magic scan result' });
      assert.equal(await page.run(() => !!document.querySelector('[data-scan-picture-note]')), false);

      // The other games show the printing itself.
      for (const [game, id] of [['pokemon', 'base1-4'], ['mtg', 'mtg:xln-91']]) {
        await openApp(page, base, game, `#/card/${id}`);
        await page.waitFor(() => document.querySelectorAll('.facts dt').length > 2, { timeout: 60_000, what: `the card page of ${id}` });
        assert.equal((await page.run(facts)).Picture, undefined, `${game} has no picture note`);
      }
    },
  },
];
