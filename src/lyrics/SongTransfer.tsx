import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Loader2, Upload, X } from 'lucide-react';
import type { SongImportMode } from '../../shared/song-bundle';
import { bridge } from '../live/bridge';
import type { LyT } from './strings';
import type { SongImportPreview } from './types';

const api = bridge.lyrics;
const TOOL =
  'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-fg/15 px-2 text-xs font-semibold text-fg/80 transition hover:border-accent hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';
const BTN = 'h-8 rounded-md border px-3 text-[11px] font-bold tracking-wide uppercase transition disabled:cursor-not-allowed disabled:opacity-40';
const PLAIN = `${BTN} border-fg/20 bg-panel-2 text-fg hover:bg-fg/10`;
const PRIMARY = `${BTN} border-accent bg-accent text-on-accent hover:brightness-110`;

/** The first few titles of a long list, so a warning stays a few lines. */
const named = (titles: string[]) => (titles.length > 6 ? `${titles.slice(0, 6).join(', ')} … (+${titles.length - 6})` : titles.join(', '));

/**
 * The Hymn Library's Export and Import buttons. Export saves every song, or (when songs are ticked or the list is filtered) the ones the
 * operator chooses. Import reads a song file, shows what it would add, update and leave alone, and writes nothing until that is confirmed.
 */
