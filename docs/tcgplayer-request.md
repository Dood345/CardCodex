# Request to TCGplayer for permission to show product pictures of Yu-Gi-Oh! printings

**Status:** draft, not sent (written 2026-12-06). Why it is needed: `card-art-gaps.md`, section 7.

Fill in the sender's name and send it from the project owner's address so the reply reaches them.
Where: the "Submit a request" link at the bottom of TCGplayer's Terms of Service page
(https://help.tcgplayer.com/hc/en-us/articles/205004918-Terms-of-Service), which says "Any questions
regarding these Terms of Service may be sent directly to our Customer Service Team." No e-mail address is
given there. Strike the offer to link to product pages if you do not want to make it.

---

**Subject:** Permission to show TCGplayer product images in a free, open-source card collection app

Hello TCGplayer team,

I maintain CardCodex, a free and open-source (GPL-3.0) Android app that helps collectors keep track of
their Pokémon, Yu-Gi-Oh! and Magic cards: https://github.com/Dood345/CardCodex. It is free to use, has no
ads and sells nothing. It shows one picture per card on the user's own phone so they can tell which
printing they own. If we ever charge for the app or for a service around it, we will come back to you
first.

Our Yu-Gi-Oh! pictures are modern renderings, one per card, so every printing of a card shows the same
picture and an older copy does not look like the card in the collector's hand. Your product images are
pictures of the individual printings, which is what a collector needs to recognise their copy. Your Terms
of Service reserve the content of your sites, so we would like to ask for your permission in writing for
this use:

- Showing the small product image (the 200-pixel one, `tcgplayer-cdn.tcgplayer.com/product/<product id>_200w.jpg`)
  for a Yu-Gi-Oh! printing on that card's page and in lists, loaded from your CDN on the user's device and
  kept on the device afterwards, so each picture is fetched once per device.
- We would find the product for a printing by its printed set code in the product data that TCGCSV
  publishes once a day, read by a build script once a day at most. The app itself would never crawl or
  scrape your sites, and would request only the image of a card the user is looking at.

We would credit TCGplayer in the app's Settings screen and README in whatever wording you ask for, and we
would be glad to link each picture to its product page on TCGplayer if you would like that. We understand
that the card images themselves remain the property of their copyright holders.

If this use needs API access or an agreement, please tell us what applies. If you would rather we did not
use the pictures at all, we will stay with what we have.

Thank you for your time.

Kind regards,

<name>
CardCodex maintainer
https://github.com/Dood345/CardCodex
