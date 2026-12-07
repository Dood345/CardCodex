/**
 * The picture on a card's page, as an object: it leans toward the pointer, or with the phone as it is
 * tilted, a highlight moves across it, and a card that is printed with foil (`shiny`, see
 * src/games/foil.ts) has a foil sheen in it that shimmers on its own and shifts with the tilt.
 *
 * `plain` is for pictures whose source asks that they are not altered (Magic, from Scryfall: no
 * distortion, nothing over the picture, no shift of colour): the picture then stays flat and
 * untouched, and only the shadow under it moves.
 *
 * Decoration only, and only while effects are on (`data-fx` on the document, see styles.css): with
 * them off this is the same box as before.
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { effectsOn } from '@/app/settings';

const clamp = (v: number): number => Math.max(-1, Math.min(1, v));
/** Degrees of phone tilt that lean the card all the way. */
const TILT_RANGE = 16;

export function HoloCard({ owned, shiny, plain, children }: { owned: boolean; shiny?: boolean; plain?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof requestAnimationFrame !== 'function') return;
    let raf = 0;
    let tx = 0;
    let ty = 0;
    let x = 0;
    let y = 0;
    const paint = () => {
      raf = 0;
      x += (tx - x) * 0.16;
      y += (ty - y) * 0.16;
      el.style.setProperty('--tilt-x', x.toFixed(3));
      el.style.setProperty('--tilt-y', y.toFixed(3));
      el.style.setProperty('--tilt', Math.min(1, Math.hypot(x, y)).toFixed(3));
      if (Math.abs(tx - x) + Math.abs(ty - y) > 0.004) raf = requestAnimationFrame(paint);
    };
    const aim = (nx: number, ny: number) => {
      if (!effectsOn()) return;
      tx = clamp(nx);
      ty = clamp(ny);
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const onMove = (e: PointerEvent) => {
      // A finger on the card is scrolling the page; the phone's own tilt moves the card instead.
      if (e.pointerType === 'touch') return;
      const r = el.getBoundingClientRect();
      aim(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
    };
    const onLeave = () => aim(0, 0);
    // The angle the phone is held at is "level"; it follows slowly, so a new way of holding it settles flat.
    let rest: { beta: number; gamma: number } | null = null;
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return;
      if (!rest) rest = { beta: e.beta, gamma: e.gamma };
      rest.beta += (e.beta - rest.beta) * 0.02;
      rest.gamma += (e.gamma - rest.gamma) * 0.02;
      aim((e.gamma - rest.gamma) / TILT_RANGE, (e.beta - rest.beta) / TILT_RANGE);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    window.addEventListener('deviceorientation', onTilt);
    return () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('deviceorientation', onTilt);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return (
    <div ref={ref} className={`card-detail-art holo${plain ? ' holo-plain' : ''}${owned ? ' holo-owned' : ''}${shiny && !plain ? ' holo-shiny' : ''}`}>
      {children}
      {!plain && (
        <>
          <span className="holo-foil" aria-hidden="true" />
          <span className="holo-glare" aria-hidden="true" />
          {/* One pass of light when the page opens, and again when the first copy is added. */}
          <span key={owned ? 'owned' : 'open'} className="holo-sweep" aria-hidden="true" />
        </>
      )}
    </div>
  );
}
