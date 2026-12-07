/**
 * Small celebrations, drawn straight into the document so that no page has to hold them: digital
 * confetti (a burst of pixels) out of the button that added a card's first copy, and a rain of it
 * with a banner when that copy completes a set. All of it is decoration: nothing here runs while effects are off (`effectsOn`), and every
 * element it adds removes itself.
 */
import { effectsOn } from '@/app/settings';
import type { CatalogIndex } from '@/data/catalog';
import { db } from '@/data/db';
import type { CatalogCard } from '@/data/types';

/** Screen colours: the confetti is made of pixels, not paper. */
const PIXEL_COLORS = ['#00e5ff', '#ff3df2', '#b6ff3d', '#ffe53d', '#ffffff', 'var(--accent-strong)'];
/** The grid the pixels sit on (CSS px): they jump from cell to cell instead of gliding. */
const CELL = 5;
const snap = (v: number): number => Math.round(v / CELL) * CELL;

function layer(ms: number): HTMLElement {
  const el = document.createElement('div');
  el.className = 'fx-layer';
  el.setAttribute('aria-hidden', 'true');
  document.body.append(el);
  window.setTimeout(() => el.remove(), ms);
  return el;
}

const canAnimate = (): boolean => typeof document !== 'undefined' && typeof Element.prototype.animate === 'function' && effectsOn();

/** One pixel: a square, or a dash two cells long, in a screen colour with a little glow. */
function pixel(host: HTMLElement, x: number, y: number, i: number): HTMLElement {
  const p = document.createElement('i');
  p.className = 'fx-pixel';
  const cells = 1 + (i % 2);
  const wide = i % 5 === 0;
  p.style.width = `${CELL * cells * (wide ? 2 : 1)}px`;
  p.style.height = `${CELL * cells}px`;
  p.style.left = `${snap(x)}px`;
  p.style.top = `${snap(y)}px`;
  p.style.color = PIXEL_COLORS[i % PIXEL_COLORS.length];
  host.append(p);
  return p;
}

/**
 * The path of a thrown pixel as keyframes: it flies off at (vx, vy) px/s, falls under `gravity`, and
 * every position is snapped to the grid and held until the next one (`steps`), so it moves like
 * something drawn on a screen. It blinks twice before it goes out.
 */
function flight(vx: number, vy: number, gravity: number, seconds: number, frames: number): Keyframe[] {
  const out: Keyframe[] = [];
  for (let f = 0; f <= frames; f++) {
    const t = (f / frames) * seconds;
    const blink = f === frames || f === frames - 2;
    out.push({ transform: `translate(${snap(vx * t)}px, ${snap(vy * t + 0.5 * gravity * t * t)}px)`, opacity: blink ? 0 : 1, easing: 'steps(1, end)' });
  }
  return out;
}

/** Digital confetti: a burst of pixels thrown up and out of the middle of `from`, falling as they go. */
export function pixelBurst(from: Element, count = 26): void {
  if (!canAnimate()) return;
  const r = from.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const host = layer(1400);
  for (let i = 0; i < count; i++) {
    // A fan that opens upward, a few thrown low to the sides.
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5;
    const speed = 110 + Math.random() * 170;
    const seconds = 0.65 + Math.random() * 0.45;
    pixel(host, x, y, i).animate(flight(Math.cos(angle) * speed, Math.sin(angle) * speed, 620, seconds, 12), { duration: seconds * 1000, fill: 'forwards' });
  }
}

/** Digital confetti over the whole screen, once: pixels raining down in steps. */
export function confetti(count = 80): void {
  if (!canAnimate()) return;
  const host = layer(3000);
  const w = window.innerWidth;
  const h = window.innerHeight;
  for (let i = 0; i < count; i++) {
    const seconds = 1.5 + Math.random() * 0.9;
    const p = pixel(host, Math.random() * w, -CELL * 3, i);
    p.classList.add('fx-confetti');
    p.animate(flight((Math.random() - 0.5) * 90, (h + 40) / seconds / 1.6, ((h + 40) / (seconds * seconds)) * 0.75, seconds, 26), {
      duration: seconds * 1000,
      delay: Math.random() * 400,
      fill: 'both',
    });
  }
}

/** A line of good news at the top of the screen, for a moment. Shown whether or not effects are on: it is information. */
export function banner(text: string, ms = 3200): void {
  if (typeof document === 'undefined') return;
  document.querySelector('.fx-banner')?.remove();
  const el = document.createElement('div');
  el.className = 'fx-banner';
  el.setAttribute('role', 'status');
  el.textContent = text;
  document.body.append(el);
  window.setTimeout(() => el.remove(), ms);
}

/** Whether every card of `card`'s set is owned (the collection is read as it is now). */
export async function setComplete(index: CatalogIndex, card: CatalogCard): Promise<boolean> {
  const cards = index.cardsBySet.get(card.set) ?? [];
  if (cards.length < 2) return false;
  const rows = await db.collection.bulkGet(cards.map((c) => c.id));
  return rows.every((r) => !!r && r.qty > 0);
}

/**
 * A copy of `card` was just added and `before` copies were owned until then. The first copy gets a
 * burst of digital confetti out of `from`; when it was the last card its set lacked, a rain of it and a
 * banner follow.
 */
export async function celebrateAdd(index: CatalogIndex | null, card: CatalogCard | undefined, before: number, from?: Element | null): Promise<void> {
  if (before > 0) return;
  if (from) pixelBurst(from);
  if (!index || !card) return;
  try {
    if (!(await setComplete(index, card))) return;
  } catch {
    return;
  }
  const set = index.setsById.get(card.set);
  banner(`Set complete: ${set?.name ?? card.set}`);
  confetti();
}
