import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, ClipboardCopy, ClipboardPaste, Globe, Loader2, Music, RotateCw, Search, WifiOff, X } from 'lucide-react';
import { DEFAULT_SOURCE, LYRIC_SOURCES, type LyricSourceId } from '../../../shared/web-address.js';
import type { ImportedSong } from '../../../shared/lyrics-extract.js';
import { bridge } from '../../live/bridge';
import { useUi } from '../../state/ui';
import { confirmDialog } from '../../components/AppDialog';
import { useLyT } from '../strings';
import { ImportSongDrawer } from './ImportSongDrawer';
import { closeFindLyrics } from './open';
import type { ReadError } from './types';
import { useWebPage } from './useWebPage';

const FOCUS = 'focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none';
const ICON = `grid size-9 shrink-0 place-items-center rounded-md border border-line-strong bg-surface-2 text-fg transition hover:bg-fg/10 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-surface-2 disabled:hover:text-fg ${FOCUS}`;
const PLAIN = `flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-line-strong bg-surface-2 px-3 text-xs font-semibold whitespace-nowrap text-fg transition hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`;
/** Below 1280px the secondary buttons are icons, named by their tooltip, so the address keeps room to be read and the bar stays one row. */
const WIDE_LABEL = 'hidden xl:inline';
const NOTICE_MS = 7000;

const READ_ERROR: Record<ReadError, string> = { nopage: 'flErrNopage', search: 'flErrSearch', empty: 'flErrEmpty', unread: 'flErrUnread', busy: 'flReading' };
const PAGE_ERROR = { offline: 'flOffline', failed: 'flFailed', blocked: 'flBlocked', crashed: 'flCrashed' } as const;

/** A card in the middle of the page's place, where there is no page to show. */
function Card({ icon, title, body, children }: { icon: ReactNode; title?: string; body: string; children?: ReactNode }) {
  return (
    <div className="absolute inset-0 grid place-items-center p-6">
      <div className="flex max-w-md flex-col items-center gap-3 rounded-xl border border-line bg-surface p-8 text-center">
        <span className="grid size-12 place-items-center rounded-xl border border-line-strong bg-surface-2 text-accent">{icon}</span>
        {title && <h3 className="text-lg font-bold text-fg">{title}</h3>}
        <p className="text-sm text-muted">{body}</p>
        {children}
      </div>
    </div>
  );
}

const siteName = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/**
 * Find Lyrics: a web browser over the page the operator is on, to look up a song and bring its words and chords into the library. The web page
 * is the main process's own view, shut off from the app; this component draws the bar above it and keeps its place. Nothing is read from a page
 * until Copy lyrics or Import this song is pressed, and nothing is saved until Save is pressed in the drawer.
 */
