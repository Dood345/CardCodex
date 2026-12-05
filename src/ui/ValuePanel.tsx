import { useState } from 'react';
import type { CollectionEntry } from '@/data/db';
import { formatAsOf, type Prices } from '@/data/prices';
import { formatCents } from '@/prices/format';

/** How many finishes are listed before "Show all" (a Yu-Gi-Oh! reprint set can have a dozen rarities of one code). */
const SHOWN = 8;

/**
 * The card page's value block: what each finish of the card sells for, the date the prices are from,
 * and what the owned copies come to. Nothing is drawn while there are no prices at all (values turned
 * off, or never downloaded).
 */
export function ValuePanel({ cardId, entry, prices }: { cardId: string; entry: CollectionEntry | undefined; prices: Prices | null }) {
  const [all, setAll] = useState(false);
  if (!prices) return null;
  const list = prices.of(cardId);
  // On the way from one card to another the entry is the previous card's for a moment: not this card's copies.
  const mine = entry?.cardId === cardId ? entry : undefined;
  const owned = prices.owned(mine);
  const qty = mine?.qty ?? 0;
  const shown = all ? list : list.slice(0, SHOWN);
  return (
    <div className="value-panel">
      <div className="value-head">
        <span className="owned-label">Estimated value</span>
        <span className="value-date">TCGplayer market price · {formatAsOf(prices.asOf)}</span>
      </div>
      {list.length === 0 ? (
        <div className="value-none">No price for this card</div>
      ) : (
        <ul className="value-list">
          {shown.map((p) => (
            <li key={p.label}>
              <span className="value-finish">{p.label}</span>
              <span className="value-amount">{formatCents(p.cents)}</span>
            </li>
          ))}
        </ul>
      )}
      {list.length > SHOWN && (
        <button type="button" className="btn ghost value-more" onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show all ${list.length}`}
        </button>
      )}
      {owned !== undefined && (
        <div className="value-owned">
          Your {qty === 1 ? 'copy' : `${qty} copies`}: about <strong>{formatCents(owned)}</strong>
          {/* Which finish the copies were counted as, when the card has several and nothing says which they are. */}
          {list.length > 1 && !mine?.variants && <small className="value-counted">Counted as {list[0].label}.</small>}
        </div>
      )}
    </div>
  );
}
