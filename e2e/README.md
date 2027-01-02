# Browser checks

`npm run e2e` opens the app in a headless Chrome at phone size (412 × 915) and goes through it the way a
person would: it starts each game, opens deck pages, builds a deck and keeps it, reads Settings. The unit
tests (`npm test`) cover the logic; these cover what only shows in the running app: that a screen
appears at all, that a button does what its label says, that nothing scrolls sideways on a phone, that
no screen throws.

```bash
npm run e2e
```

```bash
npm run e2e -- decks
```

The second form runs only the checks whose name contains the word (a file name or part of a check's
name). `E2E_BASE=http://localhost:5173 npm run e2e` uses a dev server that is already running instead of
starting one.

## What is covered

| File | Checks |
| --- | --- |
| `boot.e2e.mjs` | Pokémon, Yu-Gi-Oh! and Magic each open on their sets, and a set opens to its cards |
| `sets.e2e.mjs` | the picture beside a set, shipped with the app in all three games: a Pokémon symbol sixty sets down the list shows once the list is scrolled to it (the blank symbols of 2.4.1: a loading picture was placed against the page, so the browser never took it to be on screen), one TCGdex has only as a PNG ships as one, the set's page shows its logo from the app's own files, and TCGdex is asked for neither; a Magic set shows its symbol, its promos the same one, a set without a symbol its code, and nothing is asked for far from the screen; a Yu-Gi-Oh! set shows the small copy of its product picture, its code where there is none, and YGOPRODeck is asked for no set picture; in each game a set and the collection list by rarity, rarest first |
| `pictures.e2e.mjs` | a Yu-Gi-Oh! card page says its picture is a rendering shared by every printing (and how many artworks the card has), the scan results say to go by the set code and show it whole beside a long set name, and Pokémon and Magic card pages, which show the printing itself, say nothing |
| `decks.e2e.mjs` | the copy-limit reminder in all three games; twelve old Special Darkness Energy flagged, explained and switched to basic Energy with the owned copies; a mixed deck not flagged; the large card view from a deck line |
| `recommender.e2e.mjs` | the three card sources and their one-line explanations; "Only my cards" building from owned cards alone; in each game a deck built from an idea, kept, its Deck check and a practice hand |
| `settings.e2e.mjs` | "How decks are recommended" for each game, the version, the Scrydex credit and link |
| `magic.e2e.mjs` | the Vanguard card Maraxus has its page (kind, oversized, its picture) and is found by search beside Maraxus of Keld, under "Other" alone; a printing Scryfall has no picture of shows the drawn placeholder and asks for no image; The List is tagged as reprints in the Sets list, explained on its set page, and its printing and the original link to each other; a scan of a card that is also on The List asks about the List copy and adds it when tapped, and a card that is not asks nothing; a scan of an early core-set card (name and artist credit, all it prints) offers Revised with Unlimited, Beta and Alpha under it, each with how it is told apart, lists every other printing in the sheet, narrows them by a typed year and adds the one picked; the card page says the same; the sets to scan from are picked from a list with the symbol-less core sets on top, kept after a restart, and decide between Revised and Unlimited for a drawn card read strip by strip; the shutter keeps the picture on screen at the press |
| `values.e2e.mjs` | in each game, with a price list put on the device: a card's page lists each finish with its price and adds up the owned copies by variant, a card without a price says so, the collection shows its total and its cards dearest first, a set sorts by value; Settings names the day of the prices, and turning values off removes them; a new install, and one that had values on by default, shows no value anywhere, downloads no price list and keeps none |
| `effects.e2e.mjs` | in each game a card's picture travels from its tile to its page and back, nothing of the transition is left behind and the list is where it was; the picture leans after the pointer with a glare over it, and a Magic picture is neither turned nor drawn over; a card printed with foil glints on its tile and has foil on its page while a plain card of the same set has neither, a holo copy kept under Track variants makes a plain card shine, and no Magic card is shown shiny; a first copy throws digital confetti (square pixels), the last card of a set brings the banner and a rain of it, a second copy nothing; the switch in Settings turns it all off (no transition, no sparks, the banner still shows) and stays off after a reload |
| `appearance.e2e.mjs` | an accent colour and the true black background apply at once and last a reload; true black stays out of the light theme; a list with a quick scroll hides the pane's own scrollbar |

Forty-five checks, about four minutes on a desktop. CI runs them on every push and pull request.

## What is not covered

- **The scanner.** It needs a camera. The checks made by hand so far fed Chrome a recorded video as a
  fake camera (`--use-file-for-fake-video-capture`), which needs a video file built with ffmpeg; that is
  not in the repository yet.
- **Card pictures.** They come from other hosts (TCGdex, Scrydex, YGOPRODeck, Scryfall), and a check
  that depends on someone else's server fails for reasons that are not ours. The picture rules are
  covered by unit tests (`src/data/card-images.test.ts`).
- **The price list download.** The checks of card values put a small price list of their own on the
  device, and every other check runs with values off, as on a new install (`openApp`), so nothing here asks GitHub
  for the real list. What the app does with a download that fails or is not a price file is covered
  by unit tests (`src/prices/format.test.ts`, `src/data/prices.test.ts`).
- **The Android shell.** These run the web app; the APK is checked on the emulator (the `emulator-qa`
  skill). One thing only the shell can show: the system scrollbar Android draws on the WebView beside
  the quick scroll, which the app turns off through `ShellPlugin` (checked on the emulator, scrolled past
  a fifth of the Pokédex, where the bar's thumb comes out from under the top bar).

## How it works

- `lib/browser.mjs` starts the Chrome already on the machine (`CHROME_PATH` to choose another) and talks
  to it over the DevTools protocol with Node's own WebSocket: no test framework and no browser
  download. Every check gets a browser context of its own, so it starts with empty storage.
- `lib/app.mjs` starts a Vite dev server on a free port. The dev server, not a production build,
  because a check seeds its data through the app's own modules (`import('/src/data/db.ts')` in the
  page), which is the same code the app uses to write it.
- `run.mjs` runs the checks one after another. A check fails on a thrown assertion, on a wait that times
  out, or on any uncaught exception in the page. A failed check leaves a screenshot under `e2e/.out/`
  (ignored by git) and the run exits with code 1.

## Writing a check

A file `something.e2e.mjs` exports a list of `{ name, run({ page, base }) }`.

```js
import assert from 'node:assert/strict';
import { openApp } from './lib/app.mjs';

export default [
  {
    name: 'Pokémon: the collection tab opens',
    async run({ page, base }) {
      await openApp(page, base, 'pokemon', '#/collection');
      const title = await page.waitFor(() => document.querySelector('#main h1')?.innerText, { what: 'the page title' });
      assert.match(title, /Collection/);
    },
  },
];
```

`page.run(fn, ...args)` runs a function in the page and returns its result; the function is sent as
source, so it sees the page and its arguments and nothing of the file around it. `page.waitFor(fn)` polls
until the function returns something truthy. Wait for what should appear, never for a length of time.
A function that reloads the page goes through `page.leave(fn)`: the page can be gone before it answers.
After a change of page, wait for something only the new page has: the address changes first and the old
page stays on screen for a moment while the transition starts, so a selector both pages share (a Deck
check, a stepper) would still find the old one. `E2E_SLOW=4 npm run e2e` runs every page four
times slower (`page.slow(4)` does it from one point of a check on), which is how a check that only fails
on CI is reproduced here.
A change that touches a screen all three games share gets a check in each game.
