import { useEffect, useState } from 'react';
import { CloudDownload, Loader2, Pause, Play, Trash2, X } from 'lucide-react';
import { bridge } from '../live/bridge';
import type { ApiBibleProgress, Translation } from './types';
import { confirmDialog } from '../components/AppDialog';

const api = bridge.bible.apiBible;
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

const BUTTON =
  'flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-line bg-panel-2 px-2.5 text-[11px] font-bold tracking-wider text-fg/90 uppercase transition-colors hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40';

/** The live line for a download: "Downloading 14 / 73 books…" while it runs. */
export function progressLabel(p: ApiBibleProgress): string {
  if (p.state === 'running') return `Downloading ${p.booksDone} / ${p.booksTotal} books…`;
  if (p.state === 'paused') return `Paused at ${p.booksDone} / ${p.booksTotal} books`;
  return p.message;
}

/**
 * Shown above the reader while an API.Bible translation is open: how many chapters are already on this computer, the one-click
 * "Download Full Bible Offline" with pause and cancel, and "Clear Cached Translation". The copyright line itself is the reader footer.
 */
export function ApiBibleBar({ translation, onChanged }: { translation: Translation; onChanged: () => void | Promise<void> }) {
  const [progress, setProgress] = useState<ApiBibleProgress | null>(null);
  const [cached, setCached] = useState(translation.cachedChapters ?? 0);
  const [problem, setProblem] = useState<string | null>(null);
  const id = translation.id;

  // Pick up a download that is already running (the reader may have been closed and opened again) and follow its progress.
  useEffect(() => {
    let live = true;
    setProgress(null);
    setProblem(null);
    setCached(translation.cachedChapters ?? 0);
    void api.info(id).then((info) => {
      if (!live || !info) return;
      setCached(info.cachedChapters);
      setProgress(info.download);
    });
    const stop = api.onProgress((p) => {
      if (!live || p.translationId !== id) return;
      setProgress(p);
      if (p.state === 'done' || p.state === 'error' || p.state === 'cancelled') {
        void api.info(id).then((info) => live && info && setCached(info.cachedChapters));
        void onChanged();
      }
    });
    return () => {
      live = false;
      stop();
    };
    // `onChanged` is a fresh closure each render; the listener only needs to follow the translation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const run = async (work: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await work();
    } catch (err) {
      setProblem(errorText(err));
    }
  };

  const active = progress?.state === 'running' || progress?.state === 'paused';

  const clear = async () => {
    if (!(await confirmDialog(`Delete the downloaded text of ${translation.name} from this computer? It is fetched again when you open a chapter.`))) return;
    await run(async () => {
      await api.clearCache(id);
      setProgress(null);
      setCached(0);
      await onChanged();
    });
  };

  return (
    <div role="group" aria-label="API.Bible offline copy" className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-fg/10 bg-fg/[0.03] px-3 py-1 text-xs">
      <CloudDownload size={16} aria-hidden className="shrink-0 text-accent" />
      <span className="min-w-0 truncate text-muted">
        {progress && (active || progress.message) ? progressLabel(progress) : `${cached} chapter${cached === 1 ? '' : 's'} saved for offline use`}
      </span>
      {active && (
        <progress className="h-1.5 w-32" max={progress.booksTotal} value={progress.booksDone} aria-label={progressLabel(progress)} />
      )}
      <span className="ml-auto flex flex-wrap items-center gap-1.5">
        {!active && (
          <button type="button" title="Download Full Bible Offline" aria-label="Download Full Bible Offline" className={BUTTON} onClick={() => void run(async () => setProgress(await api.startDownload(id)))}>
            <CloudDownload size={14} aria-hidden /> <span className="xl:hidden">Download offline</span><span className="max-xl:hidden">Download Full Bible Offline</span>
          </button>
        )}
        {progress?.state === 'running' && (
          <button type="button" className={BUTTON} onClick={() => void run(async () => setProgress(await api.pauseDownload(id)))}>
            <Pause size={14} aria-hidden /> Pause
          </button>
        )}
        {progress?.state === 'paused' && (
          <button type="button" className={BUTTON} onClick={() => void run(async () => setProgress(await api.resumeDownload(id)))}>
            <Play size={14} aria-hidden /> Resume
          </button>
        )}
        {active && (
          <button type="button" className={BUTTON} onClick={() => void run(async () => setProgress(await api.cancelDownload(id)))}>
            <X size={14} aria-hidden /> Cancel
          </button>
        )}
        {progress?.state === 'running' && <Loader2 size={14} aria-hidden className="animate-spin text-muted" />}
        <button type="button" title="Clear Cached Translation" aria-label="Clear Cached Translation" className={BUTTON} disabled={cached === 0 && !active} onClick={() => void clear()}>
          <Trash2 size={14} aria-hidden /> <span className="xl:hidden">Clear cache</span><span className="max-xl:hidden">Clear Cached Translation</span>
        </button>
      </span>
      {problem && <p role="alert" className="w-full text-xs text-danger">{problem}</p>}
    </div>
  );
}
