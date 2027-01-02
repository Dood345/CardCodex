/**
 * The Magic matcher as the app runs it on a still, for scripts/mtg-scan-bench.mjs (Node, sharp in place of a canvas).
 * `--old` on the benchmark's command line runs the text of the whole picture instead, as the live camera does.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export async function setup({ load, catalog, root, read, recognize, sharp }) {
  const { createMtgMatcher } = await load('src/games/mtg/match.ts');
  const { cardOn, FIND_WIDTH } = await load('src/scanner/picture.ts');
  const { symbolRaster, SYMBOL_RASTER } = await load('src/scanner/mtg/symbol.ts');
  const rasters = new Map();
  const { decodeArt } = await load('src/scanner/mtg/art.ts');
  const files = {
    art: async () => decodeArt(JSON.parse(fs.readFileSync(path.join(root, 'public/data/mtg/art.json'), 'utf8'))),
    rules: async () => JSON.parse(fs.readFileSync(path.join(root, 'public/data/mtg/text.json'), 'utf8')),
    symbol(icon) {
      if (!rasters.has(icon)) {
        rasters.set(
          icon,
          sharp(path.join(root, `public/data/mtg/set-icons/set-${icon}.svg`), { density: 200 })
            .resize(SYMBOL_RASTER, SYMBOL_RASTER, { fit: 'inside' })
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true })
            .then(({ data, info }) => symbolRaster({ width: info.width, height: info.height, data })),
        );
      }
      return rasters.get(icon);
    },
  };
  return { matcher: createMtgMatcher(catalog, files), read, recognize, sharp, cardOn, FIND_WIDTH, old: process.argv.includes('--old'), choose: process.argv.includes('--set') };
}

/** A file as the reader's picture. */
export async function picture(ctx, file) {
  const { sharp } = ctx;
  const m = await sharp(file).metadata();
  return {
    w: m.width,
    h: m.height,
    async sample(r, width) {
      const box = { left: Math.round(r.x), top: Math.round(r.y), width: Math.max(1, Math.floor(r.w)), height: Math.max(1, Math.floor(r.h)) };
      const { data, info } = await sharp(file).extract(box).resize({ width: Math.round(width) }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      return { width: info.width, height: info.height, data };
    },
    async recognize(img) {
      const px = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength);
      return ctx.recognize(px, img.width, img.height, crypto.createHash('sha1').update(px).digest('hex'));
    },
  };
}

export async function readCard(ctx, file, guide, setId) {
  // The matcher takes the choice of sets as the read begins, so reads side by side do not mix theirs up.
  const choose = () => ctx.matcher.chooseSets(ctx.choose && setId ? [setId] : []);
  if (ctx.old) {
    const lines = await ctx.read(file);
    choose();
    return ctx.matcher.scanLines(lines)[0];
  }
  const pic = await picture(ctx, file);
  const box = guide ?? ctx.cardOn(await pic.sample({ x: 0, y: 0, w: pic.w, h: pic.h }, ctx.FIND_WIDTH), pic.w, pic.h, 63 / 88);
  choose();
  return (await ctx.matcher.readCard(pic, box))[0];
}
