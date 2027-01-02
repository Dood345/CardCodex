/**
 * "Which set are these from?": asked before scanning in a game whose printings can look alike (Magic). The
 * sets chosen are where the scanner looks first; a card that is in none of them is still found.
 */
import { useEffect, useMemo, useState } from 'react';
import { useCatalog, useGame } from '@/app/context';
import { useSettings } from '@/app/settings';
import { normalizeText } from '@/data/normalize';
import type { CatalogSet } from '@/data/types';
import { SetBadge, Sheet } from '@/ui/components';
import { CheckIcon } from '@/ui/icons';

/** Rows listed at once; typing narrows the rest. */
const SHOWN = 60;
const NONE: readonly string[] = [];

/** The sets the user chose for this game, and how to change them. Ids the catalog no longer has are left out. */
export function useScanSets(): [readonly string[], (ids: string[]) => void] {
  const index = useCatalog();
  const game = useGame();
  const [settings, update] = useSettings();
  const stored = game.scanSets ? (settings.scanSets[game.id] ?? NONE) : NONE;
  const ids = useMemo(() => stored.filter((id) => index.setsById.has(id)), [stored, index]);
  return [ids, (next) => update({ scanSets: { ...settings.scanSets, [game.id]: next } })];
}

/** Sets whose name, code or year hold every word of `query`, newest first. */
export function findSets(sets: readonly CatalogSet[], query: string): CatalogSet[] {
  const words = normalizeText(query).split(' ').filter(Boolean);
  const hits = sets.filter((s) => {
    const text = ` ${normalizeText(`${s.name} ${s.id} ${s.abbr ?? ''} ${(s.releaseDate ?? '').slice(0, 4)}`)}`;
    return words.every((w) => text.includes(` ${w}`));
  });
  return hits.sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''));
}

/** The button that says which sets are scanned, and the sheet behind it. Nothing in a game without `scanSets`. */
export function SetPicker() {
  const index = useCatalog();
  const game = useGame();
  const [chosen, choose] = useScanSets();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => setQuery(''), [open]);
  const first = game.scanSets?.first ?? NONE;
  const found = useMemo(() => (open ? findSets(index.catalog.sets, query) : []), [open, index, query]);
  if (!game.scanSets) return null;

  const names = chosen.map((id) => index.setsById.get(id)!.name);
  const label = names.length === 0 ? 'Any set' : names.length <= 2 ? names.join(', ') : `${names[0]} and ${names.length - 1} more`;
  const toggle = (id: string) => choose(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  const row = (s: CatalogSet) => {
    const on = chosen.includes(s.id);
    return (
      <button key={s.id} type="button" className={`scan-candidate${on ? ' current' : ''}`} role="checkbox" aria-checked={on} data-scan-set={s.id} onClick={() => toggle(s.id)}>
        <SetBadge set={s} size={32} />
        <div className="cand-body">
          <div className="cand-name">{s.name}</div>
          <div className="cand-sub">
            {s.id.toUpperCase()} · {(s.releaseDate ?? '').slice(0, 4) || 'unknown'}
          </div>
        </div>
        {on && <CheckIcon size={18} />}
      </button>
    );
  };
  const section = (title: string, sets: CatalogSet[]) =>
    sets.length > 0 && (
      <div className="scan-candidates">
        <div className="scan-section-label">{title}</div>
        {sets.map(row)}
      </div>
    );
  const byId = (ids: readonly string[]) => ids.flatMap((id) => index.setsById.get(id) ?? []);
  const typed = query.trim() !== '';
  const rest = found.filter((s) => typed || (!chosen.includes(s.id) && !first.includes(s.id)));

  return (
    <>
      <button type="button" className={`chip scan-sets${chosen.length ? ' active' : ''}`} data-scan-sets onClick={() => setOpen(true)}>
        Set: {label} ▾
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Which set are these from?" className="set-picker">
        <p className="cand-ask">{game.scanSets.why}</p>
        <input
          className="search-input"
          type="search"
          placeholder="Set name, code or year…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
        {!typed && section('Chosen', byId(chosen))}
        {!typed && section(game.scanSets.firstLabel, byId(first.filter((id) => !chosen.includes(id))))}
        {section(typed ? `${rest.length} set${rest.length === 1 ? '' : 's'}` : 'All sets, newest first', rest.slice(0, SHOWN))}
        {rest.length > SHOWN && <div className="cand-ask">{rest.length - SHOWN} more: type a name, code or year above.</div>}
        <div className="sheet-actions">
          {chosen.length > 0 && (
            <button type="button" className="btn ghost" onClick={() => choose([])}>
              Any set
            </button>
          )}
          <button type="button" className="btn primary" onClick={() => setOpen(false)}>
            Done
          </button>
        </div>
      </Sheet>
    </>
  );
}
