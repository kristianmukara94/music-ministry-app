import { useEffect, useState } from 'react';
import { bridge } from '../live/bridge';
import type { ConfigState } from '../settings/types';
import { databaseBadge } from './databaseBadge';

/**
 * Sidebar footer: app version and whether the database answered on boot.
 * Green = connected to the configured database. Red = error, or running on the local fallback copy; hover for the exact cause.
 */
export function DatabaseStatus({ collapsed }: { collapsed: boolean }) {
  const [state, setState] = useState<ConfigState | null>(null);
  const [ipcError, setIpcError] = useState<string | null>(null);

  useEffect(() => {
    bridge.config
      .get()
      .then((next) => {
        setState(next);
        setIpcError(null);
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        console.error('[DB status] config:get failed:', err);
        setIpcError(message);
      });
  }, []);

  const badge = databaseBadge(state, ipcError);
  const pill =
    badge.tone === 'checking'
      ? 'border-transparent bg-fg/5 text-faint'
      : badge.tone === 'ok'
        ? 'border-transparent bg-transparent text-ok'
        : 'border-danger/40 bg-danger/10 text-danger';
  const dot = badge.tone === 'checking' ? 'bg-fg/30' : badge.tone === 'ok' ? 'bg-ok shadow-[0_0_8px_var(--color-ok)]' : 'bg-danger';

  return (
    <div className="mt-3 flex short:mt-1" title={badge.title} role="status">
      <span className={`inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold tracking-wide short:py-0.5 short:text-xs ${pill}`}>
        <span className={`size-2.5 shrink-0 rounded-full ${dot}`} aria-hidden />
        {!collapsed && <span className="truncate">v{state?.version ?? __APP_VERSION__} - {badge.text}</span>}
      </span>
      <span className="sr-only">{badge.label}</span>
    </div>
  );
}
