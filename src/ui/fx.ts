/**
 * Small celebrations, drawn straight into the document so that no page has to hold them: sparks out
 * of the button that added a card's first copy, and confetti with a banner when that copy completes
 * a set. All of it is decoration: nothing here runs while effects are off (`effectsOn`), and every
 * element it adds removes itself.
 */
import { effectsOn } from '@/app/settings';
import type { CatalogIndex } from '@/data/catalog';
import { db } from '@/data/db';
import type { CatalogCard } from '@/data/types';

const SPARK_COLORS = ['var(--accent-strong)', '#ffd54a', '#ffffff'];
const CONFETTI_COLORS = ['var(--accent-strong)', '#ffd54a', '#3ddc84', '#5aa9ff', '#c58bff', '#ff6b8a'];

function layer(ms: number): HTMLElement {
  const el = document.createElement('div');
  el.className = 'fx-layer';
  el.setAttribute('aria-hidden', 'true');
  document.body.append(el);
  window.setTimeout(() => el.remove(), ms);
  return el;
}

const canAnimate = (): boolean => typeof document !== 'undefined' && typeof Element.prototype.animate === 'function' && effectsOn();

/** Sparks flying out of the middle of `from`. */
export function sparkle(from: Element, count = 14): void {
  if (!canAnimate()) return;
  const r = from.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const host = layer(1000);
  const turn = Math.random() * Math.PI;
  for (let i = 0; i < count; i++) {
    const s = document.createElement('i');
    s.className = 'fx-spark';
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    s.style.background = SPARK_COLORS[i % SPARK_COLORS.length];
    const angle = turn + (i / count) * Math.PI * 2;
    const far = 34 + Math.random() * 40;
    const dx = Math.cos(angle) * far;
    const dy = Math.sin(angle) * far;
    const size = 0.8 + Math.random() * 0.7;
    host.append(s);
    s.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0.4) rotate(0deg)', opacity: 1, easing: 'cubic-bezier(0.15, 0.8, 0.3, 1)' },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(${size}) rotate(90deg)`, opacity: 1, offset: 0.55, easing: 'ease-in' },
        { transform: `translate(calc(-50% + ${dx * 1.25}px), calc(-50% + ${dy * 1.25 + 10}px)) scale(0) rotate(180deg)`, opacity: 0 },
      ],
      { duration: 560 + Math.random() * 260, fill: 'forwards' },
    );
  }
}

/** Confetti falling over the whole screen, once. */
export function confetti(count = 70): void {
  if (!canAnimate()) return;
  const host = layer(2600);
  const w = window.innerWidth;
  const h = window.innerHeight;
  for (let i = 0; i < count; i++) {
    const p = document.createElement('i');
    p.className = 'fx-confetti';
    p.style.left = `${Math.random() * w}px`;
    p.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    host.append(p);
    const drift = (Math.random() - 0.5) * 160;
    const spin = (Math.random() - 0.5) * 1080;
    p.animate(
      [
        { transform: 'translate(0, -24px) rotate(0deg)', opacity: 1 },
        { transform: `translate(${drift * 0.6}px, ${h * 0.6}px) rotate(${spin * 0.6}deg)`, opacity: 1, offset: 0.7 },
        { transform: `translate(${drift}px, ${h + 30}px) rotate(${spin}deg)`, opacity: 0 },
      ],
      { duration: 1500 + Math.random() * 900, delay: Math.random() * 350, easing: 'cubic-bezier(0.3, 0.6, 0.6, 1)', fill: 'both' },
    );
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
 * A copy of `card` was just added and `before` copies were owned until then. The first copy gets
 * sparks out of `from`; when it was the last card its set lacked, confetti and a banner follow.
 */
export async function celebrateAdd(index: CatalogIndex | null, card: CatalogCard | undefined, before: number, from?: Element | null): Promise<void> {
  if (before > 0) return;
  if (from) sparkle(from);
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
