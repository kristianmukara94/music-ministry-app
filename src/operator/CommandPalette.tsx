import { useEffect, useMemo, useState } from 'react';
import { CornerDownLeft, Search } from 'lucide-react';
import { useT } from '../i18n/strings';
import { allMassParts, massPartName } from '../liturgy/massOrder';
import { setUi, useUi } from '../state/ui';
import { goToView } from '../golive/leaveGuard';
import { dispatch } from '../live/store';
import { bridge } from '../live/bridge';
import { READING_TYPES } from '../lectionary/types';
import type { HymnSummary } from '../lyrics/types';
import { openFindLyrics } from '../lyrics/find/open';
import { useLyT } from '../lyrics/strings';
import { projectMassPart } from './actions';
import { NAV } from './Sidebar';
import { useChurchName, useMinistryName } from '../context/ChurchProfileContext';

/** The Rosary sections Quick Jump opens (see the Rosary deck's pending jump), with the label shown for each. */
const ROSARY_JUMPS: { section: string; label: string }[] = [
  { section: 'intro', label: 'Introductory Prayers' },
  ...[1, 2, 3, 4, 5].map((d) => ({ section: `decade-${d}`, label: `Decade ${d}` })),
  { section: 'closing', label: 'Closing Prayers' },
];

/** Today's date as the Lectionary spells it (YYYY-MM-DD), in the laptop's own time zone. */
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** At most this many songs are listed, so a short query never buries the pages and readings. */
const SONG_LIMIT = 8;

interface Command {
  id: string;
  group: string;
  label: string;
  run: () => void;
}

export function CommandPalette() {
  const t = useT();
  const tLyrics = useLyT();
  const { paletteOpen, lang } = useUi();
  const churchName = useChurchName();
  const ministryName = useMinistryName();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  // The song library, read each time the palette opens, so a song added a moment ago is found.
  const [hymns, setHymns] = useState<HymnSummary[]>([]);
  useEffect(() => {
    if (!paletteOpen) return;
    let live = true;
    bridge.lyrics.listHymns({}).then((rows) => live && setHymns(rows)).catch(() => live && setHymns([]));
    return () => { live = false; };
  }, [paletteOpen]);

  const commands = useMemo<Command[]>(() => [
    ...NAV.map((n) => ({ id: `nav-${n.key}`, group: t('palette.go'), label: t(n.label), run: () => goToView(n.key) })),
    { id: 'find-lyrics', group: t('palette.go'), label: tLyrics('flOption'), run: () => openFindLyrics() },
    ...allMassParts().map((p) => ({ id: `mass-${p.id}`, group: t('palette.project'), label: massPartName(p, lang), run: () => projectMassPart(p.id) })),
    // Each reading slot of the day the Lectionary shows. Quick Jump opens it there.
    ...READING_TYPES.map((type) => ({
      id: `reading-${type}`, group: t('palette.reading'), label: type,
      run: () => {
        const date = useUi.getState().lectionaryDate ?? localToday();
        setUi({ view: 'lectionary', pendingFocus: { kind: 'reading', date, readingType: type } });
      },
    })),
    ...ROSARY_JUMPS.map((j) => ({
      id: `rosary-${j.section}`, group: t('palette.rosary'), label: `${t('nav.rosary')} · ${j.label}`,
      run: () => setUi({ view: 'rosary', pendingFocus: { kind: 'rosary', section: j.section } }),
    })),
    // The parish nameplate, from the parish profile. Left out until a name is set up.
    ...(churchName
      ? [{
          id: 'l3-parish', group: t('palette.project'), label: `${t('top.lowerThird')} · ${churchName}`,
          run: () => dispatch({ type: 'lowerThird/show', value: { line1: churchName, line2: ministryName }, manual: true }),
        }]
      : []),
  ], [t, lang, churchName, ministryName]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    const found = commands.filter((c) => c.label.toLowerCase().includes(q));
    // Songs are searched by title (and composer) once something is typed; the ones whose title starts with it come first.
    const songs = hymns
      .filter((h) => h.title.toLowerCase().includes(q) || h.composer.toLowerCase().includes(q))
      .sort((a, b) => Number(b.title.toLowerCase().startsWith(q)) - Number(a.title.toLowerCase().startsWith(q)))
      .slice(0, SONG_LIMIT)
      .map<Command>((h) => ({
        id: `song-${h.id}`, group: t('palette.song'), label: h.composer ? `${h.title} · ${h.composer}` : h.title,
        run: () => setUi({ view: 'lyrics', pendingFocus: { kind: 'hymn', id: h.id } }),
      }));
    return [...found, ...songs];
  }, [commands, query, hymns, t]);

  useEffect(() => {
    if (paletteOpen) {
      setQuery('');
      setCursor(0);
    }
  }, [paletteOpen]);

  if (!paletteOpen) return null;

  const close = () => setUi({ paletteOpen: false });
  const run = (c: Command | undefined) => {
    if (!c) return;
    close();
    c.run();
  };

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/75 backdrop-blur-sm p-4 pt-[14vh]" onClick={close}>
      <div role="dialog" aria-label={t('side.search')} className="flex max-h-full w-[min(600px,100%)] flex-col overflow-hidden rounded-xl border border-line-strong bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center gap-3 border-b border-line px-4">
          <Search size={16} className="text-muted" aria-hidden />
          <input
            autoFocus
            value={query}
            onChange={(e) => { setQuery(e.target.value); setCursor(0); }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close();
              if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, results.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
              if (e.key === 'Enter') run(results[cursor]);
            }}
            placeholder={t('palette.placeholder')}
            className="h-12 min-w-0 flex-1 bg-transparent text-md outline-none placeholder:text-faint"
          />
          <span className="kbd">Esc</span>
        </div>
        <ul className="max-h-[56vh] min-h-0 overflow-y-auto p-2" role="listbox">
          {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">{t('palette.empty')}</li>}
          {results.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === cursor}>
              <button type="button" onMouseEnter={() => setCursor(i)} onClick={() => run(c)}
                className={`flex min-h-9 w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm ${i === cursor ? 'bg-panel-2' : ''}`}>
                <span className="w-20 shrink-0 text-[11px] font-bold tracking-wider text-faint uppercase">{c.group}</span>
                <span className="min-w-0 flex-1 truncate font-semibold" title={c.label}>{c.label}</span>
                {i === cursor && <CornerDownLeft size={14} className="text-muted" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
