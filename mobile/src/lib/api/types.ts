// The shapes the website's API sends and takes, as server/lib/{handlers,plan-editing,plan-sync,health}.js write them. Anything the server
// may leave out (an older deployment) is optional, so an older response never crashes the app.

export type Role = 'admin' | 'planner' | 'viewer';
export type PlanKind = 'mass' | 'pw';

export interface WireUser {
  username?: string;
  displayName: string;
  role: Role;
  mustChangePassword: boolean;
}

export interface LoginResponse {
  user: WireUser;
  churchCode: string;
  churchName: string;
  /** Only when the server has backend change B1 and the request asked for it (see ARCHITECTURE.md §A). */
  sessionToken?: string;
  expiresAt?: string;
}

export interface MeResponse {
  user: WireUser;
  church: { name: string };
}

export interface HealthResponse {
  ok: boolean;
  /** The latest desktop release the website knows, or null. */
  desktopVersion: string | null;
}

/** One item of a plan. Only these fields cross the wire (server ITEM_FIELDS); anything else makes the whole save fail. */
export interface PlanItem {
  key: string;
  order: number;
  kind: 'song' | 'reading' | 'rite';
  group?: string;
  songId?: string;
  text?: string;
  minutes?: number;
  note?: string;
  keyTransposed?: string;
  contentType?: string;
  slot?: number;
  slotId?: string;
  title?: string;
  contentHubId?: string;
  durationMinutes?: number;
  displayMode?: string;
  verseRange?: { start: number; end: number };
  cardBackground?: unknown;
}

/** A plan as plan-get, plan-sync-pull and a 409's serverVersion return it (server planOut). */
export interface ServerPlan {
  id: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  kind: PlanKind | null;
  items: PlanItem[];
  /** The version token: the exact ISO string the server sent. Sent back as baseUpdatedAt. */
  updatedAt: string;
  deleted?: boolean;
  language?: string;
  massTime?: string;
  massLanguage?: string;
  contentHubItems?: unknown[];
  appearance?: unknown;
}

export interface PullPage {
  plans: ServerPlan[];
  cursor: string | null;
  more: boolean;
}

export interface WireSong {
  id: string;
  title: string;
  category: string;
  scope?: string;
  language: string;
  key?: string;
  /** Songbook number. Wire name is `code` (never "hymn…": the server's lyrics guard refuses such names). Missing on older servers. */
  code?: string | null;
  removed?: boolean;
}

export interface SongsListResponse {
  songs: WireSong[];
  lastUpdatedAt: string | null;
}

export interface SongUsageResponse {
  usage: Record<string, string[]>;
}

export interface PlanSaveResponse {
  ok: true;
  savedAt: string;
  name: string;
  appearance: unknown;
}

export interface PlanCreateResponse {
  plan: ServerPlan;
}
