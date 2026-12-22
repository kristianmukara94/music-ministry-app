// What differs between the phone's version of a plan and the server's, for the conflict card: lines only the phone has (lost by Use Server),
// lines only the server has (lost by Keep Local), and lines both have that changed. Items are matched by their key, which the server keeps
// unique and stable. Only titles and slot names are shown: no lyrics or texts ever reach the phone.
import type { PlanItem, ServerPlan, WireSong } from '../api/types';
import { shownTitle } from '../songs';
import { rowsOf, stepLabel } from '../plan/builder';

export interface DiffLine {
  key: string;
  label: string;
  title: string;
}

export interface PlanDiff {
  onlyLocal: DiffLine[];
  onlyServer: DiffLine[];
  changed: { key: string; label: string; local: string; server: string }[];
  renamed: { local: string; server: string } | null;
}

function titleOfItem(item: PlanItem, songs: readonly WireSong[]): string {
  if (item.songId) {
    const song = songs.find((s) => s.id === item.songId);
    return song ? shownTitle(song.title) : 'Song no longer in the list';
  }
  return item.title || item.text || item.kind;
}

function labelOf(plan: ServerPlan, item: PlanItem): string {
  const rows = rowsOf(plan);
  const step = String(item.slotId ?? item.key).replace(/(\.\d+)+$/, '');
  const row =
    (Number.isInteger(item.slot) ? rows.find((r) => r.slot === item.slot) : undefined) ?? rows.find((r) => (r.id ?? String(r.n)) === step);
  return row ? stepLabel(row) : 'Also in this plan';
}

/** The content of an item that matters to a person (not its order number). */
const signature = (item: PlanItem): string => JSON.stringify([item.songId ?? null, item.text ?? null, item.keyTransposed ?? null, item.contentHubId ?? null, item.note ?? null]);

export function diffPlans(local: ServerPlan, server: ServerPlan, songs: readonly WireSong[]): PlanDiff {
  const serverByKey = new Map(server.items.map((i) => [i.key, i]));
  const localByKey = new Map(local.items.map((i) => [i.key, i]));
  const line = (plan: ServerPlan, item: PlanItem): DiffLine => ({ key: item.key, label: labelOf(plan, item), title: titleOfItem(item, songs) });
  const onlyLocal = local.items.filter((i) => !serverByKey.has(i.key)).map((i) => line(local, i));
  const onlyServer = server.items.filter((i) => !localByKey.has(i.key)).map((i) => line(server, i));
  const changed = local.items.flatMap((i) => {
    const other = serverByKey.get(i.key);
    if (!other || signature(other) === signature(i)) return [];
    return [{ key: i.key, label: labelOf(local, i), local: titleOfItem(i, songs), server: titleOfItem(other, songs) }];
  });
  return { onlyLocal, onlyServer, changed, renamed: local.name !== server.name ? { local: local.name, server: server.name } : null };
}

/** How many lines each side would lose, for the red/green bars. */
export function diffWeights(diff: PlanDiff): { local: number; server: number } {
  return { local: diff.onlyLocal.length + diff.changed.length, server: diff.onlyServer.length + diff.changed.length };
}
