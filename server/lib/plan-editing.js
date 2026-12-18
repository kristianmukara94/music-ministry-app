// The web plan editor's server side: read one plan, list the church's songs, and save a plan. The plan is one ordered list of items
// (see plan-sync.js). The church always comes from the signed-in session, never from the request. Viewers can read a plan; only
// planners and admins can save one. A save names the version the editor loaded, and a save over a newer version is refused with
// the server's version, so nothing is overwritten silently.
import { ApiError } from './admin.js';
import { sessionFrom } from './session.js';
import { EDITING_ROLES } from './rules.js';
import { checkAppearance, checkContentHubItems, checkHubReferences, checkItems, checkPlanDetails, checkPlanFields, dateText, hubOf, planOut, timeConflictOn, timeConflictResponse } from './plan-sync.js';
import { sameMassTime } from '../../shared/mass-schedule.js';
import { withColumnFallback } from './schema-guard.js';
import { pickerFilterOf } from '../../shared/lineup-templates.js';

export { dateText };
export const MIN_MINUTES = 1;
export const MAX_MINUTES = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

const json = (statusCode, body, extraHeaders = {}) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders },
  body: JSON.stringify(body),
});

function parseJson(event) {
  try {
    const parsed = JSON.parse(event.body ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function createPlanEditingApi({ sql, transaction, secret, now = () => new Date() }) {
  const session = (event) => sessionFrom({ sql, secret, now }, event);

  /** The same gate for every route here: a signed-in user who has set their own password. */
  async function signedIn(event, method) {
    if (event.httpMethod !== method) return { response: json(405, { error: `Use ${method}.` }, { Allow: method }) };
    const who = await session(event);
    if (!who) return { response: json(401, { error: 'Sign in first.' }) };
    if (who.mustChangePassword) return { response: json(403, { error: 'Change your password before using the planner.' }) };
    return { who };
  }

  /** Runs a handler: refusals go back with their message; anything else is a plain 500 that names no cause. */
  const safely = (handler) => async (event) => {
    try {
      return await handler(event);
    } catch (err) {
      if (err instanceof ApiError) return json(err.status, { error: err.message });
      console.error(`[plans] ${err.name}`);
      return json(500, { error: 'Something went wrong. Try again.' });
    }
  };

  /**
   * One plan of the signed-in church, with its items. Every signed-in role can read it. `songs` lists the songs the plan refers to,
   * removed ones included, so the editor can show a song that has since been removed as removed.
   */
  const getPlan = safely(async (event) => {
    const gate = await signedIn(event, 'GET');
    if (gate.response) return gate.response;
    const id = event.queryStringParameters?.id;
    if (typeof id !== 'string' || !UUID.test(id)) throw new ApiError(400, 'Choose a plan.');
    const rows = await sql`
      SELECT id, name, liturgical_date, body, updated_at FROM plans WHERE id = ${id} AND church_id = ${gate.who.churchId}`;
    if (!rows.length || rows[0].body?.deleted) throw new ApiError(404, 'That plan is not in your church.');
    const plan = planOut(rows[0]);
    const referenced = new Set(plan.items.map((item) => item.songId).filter(Boolean));
    const songRows = referenced.size
      ? await sql`SELECT id, title, category, language, musical_key, hymnal_code, removed_at FROM songs WHERE church_id = ${gate.who.churchId}`
      : [];
    const songs = songRows
      .filter((s) => referenced.has(s.id))
      .map((s) => ({ id: s.id, title: s.title, category: s.category, language: s.language, key: s.musical_key, code: s.hymnal_code ?? '', removed: s.removed_at !== null }));
    return json(200, { plan, songs, canEdit: EDITING_ROLES.includes(gate.who.role) });
  });

  /**
   * The church's songs for the picker. Removed songs are left out. Songs come from the laptop; this only reads them.
   *
   * Two optional query parameters narrow the list the way the picker's tabs and category buttons do (shared/lineup-templates.js):
   * `serviceType` is 'mass' or 'praise_worship', and lists that service's songs and the General ones, which are sung in both; `category` is a
   * picker category ('joyful', 'kyrie' …) or a song category's own name. With neither, the whole list is returned, as it always was.
   */
  const listSongs = safely(async (event) => {
    const gate = await signedIn(event, 'GET');
    if (gate.response) return gate.response;
    const query = event.queryStringParameters ?? {};
    const filter = pickerFilterOf(query.serviceType, typeof query.category === 'string' ? query.category.slice(0, 60) : undefined);
    if (!filter) throw new ApiError(400, 'Choose Holy Mass or Praise & Worship.');
    // Only this church's songs, and only those not removed. The last update counts removals too, since a removal is a change to the list.
    const rows = await sql`
      SELECT id, title, category, scope, language, musical_key, hymnal_code FROM songs
      WHERE church_id = ${gate.who.churchId} AND removed_at IS NULL
        AND (${filter.scopes}::text[] IS NULL OR scope = ANY(${filter.scopes}::text[]))
        AND (${filter.names}::text[] IS NULL OR lower(btrim(category)) = ANY(${filter.names}::text[]))
      ORDER BY lower(title), id`;
    const [last] = await sql`SELECT MAX(updated_at) AS last FROM songs WHERE church_id = ${gate.who.churchId}`;
    return json(200, {
      songs: rows.map((r) => ({ id: r.id, title: r.title, category: r.category, scope: r.scope, language: r.language, key: r.musical_key, code: r.hymnal_code ?? '' })),
      lastUpdatedAt: last?.last ? new Date(last.last).toISOString() : null,
    });
  });

  /**
   * Which of the church's plans use each song, for the Songs page: { usage: { songId: [planId, …] } }. Only ids are sent; the plan list has the
   * names. A deleted plan does not count, and a song a plan holds twice lists that plan once.
   */
  const songUsage = safely(async (event) => {
    const gate = await signedIn(event, 'GET');
    if (gate.response) return gate.response;
    const rows = await sql`
      SELECT DISTINCT item->>'songId' AS song_id, p.id AS plan_id
      FROM plans p
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(p.body->'items') = 'array' THEN p.body->'items' ELSE '[]'::jsonb END) AS item
      WHERE p.church_id = ${gate.who.churchId} AND COALESCE(p.body->>'deleted', '') <> 'true' AND item->>'songId' IS NOT NULL`;
    const usage = {};
    for (const { song_id: songId, plan_id: planId } of rows) (usage[songId] ??= []).push(planId);
    return json(200, { usage });
  });

  /**
   * Saves the whole plan in one transaction. The editor names the version it loaded (baseUpdatedAt). If the plan has changed since,
   * nothing is written and the server's version comes back with a 409. Only planners and admins can save.
   */
  const savePlan = safely(async (event) => {
    const gate = await signedIn(event, 'POST');
    if (gate.response) return gate.response;
    const { who } = gate;
    if (!EDITING_ROLES.includes(who.role)) return json(403, { error: 'Your account can view plans but not change them.' });
    const body = parseJson(event);
    if (!body) throw new ApiError(400, 'The plan could not be read. Reload it and try again.');
    const planId = body.id;
    if (typeof planId !== 'string' || !UUID.test(planId)) throw new ApiError(400, 'Choose a plan.');
    const base = body.baseUpdatedAt;
    if (typeof base !== 'string' || !ISO.test(base)) throw new ApiError(400, 'The plan\'s last saved time is missing. Reload the plan and try again.');

    // A new name, when the editor sends one (the Plan Editor's title). Left out, the plan keeps its name. Checked as plan-create checks it.
    const name = body.name === undefined ? null : checkPlanFields({ name: body.name, date: '2000-01-01', kind: 'mass' }).name;

    const at = now().toISOString();
    // With or without plans.synced_at, so a database that has not had 2026-11-09-plans-synced-at.sql still saves.
    const save = (withSyncedAt) => transaction(async (tx) => {
      const rows = await tx`SELECT id, name, liturgical_date, body, updated_at FROM plans WHERE id = ${planId} AND church_id = ${who.churchId} FOR UPDATE`;
      if (!rows.length || rows[0].body?.deleted) throw new ApiError(404, 'That plan is not in your church.');
      const row = rows[0];
      if (new Date(base).getTime() !== new Date(row.updated_at).getTime()) return { conflict: planOut(row) };
      const songs = await tx`SELECT id FROM songs WHERE church_id = ${who.churchId}`;
      const items = checkItems(body.items, new Set(songs.map((s) => s.id)));
      const kind = row.body?.kind ?? null;
      // A Holy Mass plan's language and Mass time. A Praise & Worship plan has neither, so a request for one is ignored.
      const details = kind === 'pw' ? {} : checkPlanDetails(body, row.body);
      // A new Holy Mass time must not be one another Holy Mass on the day already has. Only a changed time is checked, so a day that already
      // holds two (each made on its own laptop) can still be saved.
      if (kind !== 'pw' && details.massTime && !sameMassTime(details.massTime, row.body?.massTime)) {
        const taken = await timeConflictOn(tx, who.churchId, dateText(row.liturgical_date), details.massTime, planId);
        if (taken) return { taken };
      }
      // A request that leaves the Content Hub out keeps what the plan has.
      const hub = body.contentHubItems === undefined ? hubOf(row.body) : hubOf({ contentHubItems: checkContentHubItems(body.contentHubItems) });
      checkHubReferences(items, hub.contentHubItems ?? []);
      // A request that leaves the look out keeps the plan's own; one that sends it (even null, the default look) replaces it.
      const appearance = checkAppearance(body.appearance, row.body?.appearance);
      const stored = JSON.stringify({ kind, ...details, ...hub, ...(appearance ? { appearance } : {}), items });
      const newName = name ?? row.name;
      if (withSyncedAt) await tx`UPDATE plans SET name = ${newName}, body = ${stored}::jsonb, updated_at = ${at}, synced_at = NULL WHERE id = ${planId}`;
      else await tx`UPDATE plans SET name = ${newName}, body = ${stored}::jsonb, updated_at = ${at} WHERE id = ${planId}`;
      await tx`INSERT INTO audit_log (church_id, actor_user_id, action, target_plan_id) VALUES (${who.churchId}, ${who.userId}, 'plan.saved', ${planId})`;
      return { savedAt: at, name: newName, appearance: appearance ?? null };
    });
    const result = await withColumnFallback('synced_at', () => save(true), () => save(false));
    if (result.taken) return timeConflictResponse(result.taken);
    if (result.conflict) {
      return json(409, {
        error: 'This plan was changed on another device since you opened it. Reload it to see the latest version. Nothing was saved.',
        serverVersion: result.conflict,
      });
    }
    return json(200, { ok: true, savedAt: result.savedAt, name: result.name, appearance: result.appearance });
  });

  return { getPlan, listSongs, songUsage, savePlan };
}
