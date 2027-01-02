import { useMemo } from 'react';
import { useCatalog, useGame } from '@/app/context';
import { useSettings } from '@/app/settings';
import { adjustQty, useCollection, progressOf } from '@/data/collection';
import { formatCardNumber } from '@/data/catalog';
import { usePrices } from '@/data/prices';
import { groupByRarity } from '@/data/rarity';
import { asCardSort, sortByValue, sortCards, type CardSort } from '@/data/sorting';
import { formatCents } from '@/prices/format';
import { setLogoUrl, type CatalogCard } from '@/data/types';
import { CardGrid, CardTile, Chip, EmptyState, Img, ProgressBar, SetBadge, Toast, TopBar, useToast } from '@/ui/components';
import { celebrateAdd } from '@/ui/fx';
import { navigate } from '@/ui/router';
import { useSticky } from '@/ui/sticky';

type Filter = 'all' | 'owned' | 'missing' | 'wanted';

const priceText = (cents: number | undefined): string => (cents === undefined ? 'no price' : formatCents(cents));

export default function SetPage({ id }: { id: string }) {
  const index = useCatalog();
  const game = useGame();
  const collection = useCollection();
  const [settings] = useSettings();
  const [filter, setFilter] = useSticky<Filter>('set:filter', 'all');
  const [quickAdd, setQuickAdd] = useSticky('set:quickAdd', false);
  const prices = usePrices();
  const [storedSort, setSort] = useSticky<CardSort>('set:sort', 'natural');
  const sort = asCardSort(storedSort, !!prices);
  const [toast, showToast] = useToast();
  const set = index.setsById.get(id);
  const cards = useMemo(() => index.cardsBySet.get(id) ?? [], [index, id]);

  if (!set) {
    return (
      <>
        <TopBar title="Unknown set" backTo="/sets" />
        <EmptyState title="No such set" />
      </>
    );
  }

  const p = progressOf(cards, collection);
  const filtered = cards.filter((c) => {
    const e = collection.get(c.id);
    const owned = (e?.qty ?? 0) > 0;
    if (filter === 'owned') return owned;
    if (filter === 'missing') return !owned;
    if (filter === 'wanted') return !!e?.wanted;
    return true;
  });
  const visible = sort === 'value' && prices ? sortByValue(filtered, (c) => prices.each(c.id)) : sortCards(filtered, sort === 'value' || sort === 'rarity' ? 'natural' : sort, collection);
  const byRarity = sort === 'rarity' ? groupByRarity(game.id, visible, (c) => c) : null;
  const logo = setLogoUrl(set);
  const note = game.setNote?.(set);
  const tile = (c: CatalogCard) => (
    <CardTile
      key={c.id}
      card={c}
      set={set}
      entry={collection.get(c.id)}
      dim={settings.dimMissing}
      sub={sort === 'value' && prices ? `${formatCardNumber(c, set)} · ${priceText(prices.each(c.id))}` : undefined}
      onClick={
        quickAdd
          ? () => {
              const before = collection.get(c.id)?.qty ?? 0;
              const art = document.querySelector(`.card-tile[data-card="${CSS.escape(c.id)}"] .card-art`);
              void adjustQty(c.id, 1).then(() => celebrateAdd(index, c, before, art));
              showToast(`+1 ${c.name}`);
            }
          : () => navigate(`/card/${c.id}`)
      }
    />
  );

  return (
    <>
      <TopBar
        title={set.name}
        subtitle={`${set.seriesName}${set.abbr ? ` · ${set.abbr}` : ''}${set.releaseDate ? ` · ${set.releaseDate}` : ''}`}
        backTo="/sets"
        actions={<SetBadge set={set} size={40} />}
      >
        <div className="set-hero">
          {logo && <Img src={logo} alt={set.name} className="set-logo" eager />}
          <ProgressBar value={p.owned} max={p.total} label={`${p.owned} of ${p.total} cards collected`} />
          {note && <p className="set-note">{note.text}</p>}
        </div>
        <div className="chip-row">
          <Chip active={filter === 'all'} onClick={() => setFilter('all')}>
            All
          </Chip>
          <Chip active={filter === 'owned'} onClick={() => setFilter('owned')}>
            Owned
          </Chip>
          <Chip active={filter === 'missing'} onClick={() => setFilter('missing')}>
            Missing
          </Chip>
          <Chip active={filter === 'wanted'} onClick={() => setFilter('wanted')}>
            Wanted
          </Chip>
          <span className="chip-sep" />
          <Chip active={sort === 'natural'} onClick={() => setSort('natural')}>
            By number
          </Chip>
          <Chip active={sort === 'name'} onClick={() => setSort('name')}>
            A–Z
          </Chip>
          <Chip active={sort === 'owned'} onClick={() => setSort('owned')}>
            Most owned
          </Chip>
          <Chip active={sort === 'rarity'} onClick={() => setSort('rarity')}>
            Rarity
          </Chip>
          {prices && (
            <Chip active={sort === 'value'} onClick={() => setSort('value')}>
              Value
            </Chip>
          )}
          <span className="chip-sep" />
          <Chip active={quickAdd} onClick={() => setQuickAdd((v) => !v)} color="var(--accent)">
            {quickAdd ? '✓ Tap a card = +1' : 'Quick add'}
          </Chip>
        </div>
      </TopBar>
      {visible.length ? (
        byRarity ? (
          byRarity.map((g) => (
            <section key={g.name} className="collection-group" data-rarity={g.name}>
              <h2 className="rarity-title">
                {g.name} <span className="group-meta">{g.items.length}</span>
              </h2>
              <CardGrid>{g.items.map(tile)}</CardGrid>
            </section>
          ))
        ) : (
          <CardGrid>{visible.map(tile)}</CardGrid>
        )
      ) : (
        <EmptyState title="No cards match this filter" />
      )}
      <Toast message={toast} />
    </>
  );
}
