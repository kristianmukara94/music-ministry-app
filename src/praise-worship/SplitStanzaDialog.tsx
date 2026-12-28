import { useEffect, useRef, useState } from 'react';
import { Scissors, X } from 'lucide-react';
import { splitCutStanza, stripChords } from '../../shared/chords.js';
import { songSlidesOf } from '../../shared/song-slides.js';
import { bridge } from '../live/bridge';
import { liveLyrics, saveSongDefault, setLiveStanzas, type LiveStanza } from '../live/liveSongEdits';
import { useLive } from '../live/store';
import type { Hymn } from '../lyrics/types';
import { StanzaEditBox } from './HotEditForms';
import { saveSplitSong } from '../lyrics/saveSplitSong';
import { applySplitToSession } from './store';
import { usePwT } from './strings';
import { useLiveHotEditor } from './useLiveHotEditor';

const comparable = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/** Whether stanza `position` of `hymn` is the one the badge was pressed on: its words, without chords, are the slide's. */
function isShown(hymn: Hymn | null, position: number, shown: string | undefined): hymn is Hymn {
  const stanza = hymn && !hymn.deletedAt ? hymn.stanzas[position] : undefined;
  if (!stanza) return false;
  return shown === undefined || comparable(stripChords(stanza.lyricsText)) === comparable(shown);
}

/**
 * Splits the cut-off stanza and saves it at once. Pressed on Song Lyrics' preview, the song's own stanzas are split. Anywhere else, the split is saved as the song's slide arrangement and its words are not written. No word changes either way. Resolves to the number of slides made,
 * or the song to open in the edit box when the stanza has no two lines to part.
 */
async function splitAndSave({ hymnId, position, text: shown, origin }: { hymnId: number; position: number; text?: string; origin?: 'lyrics' }): Promise<{ made: number } | { edit: Hymn }> {
  const [played, stored] = await Promise.all([liveLyrics.getHymn(hymnId), bridge.lyrics.getHymn(hymnId)]);
  // Only a press on Song Lyrics' own preview writes the song's words. A press on the mirror or a console never does, whatever page is open.
  const inLibrary = origin === 'lyrics' && isShown(stored, position, shown);
  const hymn = inLibrary ? stored : isShown(played, position, shown) ? played : null;
  if (!hymn) throw new Error('That stanza has changed since the warning showed. Show the slide again.');
  const stanza = hymn.stanzas[position];
  const parts = splitCutStanza(stanza.lyricsText);
  if (!parts) return { edit: hymn };
  const pieces: LiveStanza[] = parts.map((lyricsText, k) => ({ ...(k === 0 ? { id: stanza.id } : {}), stanzaType: stanza.stanzaType, lyricsText }));
  const next: LiveStanza[] = [...hymn.stanzas.slice(0, position), ...pieces, ...hymn.stanzas.slice(position + 1)];
  let saved: Hymn | null;
  if (!inLibrary) {
    const live = await setLiveStanzas(hymn, next);
    await saveSongDefault(hymnId, songSlidesOf(live, { pagesOf: (s) => (s.pages?.length ? s.pages : [s.lyricsText]) }));
    saved = (await liveLyrics.getHymn(hymnId)) ?? live;
  } else {
    saved = await saveSplitSong(hymnId, next);
  }
  // An open lineup that sings the song in its own order gets each new part after the one before it.
  const ids = saved?.stanzas.slice(position, position + parts.length).map((s) => s.id) ?? [];
  for (let k = 1; k < ids.length; k += 1) applySplitToSession(hymnId, ids[k - 1], ids[k]);
  return { made: parts.length };
}

/**
 * The "Text cut off" badge, pressed on the mirror or a preview (in this window or the mirror's own): the operator window splits the stanza
 * into shorter ones at its line breaks and saves the song at once (see splitAndSave), and says so. A stanza with no two lines to part opens
 * in the edit box instead, to be shortened or broken by hand for this service.
 */
export function SplitStanzaDialog() {
  const t = usePwT();
  const request = useLive((s) => s.state.splitRequest);
  // Requests made before this window opened are not acted on; only a new press is.
  const seen = useRef(request?.seq ?? 0);
  const [open, setOpen] = useState<{ hymnId: number; position: number } | null>(null);
  const [hymn, setHymn] = useState<Hymn | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // The number of slides the stanza was split into, once it was; 0 before.
  const [done, setDone] = useState(0);
  const hot = useLiveHotEditor(hymn, setHymn);

  useEffect(() => {
    if (!request || request.seq <= seen.current) return;
    seen.current = request.seq;
    setOpen({ hymnId: request.hymnId, position: request.position });
    setDone(0);
    setFailed(null);
    setHymn(null);
    splitAndSave(request)
      .then((result) => ('edit' in result ? setHymn(result.edit) : setDone(result.made)))
      .catch((err) => setFailed(err instanceof Error ? err.message : String(err)));
  }, [request?.seq]);

  // The edit box opens on a stanza that could not be split by itself.
  useEffect(() => {
    if (open && hymn && !hot.editing && !done && hymn.stanzas[open.position]) hot.startEdit(open.position);
  }, [open, hymn?.id]);

  const close = () => {
    hot.cancel();
    setOpen(null);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (!done) return undefined;
    const timer = window.setTimeout(() => setOpen(null), 4000);
    return () => window.clearTimeout(timer);
  }, [done]);

  if (!open) return null;
  if (done) {
    return (
      <p role="status" className="fixed bottom-6 left-1/2 z-[80] -translate-x-1/2 rounded-lg border border-ok/40 bg-surface px-4 py-2 text-sm font-semibold text-ok shadow-2xl">
        {t('splitDone', { n: done })}
      </p>
    );
  }
  if (!hymn && !failed) return null;
  const stanza = hymn?.stanzas[open.position];

  const split = async () => setDone(await hot.commitSplit(open.position));
  const smartBreak = async () => setDone(await hot.commitSmartBreak(open.position));
  const save = async () => {
    if (await hot.commitEdit()) close();
  };

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/75 backdrop-blur-sm p-4 pt-title-bar">
      <div role="dialog" aria-modal="true" aria-labelledby="split-title" className="flex w-full max-w-xl flex-col gap-3 rounded-xl border border-line-strong bg-surface p-5 shadow-2xl">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="split-title" className="flex items-center gap-2 text-lg font-bold">
              <Scissors size={16} className="text-warn" aria-hidden />
              {t('splitTitle')}
            </h2>
            {hymn && <p className="truncate text-sm text-muted">{hymn.title}</p>}
          </div>
          <button type="button" onClick={close} aria-label={t('closeDialog')} title={t('closeDialog')} className="grid size-9 shrink-0 place-items-center rounded-md border border-fg/15 text-muted hover:text-fg">
            <X size={14} aria-hidden />
          </button>
        </header>
        {failed && <p role="alert" className="text-sm text-danger">{failed}</p>}
        {hot.error && <p role="alert" className="text-sm text-danger">{hot.error}</p>}
        {stanza && (
          <>
            <p className="text-sm text-muted">{t('splitHint')}</p>
            {stanza && hot.editing && <StanzaEditBox t={t} hot={hot} stanza={stanza} live={false} onSave={() => void save()} onSplit={() => void split()} onSmartBreak={() => void smartBreak()} />}
          </>
        )}
      </div>
    </div>
  );
}
