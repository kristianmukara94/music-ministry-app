// The phone's offline copy, in SQLite (expo-sqlite): plans (the server's version and any unsent local edit), songs, song usage, the outbox,
// the sync log and small settings. Read at start-up so the app opens instantly in airplane mode. Data belongs to one church and user: signing
// in as someone else wipes it (wipeChurchData).
import * as SQLite from 'expo-sqlite';
import type { ServerPlan, WireSong } from '@/lib/api/types';
import type { OutboxEntry } from '@/lib/sync/queue';

export interface StoredPlan {
  id: string;
  /** The plan as last saved on the server; null for a Draft never sent. */
  server: ServerPlan | null;
  /** The phone's edited copy, waiting in the outbox; null when there is none. */
  local: ServerPlan | null;
}

export interface LogEntry {
  id: number;
  at: string;
  kind: 'pull' | 'push' | 'conflict' | 'error' | 'info';
  message: string;
}

/** Each step brings the schema from version i to i + 1. Never edit a shipped step: add a new one. */
const MIGRATIONS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS plans (id TEXT PRIMARY KEY NOT NULL, server_json TEXT, local_json TEXT, plan_date TEXT NOT NULL DEFAULT '');
   CREATE INDEX IF NOT EXISTS plans_date ON plans(plan_date);
   CREATE TABLE IF NOT EXISTS songs (id TEXT PRIMARY KEY NOT NULL, json TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS song_usage (song_id TEXT NOT NULL, plan_id TEXT NOT NULL, PRIMARY KEY (song_id, plan_id));
   CREATE TABLE IF NOT EXISTS outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, plan_id TEXT NOT NULL, json TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS sync_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, message TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);`,
];

export const LOG_LIMIT = 200;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function open(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync('apccmma.db');
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    const step = MIGRATIONS[version] ?? '';
    await db.withTransactionAsync(async () => {
      await db.execAsync(step);
      await db.execAsync(`PRAGMA user_version = ${version + 1}`);
    });
    version += 1;
  }
  return db;
}

export function database(): Promise<SQLite.SQLiteDatabase> {
  dbPromise ??= open().catch((err: unknown) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

/**
 * Every write waits for the one before it. expo-sqlite's withTransactionAsync does not lock out other work on the same connection, so a plan
 * saved while a sync is storing the song list would otherwise fail ("cannot start a transaction within a transaction") or be rolled back with it.
 */
let writes: Promise<unknown> = Promise.resolve();

function write<T>(work: (db: SQLite.SQLiteDatabase) => Promise<T>): Promise<T> {
  const run = writes.then(async () => work(await database()));
  writes = run.catch(() => undefined);
  return run;
}

const writeAll = (work: (db: SQLite.SQLiteDatabase) => Promise<void>): Promise<void> => write((db) => db.withTransactionAsync(() => work(db)));

const parse = <T>(json: string | null): T | null => {
  if (!json) return null;
  try {
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
};

// ---- Plans ----

export async function loadPlans(): Promise<StoredPlan[]> {
  const db = await database();
  const rows = await db.getAllAsync<{ id: string; server_json: string | null; local_json: string | null }>('SELECT id, server_json, local_json FROM plans');
  return rows.map((r) => ({ id: r.id, server: parse<ServerPlan>(r.server_json), local: parse<ServerPlan>(r.local_json) }));
}

async function upsertPlan(db: SQLite.SQLiteDatabase, plan: StoredPlan): Promise<void> {
  const date = (plan.local ?? plan.server)?.date ?? '';
  await db.runAsync(
    'INSERT INTO plans (id, server_json, local_json, plan_date) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET server_json = excluded.server_json, local_json = excluded.local_json, plan_date = excluded.plan_date',
    plan.id,
    plan.server ? JSON.stringify(plan.server) : null,
    plan.local ? JSON.stringify(plan.local) : null,
    date,
  );
}

export const putPlan = (plan: StoredPlan): Promise<void> => write((db) => upsertPlan(db, plan));

export const putPlans = (plans: readonly StoredPlan[]): Promise<void> =>
  writeAll(async (db) => {
    for (const plan of plans) await upsertPlan(db, plan);
  });

export async function removePlan(id: string): Promise<void> {
  await write((db) => db.runAsync('DELETE FROM plans WHERE id = ?', id));
}

// ---- Songs ----

export async function loadSongs(): Promise<WireSong[]> {
  const db = await database();
  const rows = await db.getAllAsync<{ json: string }>('SELECT json FROM songs');
  return rows.map((r) => parse<WireSong>(r.json)).filter((s): s is WireSong => s !== null);
}

/** Replaces the whole song list: the server's list is the truth, and a removed song is simply gone. */
export async function replaceSongs(songs: readonly WireSong[]): Promise<void> {
  await writeAll(async (db) => {
    await db.runAsync('DELETE FROM songs');
    for (const song of songs) await db.runAsync('INSERT INTO songs (id, json) VALUES (?, ?)', song.id, JSON.stringify(song));
  });
}

export async function loadUsage(): Promise<Record<string, string[]>> {
  const db = await database();
  const rows = await db.getAllAsync<{ song_id: string; plan_id: string }>('SELECT song_id, plan_id FROM song_usage');
  const usage: Record<string, string[]> = {};
  for (const r of rows) (usage[r.song_id] ??= []).push(r.plan_id);
  return usage;
}

export async function replaceUsage(usage: Record<string, string[]>): Promise<void> {
  await writeAll(async (db) => {
    await db.runAsync('DELETE FROM song_usage');
    for (const [songId, planIds] of Object.entries(usage)) {
      for (const planId of planIds) await db.runAsync('INSERT OR IGNORE INTO song_usage (song_id, plan_id) VALUES (?, ?)', songId, planId);
    }
  });
}

// ---- Outbox ----

export async function loadOutbox(): Promise<OutboxEntry[]> {
  const db = await database();
  const rows = await db.getAllAsync<{ json: string }>('SELECT json FROM outbox ORDER BY seq');
  return rows.map((r) => parse<OutboxEntry>(r.json)).filter((e): e is OutboxEntry => e !== null);
}

/** Saves the outbox in its order. Small (one entry per plan at most per kind), so it is rewritten whole in one transaction. */
export async function saveOutbox(queue: readonly OutboxEntry[]): Promise<void> {
  await writeAll(async (db) => {
    await db.runAsync('DELETE FROM outbox');
    for (const entry of queue) await db.runAsync('INSERT INTO outbox (id, plan_id, json) VALUES (?, ?, ?)', entry.id, entry.planId, JSON.stringify(entry));
  });
}

// ---- Sync log ----

export async function loadLog(limit = 50): Promise<LogEntry[]> {
  const db = await database();
  return db.getAllAsync<LogEntry>('SELECT id, at, kind, message FROM sync_log ORDER BY id DESC LIMIT ?', limit);
}

/** One line in the log. Never holds plan contents, tokens or server errors beyond their plain message. Keeps the newest LOG_LIMIT lines. */
export async function addLog(kind: LogEntry['kind'], message: string, at = new Date().toISOString()): Promise<void> {
  await writeAll(async (db) => {
    await db.runAsync('INSERT INTO sync_log (at, kind, message) VALUES (?, ?, ?)', at, kind, message.slice(0, 300));
    await db.runAsync('DELETE FROM sync_log WHERE id NOT IN (SELECT id FROM sync_log ORDER BY id DESC LIMIT ?)', LOG_LIMIT);
  });
}

// ---- Settings ----

export async function getSetting(key: string): Promise<string | null> {
  const db = await database();
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', key);
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string | null): Promise<void> {
  await write((db) =>
    value === null
      ? db.runAsync('DELETE FROM kv WHERE key = ?', key)
      : db.runAsync('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value),
  );
}

/** Everything that belongs to a church and user. Settings that belong to the phone (theme, biometrics on/off) stay. */
export async function wipeChurchData(): Promise<void> {
  await writeAll(async (db) => {
    await db.execAsync('DELETE FROM plans; DELETE FROM songs; DELETE FROM song_usage; DELETE FROM outbox; DELETE FROM sync_log;');
    await db.runAsync("DELETE FROM kv WHERE key IN ('plan_cursor', 'songs_updated_at', 'last_sync_at', 'data_owner', 'builder_drafts')");
  });
}
