import { useMemo, useState } from 'react';
import { useCatalog, useGame } from '@/app/context';
import { formatCardNumber } from '@/data/catalog';
import { computeStats, useCollection } from '@/data/collection';
import { collectionValue, formatAsOf, usePrices } from '@/data/prices';
import { groupByRarity } from '@/data/rarity';
import { sortByValue } from '@/data/sorting';
import { formatCents } from '@/prices/format';
import { CardGrid, CardTile, Chip, EmptyState, SetBadge, TopBar } from '@/ui/components';
import { GameSwitch } from '@/ui/GameSwitch';
import { GearIcon } from '@/ui/icons';
import { href } from '@/ui/router';
import { useSticky } from '@/ui/sticky';
import { Binder } from './collection/Binder';
import { groupBySet, pocketsOf, type PageSize } from './collection/binder-pages';
import { DecksTab } from './collection/DecksTab';

type Tab = 'owned' | 'wanted' | 'decks';
type View = 'sets' | 'binder' | 'rarity' | 'value';

/** How many cards the "Value" view and each rarity list at first, and add with each "Show more". */
const VALUE_PAGE = 120;

export default function CollectionPage() {
  const index = useCatalog();
  const game = useGame();
  const collection = useCollection();
  const [tab, setTab] = useSticky<Tab>(`${game.id}:collection:tab`, 'owned');
  const prices = usePrices();
  const [storedView, setView] = useSticky<View>(`${game.id}:collection:view`, 'sets');
  // The value view needs prices: without them (turned off, not downloaded yet) the sets are shown.
  const view: View = storedView === 'value' && !prices ? 'sets' : storedView;
  const [valueShown, setValueShown] = useState(VALUE_PAGE);
  const [rarityShown, setRarityShown] = useState<Record<string, number>>({});
  const [perPage, setPerPage] = useSticky<PageSize>(`${game.id}:binder:perPage`, 9);
  const [open, setOpen] = useSticky<Set<string>>(`${game.id}:collection:open`, () => new Set());

  const stats = useMemo(() => computeStats(collection, index), [collection, index]);

  // Set by set, newest first, in number order; the deck editor's "From my binder" picker shares this grouping.
  const groups = useMemo(() => groupBySet(collection, index, tab === 'decks' ? 'owned' : tab), [collection, index, tab]);

  // The binder holds the same cards in the same order, set by set.
  const pockets = useMemo(() => pocketsOf(groups), [groups]);

  // Every card under its rarity, rarest first; within one, set by set as above.
  const rarities = useMemo(
    () => (view === 'rarity' ? groupByRarity(game.id, groups.flatMap((g) => g.cards.map((card) => ({ card, set: g.set }))), (p) => p.card) : []),
    [view, game.id, groups],
  );

  // What the owned copies come to, and for the wishlist what one copy of each card would cost.
  const worth = useMemo(() => {
    if (!prices) return null;
    const of = (cardId: string) => (tab === 'wanted' ? prices.each(cardId) : prices.owned(collection.get(cardId)));
    const bySet = new Map<string, number>();
    for (const g of groups) bySet.set(g.set.id, g.cards.reduce((sum, c) => sum + (of(c.id) ?? 0), 0));
    const ranked = sortByValue(
      groups.flatMap((g) => g.cards.map((card) => ({ card, set: g.set }))),
      (p) => of(p.card.id),
    );
    return { total: collectionValue(prices, collection.values()), bySet, ranked, of };
  }, [prices, groups, collection, tab]);

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <>
      <TopBar
        title="Collection"
        subtitle={`${stats.totalCopies} ${stats.totalCopies === 1 ? 'card' : 'cards'} · ${stats.uniqueCards} unique`}
        actions={
          <>
            <GameSwitch compact />
            <a className="icon-btn" href={href('/settings')} aria-label="Settings">
              <GearIcon />
            </a>
          </>
        }
      >
        <div className="stat-row">
          <Stat value={stats.totalCopies} label="cards" />
          <Stat value={stats.uniqueCards} label="unique" />
          {worth && <Stat value={formatCents(worth.total.cents, true)} label="value" />}
          <Stat value={stats.groupsOwned} label={game.groupLabel} />
          <Stat value={stats.setsTouched} label="sets" />
          <Stat value={stats.wanted} label="wanted" />
        </div>
        <div className="chip-row">
          <Chip active={tab === 'owned'} onClick={() => setTab('owned')}>
            Owned
          </Chip>
          <Chip active={tab === 'wanted'} onClick={() => setTab('wanted')}>
            Wishlist
          </Chip>
          <Chip active={tab === 'decks'} onClick={() => setTab('decks')}>
            Decks
          </Chip>
          {tab !== 'decks' && (
            <>
              <span className="chip-sep" />
              <Chip active={view === 'sets'} onClick={() => setView('sets')}>
                By set
              </Chip>
              <Chip active={view === 'binder'} onClick={() => setView('binder')}>
                Binder
              </Chip>
              <Chip active={view === 'rarity'} onClick={() => setView('rarity')}>
                Rarity
              </Chip>
              {prices && (
                <Chip active={view === 'value'} onClick={() => setView('value')}>
                  Value
                </Chip>
              )}
            </>
          )}
        </div>
      </TopBar>

      {tab === 'decks' ? (
        <DecksTab />
      ) : groups.length === 0 ? (
        <EmptyState
          title={tab === 'owned' ? 'Your collection is empty' : 'Your wishlist is empty'}
          hint={
            tab === 'owned'
              ? 'Scan cards with the camera, or open a set and use Quick add.'
              : 'Open any card and tap “Add to wishlist”.'
          }
          action={
            <div className="empty-actions">
              <a className="btn primary" href={href('/scan')}>
                Scan cards
              </a>
              <a className="btn" href={href('/sets')}>
                Browse sets
              </a>
            </div>
          }
        />
      ) : view === 'binder' ? (
        <Binder pockets={pockets} collection={collection} storageKey={`${game.id}:${tab}`} perPage={perPage} onPerPage={setPerPage} />
      ) : view === 'rarity' ? (
        rarities.map((g) => {
          const shown = rarityShown[g.name] ?? VALUE_PAGE;
          const copies = g.items.reduce((n, p) => n + (collection.get(p.card.id)?.qty ?? 0), 0);
          return (
            <section key={g.name} className="collection-group" data-rarity={g.name}>
              <h2 className="rarity-title">
                {g.name}{' '}
                <span className="group-meta">
                  {g.items.length.toLocaleString()} {tab === 'owned' ? `unique · ${copies.toLocaleString()} ${copies === 1 ? 'card' : 'cards'}` : 'wanted'}
                </span>
              </h2>
              <CardGrid>
                {g.items.slice(0, shown).map(({ card, set }) => (
                  <CardTile key={card.id} card={card} set={set} entry={collection.get(card.id)} sub={`${set.abbr || set.name} · ${formatCardNumber(card, set)}`} />
                ))}
              </CardGrid>
              {g.items.length > shown && (
                <div className="btn-row value-more-row">
                  <button type="button" className="btn" onClick={() => setRarityShown((m) => ({ ...m, [g.name]: shown + VALUE_PAGE }))}>
                    Show more ({(g.items.length - shown).toLocaleString()} left)
                  </button>
                </div>
              )}
            </section>
          );
        })
      ) : view === 'value' && worth && prices ? (
        <section className="collection-group">
          <p className="hint value-note">
            {tab === 'owned'
              ? `About ${formatCents(worth.total.cents)} for ${worth.total.priced.toLocaleString()} of your ${worth.total.owned.toLocaleString()} cards`
              : 'What one copy of each card sells for'}
            : TCGplayer market prices of {formatAsOf(prices.asOf)}, for near-mint copies. An estimate, not an offer.
          </p>
          <CardGrid>
            {worth.ranked.slice(0, valueShown).map(({ card, set }) => {
              const cents = worth.of(card.id);
              return (
                <CardTile
                  key={card.id}
                  card={card}
                  set={set}
                  entry={collection.get(card.id)}
                  sub={`${cents === undefined ? 'no price' : formatCents(cents)} · ${set.abbr || formatCardNumber(card, set)}`}
                />
              );
            })}
          </CardGrid>
          {worth.ranked.length > valueShown && (
            <div className="btn-row value-more-row">
              <button type="button" className="btn" onClick={() => setValueShown((n) => n + VALUE_PAGE)}>
                Show more ({(worth.ranked.length - valueShown).toLocaleString()} left)
              </button>
            </div>
          )}
        </section>
      ) : (
        groups.map((g) => {
          const expanded = open.has(g.set.id) || groups.length <= 3;
          return (
            <section key={g.set.id} className="collection-group">
              <button type="button" className="group-header" onClick={() => toggle(g.set.id)} aria-expanded={expanded}>
                <SetBadge set={g.set} size={32} />
                <span className="group-title">{g.set.name}</span>
                <span className="group-meta">
                  {g.cards.length} {tab === 'owned' ? `unique · ${g.copies} ${g.copies === 1 ? 'card' : 'cards'}` : 'wanted'}
                  {worth?.bySet.get(g.set.id) ? ` · ${formatCents(worth.bySet.get(g.set.id)!, true)}` : ''} {expanded ? '▾' : '▸'}
                </span>
              </button>
              {expanded && (
                <CardGrid>
                  {g.cards.map((c) => (
                    <CardTile key={c.id} card={c} set={g.set} entry={collection.get(c.id)} />
                  ))}
                </CardGrid>
              )}
            </section>
          );
        })
      )}
    </>
  );
}

function Stat({ value, label }: { value: number | string; label: string }) {
  return (
    <div className="stat">
      <div className="stat-value">{typeof value === 'number' ? value.toLocaleString() : value}</div>
      <div className="stat-label">{label}</div>
    </div>
  );
}
