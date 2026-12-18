import { readdirSync, readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { checkSetIcons, ICON_DIR, iconFile, iconNames, iconProblem } from '../../scripts/build-set-icons.mjs';
import { expandMtgCatalog, type MtgCatalogFile } from '@/games/mtg/catalog';
import { setIconName } from '@/games/mtg/scryfall';
import { expandYgoCatalog, type YgoCatalogFile } from '@/games/ygo/catalog';
import { SetBadge } from '@/ui/components';
import { isCacheableImage } from './imageCache';
import { configureYgoImages, setArtUrl, setBadgeUrl, setIconUrl, setLogoUrl, setSymbolUrl, type Catalog, type CatalogSet } from './types';

const set = (over: Partial<CatalogSet>): CatalogSet => ({ id: 'swsh9', name: 'Brilliant Stars', series: 'swsh', seriesName: 'Sword & Shield', releaseDate: '2022-02-25', official: 172, total: 186, abbr: 'BRS', ...over });

afterEach(() => configureYgoImages(''));

describe('where a set\'s small picture comes from', () => {
  it('Pokémon: the TCGdex symbol, as WebP or, where that is all there is, as PNG', () => {
    expect(setSymbolUrl(set({ symbol: true }))).toBe('https://assets.tcgdex.net/en/swsh/swsh9/symbol.webp');
    expect(setSymbolUrl(set({ id: 'swsh4', symbol: 'png' }))).toBe('https://assets.tcgdex.net/en/swsh/swsh4/symbol.png');
    expect(setSymbolUrl(set({}))).toBeUndefined();
    expect(setBadgeUrl(set({ symbol: true }))).toBe(setSymbolUrl(set({ symbol: true })));
    // The logo is a different picture, for the set's own page.
    expect(setLogoUrl(set({ logo: true, symbol: 'png' }))).toBe('https://assets.tcgdex.net/en/swsh/swsh9/logo.webp');
  });

  it('Magic: a file shipped with the app, never an address at Scryfall', () => {
    expect(setIconUrl(set({ id: 'pxln', abbr: 'PXLN', icon: 'xln' }))).toBe('/data/mtg/set-icons/set-xln.svg');
    expect(setIconUrl(set({}))).toBeUndefined();
    expect(setBadgeUrl(set({ icon: 'xln' }))).toBeUndefined();
  });

  it('Yu-Gi-Oh!: the product picture at YGOPRODeck, named by the set code and kept on the device after the first view', () => {
    const lob = set({ id: 'lob', abbr: 'LOB', art: true });
    expect(setArtUrl(lob)).toBe('https://images.ygoprodeck.com/images/sets/LOB.jpg');
    expect(setBadgeUrl(lob)).toBe(setArtUrl(lob));
    expect(isCacheableImage(setArtUrl(lob))).toBe(true);
    expect(setArtUrl(set({ id: 'lob', abbr: 'LOB' }))).toBeUndefined();
    expect(setArtUrl(set({ id: 'x', abbr: '', art: true }))).toBeUndefined();
    // The mirror set in Settings serves the set pictures as it serves the card pictures.
    configureYgoImages('https://mirror.example/ygo/');
    expect(setArtUrl(lob)).toBe('https://mirror.example/ygo/sets/LOB.jpg');
  });
});

describe('the set badge', () => {
  it('paints a Magic symbol as a mask in the colour of the text', () => {
    const html = renderToStaticMarkup(<SetBadge set={set({ id: 'xln', name: 'Ixalan', abbr: 'XLN', icon: 'xln' })} />);
    expect(html).toContain('class="set-icon"');
    expect(html).toContain('aria-label="Ixalan"');
    expect(html).toContain('data-set-icon="/data/mtg/set-icons/set-xln.svg"');
    expect(html).toMatch(/mask-image:url\((&quot;|")\/data\/mtg\/set-icons\/set-xln\.svg/);
    expect(html).not.toContain('<img');
  });

  it('shows the set code where a set has no picture', () => {
    const html = renderToStaticMarkup(<SetBadge set={set({ id: 'wc97', abbr: 'WC97' })} />);
    expect(html).toContain('<span class="long">WC97</span>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('set-icon');
  });

  it('asks for a picture where there is one', () => {
    expect(renderToStaticMarkup(<SetBadge set={set({ id: 'swsh4', symbol: 'png' })} />)).toContain('src="https://assets.tcgdex.net/en/swsh/swsh4/symbol.png"');
  });
});

describe('the name of a Magic set symbol (Scryfall icon_svg_uri)', () => {
  it('is the file name, without the address or the version', () => {
    expect(setIconName({ icon_svg_uri: 'https://svgs.scryfall.io/sets/blb.svg?1796014800' })).toBe('blb');
    expect(setIconName({ icon_svg_uri: 'https://svgs.scryfall.io/sets/star.svg' })).toBe('star');
  });

  it('is nothing for the blank stand-in, a missing address or one that is not a set symbol', () => {
    expect(setIconName({ icon_svg_uri: 'https://svgs.scryfall.io/sets/default.svg?1796014800' })).toBeUndefined();
    expect(setIconName({})).toBeUndefined();
    expect(setIconName(undefined)).toBeUndefined();
    expect(setIconName({ icon_svg_uri: 'https://svgs.scryfall.io/sets/../../x.svg' })).toBeUndefined();
    expect(setIconName({ icon_svg_uri: 'https://svgs.scryfall.io/card-symbols/W.svg' })).toBeUndefined();
  });
});

describe('a set symbol file (scripts/build-set-icons.mjs)', () => {
  const ok = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><path d="M0 0h10v10z" fill="#000"/></svg>';
  it('ships when it is a plain drawing', () => {
    expect(iconProblem(ok)).toBeNull();
    expect(iconProblem(`<?xml version="1.0"?>\n${ok}\n`)).toBeNull();
  });

  it('does not ship with a script, an event handler, a link out of the file, or when it is no drawing at all', () => {
    expect(iconProblem(ok.replace('<path', '<script>alert(1)</script><path'))).toMatch(/more than shapes/);
    expect(iconProblem(ok.replace('<path', '<path onload="x()"'))).toMatch(/event handler/);
    expect(iconProblem(ok.replace('<path', '<a href="https://example.com"><path').replace('</svg>', '</a></svg>'))).toMatch(/outside the file/);
    expect(iconProblem(ok.replace('fill="#000"', 'fill="url(https://example.com/x.svg#p)"'))).toMatch(/outside the file/);
    expect(iconProblem('<!doctype html><html></html>')).toMatch(/not an SVG/);
    expect(iconProblem(ok.replace('z"', `z${' '.repeat(100_000)}"`))).toMatch(/bytes/);
  });
});

describe('the catalogs on disk', () => {
  const read = <T,>(rel: string): T => JSON.parse(readFileSync(new URL(`../../public/data/${rel}`, import.meta.url), 'utf8')) as T;

  it('Magic: every symbol a set names is shipped, and nothing else is (npm run set-icons after npm run catalog:mtg)', () => {
    expect(checkSetIcons()).toEqual([]);
    const names = iconNames();
    expect(names.length).toBeGreaterThan(300);
    expect(readdirSync(ICON_DIR).sort()).toEqual(names.map(iconFile).sort());
    // Conflux's symbol is named "con", which Windows cannot hold as con.svg: every file carries "set-".
    expect(names).toContain('con');
    expect(iconFile('con')).toBe('set-con.svg');
    expect(setIconUrl(set({ icon: 'con' }))).toBe('/data/mtg/set-icons/set-con.svg');
    const sets = expandMtgCatalog(read<MtgCatalogFile>('mtg/catalog.json')).sets;
    const icon = (id: string) => sets.find((s) => s.id === id)?.icon;
    // A set's own symbol, a main set's symbol on its promos and tokens, the star of the promos without one.
    expect([icon('xln'), icon('pxln'), icon('txln'), icon('3ed')]).toEqual(['xln', 'xln', 'xln', '3ed']);
    expect(sets.filter((s) => s.icon).length).toBeGreaterThan(950);
    // Scryfall has no symbol for the World Championship decks: the set code stands in.
    expect(icon('wc97')).toBeUndefined();
  });

  it('Yu-Gi-Oh!: nine sets in ten have a product picture', () => {
    const sets = expandYgoCatalog(read<YgoCatalogFile>('ygo/catalog.json')).sets;
    expect(sets.find((s) => s.id === 'lob')).toMatchObject({ abbr: 'LOB', art: true });
    expect(sets.find((s) => s.id === 'dds')?.art).toBeUndefined();
    expect(sets.filter((s) => s.art).length).toBeGreaterThan(900);
    for (const s of sets.filter((x) => x.art)) expect(s.abbr, s.id).toMatch(/^[A-Z0-9]+$/);
  });

  it('Pokémon: symbols are flagged as TCGdex serves them, the PNG-only ones included', () => {
    const { sets } = read<Catalog>('catalog.json');
    for (const s of sets) expect([undefined, true, 'png'], s.id).toContain(s.symbol);
    expect(sets.find((s) => s.id === 'swsh9')?.symbol).toBe(true);
    expect(sets.find((s) => s.id === 'swsh4')?.symbol).toBe('png');
    expect(sets.filter((s) => s.symbol).length).toBeGreaterThan(140);
  });
});