export function FindLyrics() {
  const t = useLyT();
  const request = useUi((s) => s.findLyrics);
  const view = useUi((s) => s.view);
  const showing = request?.view === view;
  const box = useRef<HTMLDivElement>(null);
  const address = useRef<HTMLInputElement>(null);
  const { state, covered } = useWebPage(box, showing);

  const [source, setSource] = useState<LyricSourceId>(DEFAULT_SOURCE);
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(false);
  // The words last searched for, so choosing another source looks for them there.
  const searched = useRef('');
  const [notice, setNotice] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);
  const [reading, setReading] = useState<'import' | 'copy' | null>(null);
  // The song being imported. Each one is a drawer of its own, so nothing of the last song is left in it.
  const [draft, setDraft] = useState<{ serial: number; song: ImportedSong | null; from: string } | null>(null);
  const unsaved = useRef(false);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const toAddress = () => {
    // The web page may hold the keyboard; the console takes it back before its own box can.
    void bridge.webLyrics.focus('app').catch(() => undefined);
    requestAnimationFrame(() => {
      address.current?.focus();
      address.current?.select();
    });
  };

  const go = async (words: string, on: LyricSourceId) => {
    if (!words.trim()) return toAddress();
    setNotice(null);
    try {
      const result = await bridge.webLyrics.go(words, on);
      if (result.error === 'blocked') setNotice({ text: t('flBlocked'), tone: 'warn' });
      if (!result.url) return;
      if (!/^https?:/i.test(words.trim())) searched.current = words.trim();
      setTyping(false);
      void bridge.webLyrics.focus('page');
    } catch {
      setNotice({ text: t(bridge.isElectron ? 'flFailed' : 'flDesktopOnly'), tone: 'warn' });
    }
  };

  // Asked for with words to look for (the library's "Find … on the web"), it searches for them; otherwise it waits for the operator to type.
  const serial = request?.serial ?? 0;
  useEffect(() => {
    if (!request) return;
    if (request.query) {
      setText(request.query);
      void go(request.query, source);
    } else toAddress();
  }, [serial]);

  // Told once by the main process: a page it would not open, and Ctrl+L pressed in the web page.
  useEffect(() => {
    if (state.blocked) setNotice({ text: t('flBlocked'), tone: 'warn' });
    if (state.focusAddress) toAddress();
  }, [state]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void go(text, source);
  };

  const changeSource = (id: LyricSourceId) => {
    setSource(id);
    const words = typing || !state.url ? text : searched.current;
    if (words.trim() && !/^https?:/i.test(words.trim())) void go(words, id);
  };

  /** True when the drawer may be replaced or closed: nothing in it is unsaved, or the operator agrees to lose it. */
  const mayLeaveDraft = async (question: string) => !draft || !unsaved.current || confirmDialog(t(question));

  const importPage = async () => {
    if (reading) return;
    setNotice(null);
    setReading('import');
    try {
      const result = await bridge.webLyrics.read();
      if (!result.song) {
        if (result.error !== 'busy') setNotice({ text: t(READ_ERROR[result.error ?? 'unread']), tone: 'warn' });
        return;
      }
      if (!(await mayLeaveDraft('imReplace'))) return;
      unsaved.current = true;
      setDraft((d) => ({ serial: (d?.serial ?? 0) + 1, song: result.song, from: siteName(result.url) }));
    } catch {
      setNotice({ text: t('flErrUnread'), tone: 'warn' });
    } finally {
      setReading(null);
    }
  };

  const copyPage = async () => {
    if (reading) return;
    setNotice(null);
    setReading('copy');
    try {
      const result = await bridge.webLyrics.copy();
      if (result.copied) setNotice({ text: t('flCopied', { n: result.copied }), tone: 'ok' });
      else if (result.error && result.error !== 'busy') setNotice({ text: t(READ_ERROR[result.error]), tone: 'warn' });
    } catch {
      setNotice({ text: t('flErrUnread'), tone: 'warn' });
    } finally {
      setReading(null);
    }
  };

  const paste = async () => {
    if (!(await mayLeaveDraft('imDiscard'))) return;
    unsaved.current = false;
    setDraft((d) => ({ serial: (d?.serial ?? 0) + 1, song: null, from: '' }));
  };

  const closeDraft = async () => {
    if (!(await mayLeaveDraft('imDiscard'))) return;
    unsaved.current = false;
    setDraft(null);
  };

  const close = async () => {
    if (await mayLeaveDraft('imDiscard')) closeFindLyrics();
  };

  const page = state.url !== '';
  const run = (action: 'back' | 'forward' | 'reload' | 'stop') => void bridge.webLyrics.run(action).catch(() => undefined);

  return (
    <section
      aria-label={t('flTitle')}
      data-find-lyrics
      className="no-drag absolute inset-0 z-[25] flex-col bg-canvas text-fg"
      style={{ display: showing ? 'flex' : 'none' }}
    >
      <div data-find-toolbar className="flex shrink-0 items-center gap-2 border-b border-line bg-surface px-3 py-2">
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={() => run('back')} disabled={!state.canGoBack} aria-label={t('flBack')} title={t('flBack')} className={ICON}>
            <ArrowLeft size={16} aria-hidden />
          </button>
          <button type="button" onClick={() => run('forward')} disabled={!state.canGoForward} aria-label={t('flForward')} title={t('flForward')} className={ICON}>
            <ArrowRight size={16} aria-hidden />
          </button>
          <button type="button" onClick={() => run(state.loading ? 'stop' : 'reload')} disabled={!page} aria-label={t(state.loading ? 'flStop' : 'flReload')} title={t(state.loading ? 'flStop' : 'flReload')} className={ICON}>
            {state.loading ? <X size={16} aria-hidden /> : <RotateCw size={15} aria-hidden />}
          </button>
        </div>

        <form onSubmit={submit} className="flex min-w-0 flex-1 items-center gap-2">
          <select value={source} onChange={(e) => changeSource(e.target.value as LyricSourceId)} aria-label={t('flSource')} title={t('flSource')} className={`h-9 w-28 shrink-0 rounded-md border border-line-strong bg-surface-2 px-2 text-xs xl:w-auto font-semibold text-fg outline-none ${FOCUS}`}>
            {LYRIC_SOURCES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <label className="relative min-w-0 flex-1">
            {state.loading ? (
              <Loader2 size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 animate-spin text-accent" aria-hidden />
            ) : (
              <Search size={14} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
            )}
            <input
              ref={address}
              type="text"
              value={typing || !page ? text : state.url}
              onFocus={(e) => {
                if (!typing && page) setText(state.url);
                setTyping(true);
                e.currentTarget.select();
              }}
              onBlur={() => setTyping(false)}
              onChange={(e) => {
                setTyping(true);
                setText(e.target.value);
              }}
              placeholder={t('flPlaceholder')}
              aria-label={t('flAddress')}
              spellCheck={false}
              autoComplete="off"
              className="h-9 w-full rounded-md border border-line-strong bg-surface-2 pr-3 pl-9 text-sm text-fg outline-none placeholder:text-faint focus:border-accent focus:ring-1 focus:ring-accent/40"
            />
          </label>
          <button type="submit" aria-label={t('flSearch')} title={t('flSearch')} className={PLAIN}>
            <Search size={14} aria-hidden className="xl:hidden" />
            <span className={WIDE_LABEL}>{t('flSearch')}</span>
          </button>
        </form>

        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={() => void paste()} aria-label={t('flPaste')} title={`${t('flPaste')}. ${t('flPasteHint')}`} className={PLAIN}>
            <ClipboardPaste size={14} aria-hidden /> <span className={WIDE_LABEL}>{t('flPaste')}</span>
          </button>
          <button type="button" onClick={() => void copyPage()} disabled={!page || reading !== null} aria-label={t('flCopy')} title={t('flCopy')} className={PLAIN}>
            <ClipboardCopy size={14} aria-hidden /> <span className={WIDE_LABEL}>{t('flCopy')}</span>
          </button>
          <button
            type="button"
            onClick={() => void importPage()}
            disabled={!page || reading !== null}
            className={`flex h-9 shrink-0 items-center gap-2 rounded-md border border-ok bg-ok px-4 text-xs font-extrabold whitespace-nowrap text-canvas shadow-md transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`}
          >
            {reading === 'import' ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Music size={15} strokeWidth={2.5} aria-hidden />}
            {t(reading === 'import' ? 'flReading' : 'flImport')}
          </button>
          <button type="button" onClick={() => void close()} aria-label={t('flClose')} title={t('flClose')} className={ICON}>
            <X size={17} aria-hidden />
          </button>
        </div>
      </div>

      {/* Between the bar and the page, not over the page: the web page is painted above everything here. */}
      {notice && (
        <div role={notice.tone === 'ok' ? 'status' : 'alert'} className={`flex shrink-0 items-center gap-3 border-b px-4 py-2 text-sm font-semibold ${notice.tone === 'ok' ? 'border-ok/50 bg-ok/10 text-ok' : 'border-warn/50 bg-warn/10 text-warn'}`}>
          <span className="min-w-0 flex-1">{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label={t('close')} className={`shrink-0 rounded ${FOCUS}`}>
            <X size={15} aria-hidden />
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <div ref={box} data-web-page className="relative min-w-0 flex-1 overflow-hidden">
          {state.error ? (
            <Card icon={<WifiOff size={22} aria-hidden />} body={t(PAGE_ERROR[state.error])}>
              <button type="button" onClick={() => (page ? run('reload') : void go(text, source))} className={PLAIN}>
                <RotateCw size={13} aria-hidden /> {t('flTryAgain')}
              </button>
            </Card>
          ) : !page ? (
            <Card icon={<Globe size={22} aria-hidden />} title={t('flEmptyTitle')} body={t('flEmptyBody')} />
          ) : (
            covered && <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted">{t('flCovered')}</p>
          )}
        </div>
        {draft && request && (
          <ImportSongDrawer
            key={draft.serial}
            song={draft.song}
            from={draft.from}
            scope={request.scope}
            view={request.view}
            onUnsaved={(on) => {
              unsaved.current = on;
            }}
            onClose={() => void closeDraft()}
            onAnother={() => {
              unsaved.current = false;
              setDraft(null);
              toAddress();
            }}
          />
        )}
      </div>
    </section>
  );
}
