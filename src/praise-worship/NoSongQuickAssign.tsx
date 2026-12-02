import { useEffect, useRef, useState } from 'react';
import { Music, Search } from 'lucide-react';
import { noSongAssignment } from '../../shared/golive-quick.js';
import { songAssignment } from '../../shared/pw.js';
import { bridge } from '../live/bridge';
import type { HymnSummary } from '../lyrics/types';
import { useGoLiveT } from '../golive/strings';
import { errorText, updateSegment, usePw } from './store';
import type { PwSegment } from '../../shared/pw.js';

const MAX_RESULTS = 40;

/**
 * The Go Live lineup's NO SONG pill, as a button: it opens a searchable song picker in place, and the song picked is attached to that segment
 * (noSongAssignment), so the operator never leaves the console. The lineup saves as it does from the Planner. Escape or a click outside closes it.
 */
export function NoSongQuickAssign({ segment, index, label, variant = 'pill' }: { segment: PwSegment; index: number; label: string; variant?: 'pill' | 'banner' | 'attach' }) {
  const t = useGoLiveT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<HymnSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  // Songs for Praise & Worship (and the General ones), searched as the operator types.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setResults(null);
    const timer = window.setTimeout(() => {
      bridge.lyrics
        .listHymns({ search: query.trim(), primaryCategory: 'PRAISE_AND_WORSHIP' })
        .then((list) => {
          if (!alive) return;
          setResults(list.slice(0, MAX_RESULTS));
          setError(null);
        })
        .catch((err) => alive && setError(errorText(err)));
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const pick = (hymn: HymnSummary) => {
    // Read the card as it is now, not as it was when the picker opened: a song chosen meanwhile is never replaced.
    const current = usePw.getState().session?.segments[index];
    const same = current && current.key === segment.key ? current : null;
    // The attach button works on any card (songs join it); the NO SONG pill only fills a card that is still empty.
    const patch = same ? (variant === 'attach' ? songAssignment(same, hymn.id, null) : noSongAssignment(same, hymn.id)) : null;
    if (patch) updateSegment(index, patch);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t('noSongPickTip')}
        className={
          variant === 'attach'
            ? 'inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-md border border-accent/60 bg-accent/10 px-2.5 text-xs font-bold text-accent transition hover:bg-accent/20 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none'
            : variant === 'banner'
            ? 'inline-flex min-h-9 items-center rounded-lg border border-accent bg-accent px-3 text-sm font-bold text-on-accent transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none'
            : 'flex h-[18px] items-center rounded-full border border-accent/40 bg-accent/10 px-2 text-[10px] leading-none font-extrabold tracking-wide text-accent uppercase transition hover:border-accent hover:bg-accent/20 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none'
        }
      >
        {label}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={t('noSongPickTitle', { segment: segment.name })}
          className="absolute top-full left-0 z-30 mt-1 text-fg flex w-72 max-w-[80vw] flex-col gap-2 rounded-lg border border-fg/20 bg-surface p-2 shadow-2xl"
        >
          <p className="truncate px-1 text-[11px] font-semibold tracking-wider text-muted uppercase" title={segment.name}>
            {t('noSongPickTitle', { segment: segment.name })}
          </p>
          <label className="flex items-center gap-2 rounded-md border border-fg/15 bg-panel-2 px-2 focus-within:border-accent">
            <Search size={13} aria-hidden className="shrink-0 text-muted" />
            <input
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && results?.[0]) {
                  e.preventDefault();
                  pick(results[0]);
                }
              }}
              placeholder={t('noSongPickSearch')}
              aria-label={t('noSongPickSearch')}
              className="h-8 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none"
            />
          </label>
          {error ? (
            <p role="alert" className="px-1 text-xs text-danger">
              {error}
            </p>
          ) : results === null ? (
            <p className="px-1 text-xs text-muted">{t('noSongPickLoading')}</p>
          ) : results.length === 0 ? (
            <p className="px-1 text-xs text-muted">{t('noSongPickEmpty')}</p>
          ) : (
            <ul className="flex max-h-64 flex-col gap-px overflow-y-auto">
              {results.map((h) => (
                <li key={h.id}>
                  <button
                    type="button"
                    onClick={() => pick(h)}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-fg/90 transition hover:bg-fg/10 focus-visible:bg-fg/10 focus-visible:outline-none"
                  >
                    <Music size={12} aria-hidden className="shrink-0 opacity-70" />
                    <span className="min-w-0 flex-1 truncate" title={h.title}>
                      {h.title}
                    </span>
                    {h.musicalKey && <span className="shrink-0 font-mono text-[10px] text-faint">{h.musicalKey}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
