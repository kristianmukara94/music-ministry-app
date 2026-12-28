import { useEffect, useMemo, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { hasChords } from '../../shared/chords.js';
import { findDuplicates, findJunk, suggestTags, type CleanupSong } from '../../shared/hymnal-cleanup.js';
import { bridge } from '../live/bridge';
import type { LyT } from './strings';
import { confirmDialog } from '../components/AppDialog';

const api = bridge.lyrics;
const BTN = 'h-9 rounded-md border px-3 text-[11px] font-bold tracking-wide uppercase transition disabled:cursor-not-allowed disabled:opacity-40';
const PLAIN = `${BTN} border-fg/20 bg-panel-2 text-fg hover:bg-fg/10`;
const PRIMARY = `${BTN} border-accent bg-accent text-on-accent hover:brightness-110`;
const DANGER = `${BTN} border-danger bg-danger text-white hover:brightness-110`;

const firstLine = (song: CleanupSong) => (song.text ?? '').split('\n').find((line) => line.trim()) ?? '';

/** Flips one key in a set, as a new set. */
const toggled = <T,>(set: Set<T>, key: T) => {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
};

/**
 * Clean & Auto-Tag Hymnal. Two reviews over the whole library: junk and duplicate songs to delete, and suggested languages and Holy Mass
 * parts to apply. Nothing changes until the operator presses a button; deleted songs go to Recently deleted.
 */
export function HymnalCleanupModal({ onClose, onChanged, t }: { onClose: () => void; onChanged: () => void; t: LyT }) {
  const [tab, setTab] = useState<'junk' | 'tags' | 'chords'>('junk');
  const [songs, setSongs] = useState<CleanupSong[] | null>(null);
  const [categoryNames, setCategoryNames] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The junk songs ticked for deletion, and the copy to keep in each duplicate group.
  const [junkPicked, setJunkPicked] = useState<Set<number>>(new Set());
  const [keep, setKeep] = useState<Record<string, number>>({});
  // The suggestions ticked, as `lang:<id>` and `cat:<id>`.
  const [tagPicked, setTagPicked] = useState<Set<string>>(new Set());

  const junk = useMemo(() => findJunk(songs ?? []), [songs]);
  const duplicates = useMemo(() => findDuplicates(songs ?? []), [songs]);
  const suggestions = useMemo(() => suggestTags(songs ?? [], categoryNames), [songs, categoryNames]);

  const chorded = useMemo(() => (songs ?? []).filter((s) => hasChords(s.text ?? '')), [songs]);

  const load = async () => {
    const [list, categories] = await Promise.all([api.hymnalAudit(), api.listSongCategories()]);
    const names = categories.map((c) => c.name);
    setSongs(list);
    setCategoryNames(names);
    // A junk title over a whole song is more likely a mistyped title than junk, so it starts unticked.
    setJunkPicked(new Set(findJunk(list).filter((j) => (j.song.stanzaCount ?? 0) <= 1).map((j) => j.song.id)));
    // A language is ticked only on a song still marked English (the form's default), never to move it between Tagalog and Cebuano; a category only on a song that has none, so the operator's own filing is not changed by default.
    setTagPicked(new Set(suggestTags(list, names).flatMap((s) => [
      ...(s.language && s.song.language === 'EN' ? [`lang:${s.song.id}`] : []),
      ...(s.songCategory && s.unfiled ? [`cat:${s.song.id}`] : []),
    ])));
  };

  useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  /** Runs one change, then reads the library again so the lists show what is left. */
  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      setDone(await work());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    try {
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };

  const remove = async (ids: number[]) => {
    if (ids.length === 0 || !(await confirmDialog(t('cleanupConfirmDelete', { n: ids.length })))) return;
    void run(async () => {
      for (const id of ids) await api.deleteHymn(id);
      return t('cleanupDeleted', { n: ids.length });
    });
  };

  const extrasOf = (group: (typeof duplicates)[number]) => {
    const kept = keep[group.key] ?? group.songs[0].id;
    return group.songs.filter((s) => s.id !== kept).map((s) => s.id);
  };
  const identical = duplicates.filter((g) => g.sameWords);

  const changes = suggestions.flatMap((s) => {
    const language = s.language && tagPicked.has(`lang:${s.song.id}`) ? s.language : undefined;
    const songCategory = s.songCategory && tagPicked.has(`cat:${s.song.id}`) ? s.songCategory : undefined;
    return language || songCategory ? [{ id: s.song.id, language, songCategory }] : [];
  });

  const strip = async () => {
    if (!(await confirmDialog(t('cleanupConfirmStrip', { n: chorded.length })))) return;
    void run(async () => {
      const result = await api.stripSongChords(chorded.map((s) => s.id));
      return t('cleanupStripped', { n: result.changed, skipped: result.skipped });
    });
  };

  const songLine = (song: CleanupSong) => (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-semibold text-fg">{song.title}</span>
      <span className="block truncate text-[11px] text-muted">
        {[song.useCount ? t('cleanupUsedIn', { n: song.useCount }) : '', t('stanzaCount', { n: song.stanzaCount ?? 0 }), t(`lang_${song.language}`), song.composer, firstLine(song)].filter(Boolean).join(' · ')}
      </span>
    </span>
  );

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 pt-title-bar" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t('cleanupTitle')} className="flex max-h-dialog w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
        <div className="flex items-center gap-3 border-b border-line p-4">
          <h2 className="min-w-0 flex-1 text-lg font-bold text-fg">{t('cleanupTitle')}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t('cleanupClose')} className="grid size-9 place-items-center rounded text-muted hover:text-fg">
            <X size={16} aria-hidden />
          </button>
        </div>
        <div role="tablist" className="flex gap-2 border-b border-line px-4 py-2">
          {(['junk', 'tags', 'chords'] as const).map((id) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={tab === id ? PRIMARY : PLAIN}>
              {id === 'junk' ? `${t('cleanupJunkTab')} (${junk.length + duplicates.length})` : id === 'tags' ? `${t('cleanupTagTab')} (${suggestions.length})` : `${t('cleanupChordTab')} (${chorded.length})`}
            </button>
          ))}
          {busy && <Loader2 size={16} className="ml-auto self-center animate-spin text-muted" aria-hidden />}
        </div>
        {error && <p role="alert" className="border-b border-line px-4 py-2 text-sm text-danger">{error}</p>}
        {done && <p role="status" className="border-b border-line px-4 py-2 text-sm text-ok">{done}</p>}

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {songs === null ? (
            <p className="text-sm text-muted">{t('cleanupScanning')}</p>
          ) : tab === 'junk' ? (
            <>
              <h3 className="text-[11px] font-semibold tracking-wider text-accent uppercase">{t('cleanupJunkHeading')}</h3>
              {junk.length === 0 && <p className="mt-1 text-sm text-muted">{t('cleanupNone')}</p>}
              <ul className="mt-2 flex flex-col gap-1">
                {junk.map(({ song, reason }) => (
                  <li key={song.id}>
                    <label className="flex items-center gap-3 rounded-md border border-line bg-panel-2 px-3 py-2">
                      <input type="checkbox" checked={junkPicked.has(song.id)} onChange={() => setJunkPicked((s) => toggled(s, song.id))} />
                      {songLine(song)}
                      <span className="shrink-0 text-[11px] text-warn">{t(reason === 'number' ? 'cleanupReasonNumber' : 'cleanupReasonChords')}</span>
                    </label>
                  </li>
                ))}
              </ul>
              {junk.length > 0 && (
                <button type="button" disabled={busy || junkPicked.size === 0} onClick={() => remove(junk.map((j) => j.song.id).filter((id) => junkPicked.has(id)))} className={`mt-2 ${DANGER}`}>
                  {t('cleanupDeleteSelected', { n: junkPicked.size })}
                </button>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <h3 className="mr-auto text-[11px] font-semibold tracking-wider text-accent uppercase">{t('cleanupDupHeading')}</h3>
                {identical.length > 0 && (
                  <button type="button" disabled={busy} onClick={() => remove(identical.flatMap(extrasOf))} className={PLAIN}>
                    {t('cleanupMergeIdentical', { n: identical.length })}
                  </button>
                )}
              </div>
              <p className="mt-1 text-xs text-muted">{t('cleanupDupHint')}</p>
              {duplicates.length === 0 && <p className="mt-1 text-sm text-muted">{t('cleanupNone')}</p>}
              {duplicates.map((group) => (
                <fieldset key={group.key} className="mt-2 rounded-md border border-line p-2">
                  <legend className={`px-1 text-[11px] font-semibold ${group.sameWords ? 'text-ok' : 'text-warn'}`}>
                    {t(group.sameWords ? 'cleanupSameWords' : 'cleanupDifferentWords')}
                  </legend>
                  {group.songs.map((song) => (
                    <label key={song.id} className="flex items-center gap-3 px-1 py-1">
                      <input
                        type="radio"
                        name={`dup-${group.key}`}
                        checked={(keep[group.key] ?? group.songs[0].id) === song.id}
                        onChange={() => setKeep((k) => ({ ...k, [group.key]: song.id }))}
                      />
                      {songLine(song)}
                    </label>
                  ))}
                  <button type="button" disabled={busy} onClick={() => remove(extrasOf(group))} className={`mt-1 ${PLAIN}`}>
                    {t('cleanupKeepOne')}
                  </button>
                </fieldset>
              ))}
            </>
          ) : tab === 'chords' ? (
            <>
              <h3 className="text-[11px] font-semibold tracking-wider text-accent uppercase">{t('cleanupChordHeading')}</h3>
              <p className="mt-1 text-xs text-muted">{t('cleanupChordHint')}</p>
              {chorded.length === 0 && <p className="mt-2 text-sm text-muted">{t('cleanupNone')}</p>}
              <ul className="mt-2 flex flex-col gap-1">
                {chorded.map((song) => (
                  <li key={song.id} className="flex items-center gap-3 rounded-md border border-line bg-panel-2 px-3 py-2">
                    {songLine(song)}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p className="text-xs text-muted">{t('cleanupTagHint')}</p>
              {suggestions.length === 0 && <p className="mt-2 text-sm text-muted">{t('cleanupNone')}</p>}
              <ul className="mt-2 flex flex-col gap-1">
                {suggestions.map((s) => (
                  <li key={s.song.id} className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-panel-2 px-3 py-2">
                    {songLine(s.song)}
                    {s.language && (
                      <label className="flex shrink-0 items-center gap-1.5 text-xs text-fg">
                        <input type="checkbox" checked={tagPicked.has(`lang:${s.song.id}`)} onChange={() => setTagPicked((p) => toggled(p, `lang:${s.song.id}`))} />
                        {t(`lang_${s.song.language}`)} → <strong>{t(`lang_${s.language}`)}</strong>
                      </label>
                    )}
                    {s.songCategory && (
                      <label className="flex shrink-0 items-center gap-1.5 text-xs text-fg">
                        <input type="checkbox" checked={tagPicked.has(`cat:${s.song.id}`)} onChange={() => setTagPicked((p) => toggled(p, `cat:${s.song.id}`))} />
                        <strong>{s.songCategory}</strong>
                      </label>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        {tab === 'chords' && chorded.length > 0 && (
          <div className="flex justify-end border-t border-line p-3">
            <button type="button" disabled={busy} onClick={strip} className={PRIMARY}>
              {t('cleanupStripChords', { n: chorded.length })}
            </button>
          </div>
        )}
        {tab === 'tags' && suggestions.length > 0 && (
          <div className="flex justify-end border-t border-line p-3">
            <button
              type="button"
              disabled={busy || changes.length === 0}
              onClick={() => void run(async () => t('cleanupApplied', { n: await api.updateHymnTags(changes) }))}
              className={PRIMARY}
            >
              {t('cleanupApply', { n: changes.length })}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