export function SongTransfer({ pickedIds, filteredIds, onImportOpen, onImported, onNotice, onError, onStart, t }: {
  pickedIds: number[];
  /** The songs the filtered list shows, or null when nothing is filtering it. */
  filteredIds: number[] | null;
  onImportOpen: (open: boolean) => void;
  onImported: () => void;
  onNotice: (text: string) => void;
  onError: (err: unknown) => void;
  /** Called as an export or import begins, to clear an earlier error. */
  onStart: () => void;
  t: LyT;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [preview, setPreview] = useState<SongImportPreview | null>(null);
  const [mode, setMode] = useState<SongImportMode>('upsert');
  const [busy, setBusy] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const open = preview !== null;

  useEffect(() => {
    onImportOpen(open);
    return () => onImportOpen(false);
  }, [open]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const cancel = () => {
    if (!preview || busy) return;
    void api.importSongsCancel(preview.token).catch(() => undefined);
    setPreview(null);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && cancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /** Runs one step with the buttons held, so a double click never opens two file dialogs. */
  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    onStart();
    try {
      await work();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  };

  const exportSongs = (ids: number[] | null) => {
    setMenuOpen(false);
    void run(async () => {
      const saved = await api.exportSongs(ids);
      if (saved) onNotice(t('exportDone', { n: saved.count, file: saved.file }));
    });
  };

  const choose = () =>
    void run(async () => {
      const next = await api.importSongsPreview();
      if (!next) return;
      setMode('upsert');
      setPreview(next);
    });

  const apply = () =>
    void run(async () => {
      if (!preview) return;
      try {
        const done = await api.importSongsApply(preview.token, mode);
        const summary = t('importDone', { added: done.added, updated: done.updated, unchanged: done.unchanged });
        onNotice(done.kept ? `${summary} ${t('importKept', { n: done.kept })}` : summary);
        onImported();
      } finally {
        setPreview(null);
      }
    });

  const narrowed = pickedIds.length > 0 || (filteredIds !== null && filteredIds.length > 0);
  const choices = narrowed
    ? [
        { label: t('exportAll'), ids: null },
        ...(pickedIds.length > 0 ? [{ label: t('exportSelected', { n: pickedIds.length }), ids: pickedIds }] : []),
        ...(filteredIds && filteredIds.length > 0 ? [{ label: t('exportFiltered', { n: filteredIds.length }), ids: filteredIds }] : []),
      ]
    : [];

  return (
    <>
      <button type="button" onClick={choose} disabled={busy} title={t('transferImport')} className={TOOL}>
        <Upload size={13} aria-hidden />
        {t('importConfirm')}
      </button>
      <div ref={wrap} className="relative">
        <button
          type="button"
          onClick={() => (narrowed ? setMenuOpen((o) => !o) : exportSongs(null))}
          disabled={busy}
          aria-haspopup={narrowed ? 'menu' : undefined}
          aria-expanded={narrowed ? menuOpen : undefined}
          title={t('transferExport')}
          className={TOOL}
        >
          <Download size={13} aria-hidden />
          {t('exportShort')}
        </button>
        {menuOpen && narrowed && (
          <div role="menu" aria-label={t('transferExport')} className="absolute top-full right-0 z-30 mt-1.5 w-56 rounded-lg border border-fg/15 bg-surface p-1.5 shadow-2xl shadow-black/60">
            {choices.map((c) => (
              <button
                key={c.label}
                type="button"
                role="menuitem"
                onClick={() => exportSongs(c.ids)}
                className="block w-full rounded-md px-3 py-2 text-left text-sm font-semibold text-fg hover:bg-accent/10 focus-visible:bg-accent/10 focus-visible:outline-none"
              >
                {c.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* On the body, so the library panel's own clipping and backdrop blur never box the dialog in. */}
      {preview &&
        createPortal(
          <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
            <div role="dialog" aria-modal="true" aria-label={t('importTitle')} className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl">
              <div className="flex items-center gap-3 border-b border-line p-4">
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-bold text-fg">{t('importTitle')}</h2>
                  <p className="truncate text-xs text-muted">{preview.file}</p>
                </div>
                <button type="button" onClick={cancel} disabled={busy} aria-label={t('importCancel')} className="grid size-8 place-items-center rounded text-muted hover:text-fg">
                  <X size={16} aria-hidden />
                </button>
              </div>

              <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-4">
                <dl className="flex flex-col gap-1">
                  {(
                    [
                      ['importNew', preview.added, 'text-ok'],
                      [mode === 'upsert' ? 'importExisting' : 'importExistingKept', preview.updated, 'text-accent'],
                      ['importUnchanged', preview.unchanged, 'text-muted'],
                    ] as const
                  ).map(([key, count, tone]) => (
                    <div key={key} className="flex items-center gap-3 rounded-md border border-line bg-panel-2 px-3 py-2">
                      <dd className={`w-12 text-right text-lg font-extrabold tabular-nums ${tone}`}>{count}</dd>
                      <dt className="text-sm text-fg">{t(key)}</dt>
                    </div>
                  ))}
                </dl>

                {preview.newerHere.length > 0 && mode === 'upsert' && <p className="text-xs font-semibold text-warn">{t('importNewerHere', { titles: named(preview.newerHere) })}</p>}
                {preview.restored > 0 && <p className="text-xs text-muted">{t('importRestored', { n: preview.restored })}</p>}
                {preview.newCategories.length > 0 && <p className="text-xs text-muted">{t('importCategories', { titles: named(preview.newCategories) })}</p>}
                {preview.duplicates.length > 0 && <p className="text-xs text-muted">{t('importDuplicates', { titles: named(preview.duplicates) })}</p>}
                {preview.invalid > 0 && <p className="text-xs text-muted">{t('importInvalid', { n: preview.invalid })}</p>}

                <fieldset className="flex flex-col gap-1.5">
                  {(['upsert', 'addOnly'] as const).map((value) => (
                    <label key={value} className="flex items-center gap-2 text-sm text-fg">
                      <input type="radio" name="song-import-mode" checked={mode === value} onChange={() => setMode(value)} />
                      {t(value === 'upsert' ? 'importModeUpsert' : 'importModeAddOnly')}
                    </label>
                  ))}
                </fieldset>
              </div>

              <div className="flex justify-end gap-2 border-t border-line p-4">
                {busy && <Loader2 size={16} className="mr-auto self-center animate-spin text-muted" aria-hidden />}
                <button type="button" onClick={cancel} disabled={busy} className={PLAIN}>{t('importCancel')}</button>
                <button type="button" onClick={apply} disabled={busy || preview.added + preview.updated + preview.unchanged === 0} className={PRIMARY}>{t('importConfirm')}</button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
