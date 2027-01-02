/**
 * `canvas` as a JPEG, at once. Not by `canvas.toBlob`: Chrome encodes for that only while the page has nothing
 * else to do, and gives up waiting after seconds. With a camera running the page always has something to do, so
 * a snapped card took over four seconds to appear on a fast phone; encoding it here takes a fraction of one.
 */
export function jpegBlob(canvas: HTMLCanvasElement, quality = 0.9): Blob {
  const bytes = atob(canvas.toDataURL('image/jpeg', quality).split(',', 2)[1] ?? '');
  return new Blob([Uint8Array.from(bytes, (c) => c.charCodeAt(0))], { type: 'image/jpeg' });
}
