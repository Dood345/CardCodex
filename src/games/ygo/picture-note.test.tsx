import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildIndex } from '@/data/catalog';
import { expandYgoCatalog } from './catalog';
import { ygoFile } from './fixture.test-util';
import { ygo } from './index';

const index = buildIndex(expandYgoCatalog(ygoFile), []);
const picture = (id: string) => {
  const card = index.cardsById.get(id)!;
  const fact = ygo.facts(card, index.setsById.get(card.set)!, index).find((f) => f.label === 'Picture');
  return fact && renderToStaticMarkup(<>{fact.value}</>);
};

describe('what a Yu-Gi-Oh! card page says about its picture', () => {
  it('says the picture is a rendering shared by every printing, not a scan of this one', () => {
    const note = picture('ygo:LOB-005');
    expect(note).toContain('data-picture-note');
    expect(note).toContain('the same for every printing, not a scan of this one');
    expect(note).toContain('The set code under the artwork is what names the printing.');
    expect(note).not.toContain('artworks');
  });

  it('adds the number of artworks for a card that has more than one', () => {
    // The fixture's Blue-Eyes White Dragon has one alternate artwork.
    for (const id of ['ygo:LOB-001', 'ygo:LOB-EN001', 'ygo:SDK-001']) {
      expect(picture(id)).toContain('or another of this card&#x27;s 2 artworks');
    }
  });

  it('tells the scanner’s user to go by the set code, above the scan results', () => {
    expect(ygo.text.scanPictureNote).toContain('tell printings apart by the set code');
  });
});
