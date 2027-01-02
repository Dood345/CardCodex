/** What the Magic reader needs beside the catalog, from the app's own files: the rules text and the set symbols. */
import { fetchDataJson } from '@/data/catalog';
import { decodeArt, type ArtFile, type ArtTable } from '@/scanner/mtg/art';
import type { RulesTextFile } from '@/scanner/mtg/names';
import { SYMBOL_RASTER, symbolRaster, type SymbolRaster } from '@/scanner/mtg/symbol';
import { setIconUrl, type CatalogSet } from '@/data/types';

export interface MtgScanData {
  rules(): Promise<RulesTextFile>;
  art(): Promise<ArtTable>;
  symbol(icon: string): Promise<SymbolRaster | undefined>;
}

/** The size a drawing is given before it is painted: many carry only a viewBox, and a canvas then guesses. */
export function sizedSvg(svg: string, longer: number): { svg: string; w: number; h: number } | undefined {
  const tag = /<svg\b[^>]*>/.exec(svg)?.[0];
  if (!tag) return undefined;
  const box = /viewBox\s*=\s*["']([^"']+)["']/.exec(tag)?.[1].trim().split(/[\s,]+/).map(Number);
  const attr = (n: string) => parseFloat(new RegExp(`\\s${n}\\s*=\\s*["']([^"']+)["']`).exec(tag)?.[1] ?? '');
  const bw = box?.[2] || attr('width');
  const bh = box?.[3] || attr('height');
  if (!(bw > 0) || !(bh > 0)) return undefined;
  const k = longer / Math.max(bw, bh);
  const w = Math.max(1, Math.round(bw * k));
  const h = Math.max(1, Math.round(bh * k));
  const bare = tag.replace(/\s(?:width|height)\s*=\s*["'][^"']*["']/g, '');
  const view = box ? '' : ` viewBox="0 0 ${bw} ${bh}"`;
  return { svg: svg.replace(tag, bare.replace(/^<svg/, `<svg width="${w}" height="${h}"${view}`)), w, h };
}

async function drawSymbol(icon: string): Promise<SymbolRaster | undefined> {
  const url = setIconUrl({ icon } as CatalogSet);
  const res = url && (await fetch(url));
  const sized = res && res.ok ? sizedSvg(await res.text(), SYMBOL_RASTER) : undefined;
  if (!sized) return undefined;
  const img = new Image();
  // Not a blob address: making one takes Android's WebView some 15 ms, and a basic land has 190 symbols.
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized.svg)}`;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = sized.w;
  canvas.height = sized.h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, sized.w, sized.h);
  return symbolRaster({ width: sized.w, height: sized.h, data: ctx.getImageData(0, 0, sized.w, sized.h).data });
}

const drawn = new Map<string, Promise<SymbolRaster | undefined>>();

/** From the files shipped with the app; each symbol is drawn once. */
export const appScanData: MtgScanData = {
  rules: () => fetchDataJson<RulesTextFile & { builtAt?: string }>('mtg/text.json'),
  art: async () => decodeArt(await fetchDataJson<ArtFile & { builtAt?: string }>('mtg/art.json')),
  symbol(icon) {
    let p = drawn.get(icon);
    if (!p) {
      // A symbol that cannot be had is a clue less, not an error; the next scan tries again.
      p = drawSymbol(icon).catch(() => {
        drawn.delete(icon);
        return undefined;
      });
      drawn.set(icon, p);
    }
    return p;
  },
};
