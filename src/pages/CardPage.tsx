import { Fragment, useEffect, useMemo, useState } from 'react';
import { useCatalog, useGame } from '@/app/context';
import { adjustQty, setNote, toggleWanted, useCollection, useEntry } from '@/data/collection';
import { VARIANT_KEYS, VARIANT_LABELS } from '@/data/db';
import { formatCardNumber } from '@/data/catalog';
import { isShiny } from '@/games/foil';
import { usePrices } from '@/data/prices';
import { cardImageUrl } from '@/data/types';
import { normalizeText } from '@/data/normalize';
import { AddToDeckButton } from '@/ui/AddToDeck';
import { CardGrid, CardTile, EmptyState, Img, QtyStepper, SetBadge, TopBar, CardPlaceholder, useChangeCount } from '@/ui/components';
import { HoloCard } from '@/ui/HoloCard';
import { HeartIcon, MinusIcon, PlusIcon } from '@/ui/icons';
import { ValuePanel } from '@/ui/ValuePanel';
import { href } from '@/ui/router';

export default function CardPage({ id }: { id: string }) {
  const index = useCatalog();
  const game = useGame();
  const collection = useCollection();
  const entry = useEntry(id);
  const prices = usePrices();
  const card = index.cardsById.get(id);
  const set = card ? index.setsById.get(card.set) : undefined;
  const [showVariants, setShowVariants] = useState(false);
  const [note, setNoteText] = useState(entry?.note ?? '');
  useEffect(() => setNoteText(entry?.note ?? ''), [entry?.note, id]);
  useEffect(() => {
    if (entry?.variants) setShowVariants(true);
  }, [entry?.variants]);

  const qtyChanged = useChangeCount(entry?.qty ?? 0);
  const wantChanged = useChangeCount(!!entry?.wanted);

  const otherPrintings = useMemo(() => {
    if (!card) return [];
    // Magic: the printings of this card, not of a token or an art card that shares its name.
    return (index.cardsByName.get(normalizeText(card.name)) ?? []).filter((c) => c.id !== card.id && (!card.oid || c.oid === card.oid));
  }, [index, card]);

  if (!card || !set) {
    return (
      <>
        <TopBar title="Unknown card" backTo="/search" />
        <EmptyState title="No such card" hint={id} />
      </>
    );
  }

  const qty = entry?.qty ?? 0;
  const wanted = !!entry?.wanted;
  const facts = game.facts(card, set, index);

  return (
    <>
      <TopBar title={card.name} subtitle={`${set.name} · ${formatCardNumber(card, set)}`} backTo={`/sets/${set.id}`} />
      <section className="card-detail">
        {/* Scryfall's pictures (Magic) are shown as they are: no tilt and nothing over them. */}
        <HoloCard owned={qty > 0} shiny={isShiny(card, entry)} plain={!!card.sid}>
          <Img
            src={cardImageUrl(card, set.series, 'high')}
            alt={card.name}
            className="card-detail-img"
            fallback={<CardPlaceholder card={card} />}
            eager
          />
        </HoloCard>
        <div className="card-detail-body">
          <div className="owned-panel">
            <div className="owned-row">
              <div>
                <div className="owned-label">In collection</div>
                <div key={qtyChanged} className={`owned-status${qtyChanged ? ' fx-bump' : ''}`}>
                  {qty > 0 ? `${qty} ${qty === 1 ? 'copy' : 'copies'}` : 'Not owned'}
                </div>
              </div>
              <QtyStepper cardId={card.id} qty={qty} size="lg" />
            </div>
            <div className="owned-actions">
              <button
                type="button"
                className={`btn ${wanted ? 'primary' : ''}${wanted && wantChanged ? ' fx-pop' : ''}`}
                onClick={() => void toggleWanted(card.id)}
                aria-pressed={wanted}
              >
                <HeartIcon size={18} filled={wanted} /> {wanted ? 'On wishlist' : 'Add to wishlist'}
              </button>
              <button type="button" className="btn ghost" onClick={() => setShowVariants((v) => !v)}>
                {showVariants ? 'Hide variants' : 'Track variants'}
              </button>
              <AddToDeckButton card={card} />
            </div>
            {showVariants && (
              <div className="variants">
                {VARIANT_KEYS.map((k) => {
                  const n = entry?.variants?.[k] ?? (k === 'normal' && !entry?.variants ? qty : 0);
                  return (
                    <div key={k} className="variant-row">
                      <span className="variant-name">{VARIANT_LABELS[k]}</span>
                      <div className="stepper stepper-sm">
                        <button
                          type="button"
                          className="stepper-btn"
                          aria-label={`Remove one ${VARIANT_LABELS[k]}`}
                          disabled={n <= 0}
                          onClick={() => void adjustQty(card.id, -1, k)}
                        >
                          <MinusIcon size={16} />
                        </button>
                        <span className="stepper-value">{n}</span>
                        <button
                          type="button"
                          className="stepper-btn"
                          aria-label={`Add one ${VARIANT_LABELS[k]}`}
                          onClick={() => void adjustQty(card.id, 1, k)}
                        >
                          <PlusIcon size={16} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <ValuePanel cardId={card.id} entry={entry} prices={prices} />

          <dl className="facts">
            <dt>Set</dt>
            <dd>
              <a className="link-row" href={href(`/sets/${set.id}`)}>
                <SetBadge set={set} size={28} /> {set.name}
                {set.abbr ? ` (${set.abbr})` : ''}
              </a>
            </dd>
            <dt>Number</dt>
            <dd>{formatCardNumber(card, set)}</dd>
            {facts.map((f) => (
              <Fragment key={f.label}>
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </Fragment>
            ))}
            <dt>Card id</dt>
            <dd className="mono">{card.id}</dd>
          </dl>

          <label className="note-field">
            <span>Note</span>
            <textarea
              value={note}
              placeholder="Condition, where it's stored, trade notes…"
              rows={2}
              onChange={(e) => setNoteText(e.target.value)}
              onBlur={() => {
                if ((entry?.note ?? '') !== note.trim()) void setNote(card.id, note);
              }}
            />
          </label>
        </div>
      </section>

      {otherPrintings.length > 0 && (
        <section>
          <h2 className="section-title">Other printings of {card.name}</h2>
          <CardGrid>
            {otherPrintings.map((c) => (
              <CardTile key={c.id} card={c} set={index.setsById.get(c.set)} entry={collection.get(c.id)} showSet />
            ))}
          </CardGrid>
        </section>
      )}
    </>
  );
}
