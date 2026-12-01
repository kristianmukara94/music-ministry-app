// The Planner's Cloud Sync pill: what the link is doing, and a one-click Sync, so Web and Mobile Planner changes can be brought in from the
// calendar. It only reads the status and calls the same Sync as the Dashboard (bridge.cloud.syncNow); the sync itself is the main process's.
import { useEffect, useRef, useState } from 'react';
import { Cloud, RefreshCw } from 'lucide-react';
import { cloudSyncReadiness } from '../../shared/service-console.js';
import { pollWhileVisible } from '../../shared/polling.js';
import { bridge, type CloudLink, type PlansSyncState } from '../live/bridge';
import { setUi } from '../state/ui';
import type { PlannerT } from './strings';

/** Plan sync state is read from this laptop; the link check asks the website, so it is read far less often. */
const POLL_MS = 5000;
const LINK_MS = 60_000;

/** The last finished sync the Planner has seen. Outside the component, so a sync that ran while the editor was open is still noticed. */
let seenSync: string | null | undefined;

type PillState = 'checking' | 'unlinked' | 'syncing' | 'offline' | 'attention' | 'synced';
const DOT: Record<PillState, string> = {
  checking: 'bg-muted',
  unlinked: 'bg-muted',
  syncing: 'bg-info animate-pulse',
  offline: 'bg-danger',
  attention: 'bg-warn',
  synced: 'bg-ok',
};

const changedPlans = (plans: PlansSyncState) => (plans.counts?.received ?? 0) + (plans.counts?.deleted ?? 0) > 0;

interface Props {
  t: PlannerT;
  /** A sync finished: the calendar reads its plans again. `changed` says plans were received or deleted. */
  onSynced: (changed: boolean) => void;
}

export function PlannerSyncPill({ t, onSynced }: Props) {
  const [link, setLink] = useState<CloudLink | null>(null);
  const [plans, setPlans] = useState<PlansSyncState | null>(null);
  const [busy, setBusy] = useState(false);
  const synced = useRef(onSynced);
  synced.current = onSynced;

  /** Takes a new plan sync state, and reports a sync that finished since the last one seen (Auto-Sync, the Dashboard, or this pill). */
  const take = (next: PlansSyncState) => {
    setPlans(next);
    const stamp = next.lastSyncedAt ?? null;
    if (seenSync !== undefined && stamp !== seenSync) synced.current(changedPlans(next));
    seenSync = stamp;
  };

  useEffect(() => {
    let alive = true;
    const stopPlans = pollWhileVisible(() => {
      bridge.cloud.plansStatus().then((p) => alive && take(p)).catch(() => alive && setPlans(null));
    }, POLL_MS);
    const stopLink = pollWhileVisible(() => {
      bridge.cloud.status().then((l) => alive && setLink(l)).catch(() => alive && setLink({ linked: false, error: null }));
    }, LINK_MS);
    return () => {
      alive = false;
      stopPlans();
      stopLink();
    };
  }, []);

  const syncNow = async () => {
    setBusy(true);
    try {
      const result = await bridge.cloud.syncNow();
      take(result.plans);
      setLink(await bridge.cloud.status());
    } catch {
      const next = await bridge.cloud.plansStatus().catch(() => null);
      if (next) take(next);
    } finally {
      setBusy(false);
    }
  };

  const cloud = cloudSyncReadiness(link, plans);
  const state: PillState = !link
    ? 'checking'
    : !link.linked
      ? 'unlinked'
      : busy || plans?.status === 'syncing'
        ? 'syncing'
        : link.offline || plans?.status === 'offline'
          ? 'offline'
          : cloud.ok === false
            ? 'attention'
            : 'synced';
  const action =
    'inline-flex h-8 items-center gap-1.5 rounded-full border border-fg/20 bg-panel-2 px-3 text-xs font-extrabold text-fg transition hover:border-accent focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <div className="inline-flex h-10 items-center gap-2 rounded-full border border-fg/20 bg-surface pr-1 pl-3.5 text-sm font-bold text-fg shadow-sm" title={cloud.detail || undefined}>
      <Cloud size={15} aria-hidden />
      <span role="status" className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span aria-hidden className={`size-2 rounded-full ${DOT[state]}`} />
        {t(`sync_${state}`)}
      </span>
      {state === 'unlinked' ? (
        <button type="button" className={action} onClick={() => setUi({ view: 'settings', settingsSection: 'cloud' })}>
          {t('sync_setup')}
        </button>
      ) : (
        <button type="button" className={action} title={t('sync_tip')} disabled={state === 'checking' || state === 'syncing'} onClick={() => void syncNow()}>
          <RefreshCw size={13} aria-hidden className={state === 'syncing' ? 'animate-spin' : undefined} />
          {t('sync_button')}
        </button>
      )}
    </div>
  );
}
