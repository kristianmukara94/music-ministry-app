import type { ConfigState } from '../settings/types';

export type DatabaseBadgeTone = 'checking' | 'ok' | 'error';

export interface DatabaseBadge {
  tone: DatabaseBadgeTone;
  /** The short text in the pill: "DB ok", "DB error", or "DB …" while the main process has not answered yet. */
  text: string;
  /** For screen readers. */
  label: string;
  /** The hover tooltip: the database path when healthy, the exact cause when not. */
  title: string;
}

/**
 * What the sidebar badge shows. `state` is the answer to config:get (null until it arrives); `ipcError` is set when that call failed,
 * which is an error of its own: the badge cannot know the database is fine, so it says so and shows why.
 */
export function databaseBadge(state: ConfigState | null, ipcError: string | null = null): DatabaseBadge {
  if (ipcError) {
    return {
      tone: 'error',
      text: 'DB error',
      label: 'Database error',
      title: `Database error\nThe app could not read the database status from the main process: ${ipcError}`,
    };
  }
  if (!state) return { tone: 'checking', text: 'DB …', label: 'Checking database', title: 'Checking database' };
  const { status } = state;
  if (status.connected && !status.fallback) {
    return { tone: 'ok', text: 'DB ok', label: 'Database connected', title: `Database connected\n${status.path ?? state.databasePath}` };
  }
  const cause = status.error ?? (status.connected ? 'Running on the local copy.' : 'The database is not open.');
  return { tone: 'error', text: 'DB error', label: 'Database error', title: `Database error\n${cause}` };
}
