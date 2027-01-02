# CardCodex price files

Built once a day by `scripts/build-prices.mjs` on the main branch (`.github/workflows/prices.yml`); this
branch holds only its latest output and is rewritten every time. The app downloads `pokemon.json`,
`ygo.json` and `mtg.json` from here to show an estimated value beside a card.

A price is TCGplayer's market price for a near-mint copy, in US cents: an estimate, a day old at best.

| Game | Source |
| --- | --- |
| Pokémon | TCGplayer market prices by way of TCGCSV, matched to cards with TCGdex |
| Yu-Gi-Oh! | TCGplayer market prices by way of TCGCSV |
| Magic | TCGplayer market prices by way of Scryfall |

- TCGCSV: https://tcgcsv.com
- TCGdex: https://tcgdex.dev
- Scryfall: https://scryfall.com

`index.json` says when each file was built and how much of the catalog it prices.
