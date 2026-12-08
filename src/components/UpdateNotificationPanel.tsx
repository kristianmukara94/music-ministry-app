import { useEffect, useReducer, useState } from 'react';
import { Download, ExternalLink, RotateCw, X } from 'lucide-react';
import { bridge } from '../live/bridge';
import type { UpdateEvent } from '../settings/types';
import {
  clearDismissed,
  dismissedVersion,
  dismissVersion,
  PANEL_HIDDEN,
  panelActed,
  panelReducer,
  panelView,
  type PanelAction,
  type PanelState,
} from '../../shared/update-version.js';
import { confirmDialog } from './AppDialog';

const api = bridge.updates;

/** Off in the browser preview, which has no installed app to update, and in demo builds. */
const ENABLED = bridge.isElectron && import.meta.env.VITE_DEMO_MODE !== 'true';

type Act = { type: 'event'; event: UpdateEvent } | { type: 'acted' };

function reduce(state: PanelState, act: Act): PanelState {
  return act.type === 'acted' ? panelActed(state) : panelReducer(state, act.event);
}

const sessionStore = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

// Above the edge tabs (z-20); below the Remote drawer, the command palette and every modal, so it never covers one.
/**
 * The New Update card in the operator window's bottom-right corner. It appears when a check finds a version newer than this
 * one, follows the download, and offers the restart. Later and × hide it for that version until the app is next started.
 * The full controls (channel, skip, release history) stay in Settings → Updates.
 */
export function UpdateNotificationPanel() {
  if (!ENABLED) return null;
  return <Panel />;
}

function Panel() {
  const [state, dispatch] = useReducer(reduce, PANEL_HIDDEN);
  const [dismissed, setDismissed] = useState(() => dismissedVersion(sessionStore()));

  useEffect(() => {
    let live = true;
    let heard = false;
    const unsubscribe = api.onUpdateStatus((event) => {
      heard = true;
      // Only a check the operator asked for (Settings → Check for updates) reports that it started: it brings a dismissed card back.
      if (event.channel === 'UPDATE_CHECKING') {
        clearDismissed(sessionStore());
        setDismissed(null);
      }
      dispatch({ type: 'event', event });
    });
    // A check that finished before this window mounted is still shown. An event heard meanwhile is newer, so it wins.
    api
      .getState()
      .then((saved) => {
        if (live && !heard && saved.last) dispatch({ type: 'event', event: saved.last });
      })
      .catch(() => undefined);
    return () => {
      live = false;
      unsubscribe();
    };
  }, []);

  const view = panelView(state, __APP_VERSION__, dismissed);
  if (!view || !state.update) return null;
  const version = state.update.version;

  const dismiss = () => {
    dismissVersion(sessionStore(), version);
    setDismissed(version);
  };

  const run = (action: PanelAction) => {
    dispatch({ type: 'acted' });
    const fail = (err: unknown) =>
      dispatch({ type: 'event', event: { channel: 'UPDATE_ERROR', payload: { message: err instanceof Error ? err.message : String(err) } } });
    switch (action) {
      case 'download':
        api.downloadUpdate(false).catch(fail);
        break;
      case 'download-anyway':
        api.downloadUpdate(true).catch(fail);
        break;
      case 'open-download':
        api.openDownloadPage().catch(fail);
        break;
      case 'install':
        void confirmDialog('APCCMMA will close to install the update. Continue?').then((ok) => {
          if (ok) api.installUpdate().catch(fail);
        });
        break;
    }
  };

  const PrimaryIcon = view.primary?.action === 'install' ? RotateCw : Download;

  return (
    <section
      role="status"
      aria-live="polite"
      aria-label="Update available"
      className="no-drag fixed right-16 bottom-4 z-[25] flex w-[360px] max-w-[calc(100vw-5rem)] flex-col gap-3 rounded-xl border border-accent/40 bg-surface p-4 text-fg shadow-2xl"
    >
      <header className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="w-fit rounded-full border border-accent/50 bg-accent/15 px-2.5 py-0.5 text-[10px] font-black tracking-[0.15em] text-accent uppercase">
            {view.badge}
          </span>
          <span className="truncate text-base font-bold">{view.title}</span>
          <span className="text-xs text-muted">{view.installed}</span>
        </div>
        <button type="button" onClick={dismiss} aria-label="Dismiss update notice" className="rounded-md p-1 text-muted hover:bg-fg/10 hover:text-fg">
          <X size={16} aria-hidden />
        </button>
      </header>

      <ul className="flex list-disc flex-col gap-1 pl-4 text-xs text-muted">
        {view.notes.map((line, i) => (
          <li key={i} className="break-words">
            {line}
          </li>
        ))}
      </ul>

      {view.progress && (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold">{view.progress}</span>
          <div
            role="progressbar"
            aria-label="Update download progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(state.percent)}
            className="h-1.5 w-full overflow-hidden rounded-full bg-fg/15"
          >
            <div className="h-full rounded-full bg-accent transition-[width] duration-150" style={{ width: `${state.percent}%` }} />
          </div>
        </div>
      )}

      {view.message && <p className="text-xs break-words text-danger">{view.message}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {view.primary && (
          <button
            type="button"
            onClick={() => run(view.primary!.action)}
            className="flex h-9 items-center gap-2 rounded-md bg-accent px-3 text-xs font-bold text-on-accent uppercase hover:brightness-110"
          >
            <PrimaryIcon size={14} aria-hidden /> {view.primary.label}
          </button>
        )}
        {view.secondary && (
          <button
            type="button"
            onClick={() => run(view.secondary!.action)}
            className="flex h-9 items-center gap-1.5 rounded-md border border-accent/50 px-3 text-xs font-semibold text-accent hover:bg-accent/10"
          >
            <Download size={13} aria-hidden /> {view.secondary.label}
          </button>
        )}
        {!view.secondary && (
          <button
            type="button"
            onClick={() => void api.openReleasePage().catch(() => undefined)}
            className="flex h-9 items-center gap-1.5 rounded-md border border-fg/15 px-3 text-xs font-semibold hover:bg-fg/10"
          >
            <ExternalLink size={13} aria-hidden /> Release Notes
          </button>
        )}
        <button type="button" onClick={dismiss} className="ml-auto h-9 rounded-md px-3 text-xs font-semibold text-muted hover:bg-fg/10 hover:text-fg">
          Later
        </button>
      </div>
    </section>
  );
}
