// The planner's calls to the server. Each one returns the parsed body, or throws an Error whose message is the server's plain
// message, or a neutral line when the server gave none. The session cookie is sent by the browser; nothing is kept in storage.
const API = '/api';
const NEUTRAL = 'Something went wrong. Try again.';
const UNREACHABLE = 'Cannot reach the planner. Check your connection and try again.';

async function request(name, { method = 'GET', query = '', body } = {}) {
  let res;
  try {
    res = await fetch(`${API}/${name}${query}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    // `offline` lets the phone layout say "Offline — Will sync when online" and try again on reconnect, instead of showing a failure.
    throw Object.assign(new Error(UNREACHABLE), { offline: true });
  }
  // A session that ended (it lasts 12 hours, and a password change or a disabled account ends it). A read goes back to sign-in.
  // A save stays on the page, so unsaved changes are not lost: signing in again in another tab lets the save be tried again.
  if (res.status === 401) {
    if (method === 'GET') {
      location.replace(`${document.documentElement.dataset.base ?? ''}login.html`);
      throw new Error('Your session has ended. Sign in again.');
    }
    throw new Error('Your session has ended, so this was not saved. Sign in again in another tab, then try again here.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(typeof data.error === 'string' && data.error.length <= 200 ? data.error : NEUTRAL);
    err.status = res.status;
    // A Holy Mass time another plan on the date already has: the plan already there, so the page can offer Open Existing.
    if (data.conflict && typeof data.conflict.id === 'string') err.conflict = data.conflict;
    throw err;
  }
  return data;
}

/** The church's plans for the list: name, date, updated time and type. The structure is not sent; open a plan to see it. */
export const listPlans = () => request('plans');

/** One plan with its structure, and whether this user may edit it. */
export const getPlan = (id) => request('plan-get', { query: `?id=${encodeURIComponent(id)}` });

/**
 * The church's songs, for the song picker. An empty list is a normal answer. With no filter it is the whole list, which the editors load once and
 * narrow on the page. `serviceType` ('mass' or 'praise_worship') and `category` (a picker category such as 'joyful', see lineup-templates.js) ask
 * the server for one part of it.
 */
export function listSongs({ serviceType, category } = {}) {
  const params = new URLSearchParams();
  if (serviceType) params.set('serviceType', serviceType);
  if (category) params.set('category', category);
  const query = params.toString();
  return request('songs-list', query ? { query: `?${query}` } : {});
}

/**
 * Keeps an open editor's song list current. Songs come from the church laptop, which sends its list a few seconds after a song is saved there,
 * so a song added while a plan is open here would otherwise only show after a reload. The list is read again when the page comes back into
 * view (the operator switching from the laptop or another tab) and when `check()` is called, at most once every `minGapMs`. `onList(list)` is
 * called only when the server says the list changed since the last read (its `lastUpdatedAt`). `seen(list)` records the list the page loaded.
 */
export function watchSongList(onList, { minGapMs = 10 * 1000 } = {}) {
  let stamp;
  let lastRead = 0;
  let reading = null;
  const check = () => {
    if (reading || document.visibilityState !== 'visible' || Date.now() - lastRead < minGapMs) return reading;
    lastRead = Date.now();
    reading = listSongs()
      .then((list) => {
        if (stamp !== undefined && list.lastUpdatedAt === stamp) return;
        stamp = list.lastUpdatedAt;
        onList(list);
      })
      // A failed read leaves the list as it is; the next look tries again.
      .catch(() => undefined)
      .finally(() => {
        reading = null;
      });
    return reading;
  };
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  return {
    check,
    seen(list) {
      stamp = list?.lastUpdatedAt;
      lastRead = Date.now();
    },
  };
}

/** Which of the church's plans use each song: { usage: { songId: [planId, …] } }. */
export const songUsage = () => request('song-usage');

/** Saves the whole plan in one request. */
export const savePlan = (payload) => request('plan-save', { method: 'POST', body: payload });

/** Creates a plan with the UUID the browser made. Returns { plan } or throws the server's plain message. */
export const createPlan = (plan) => request('plan-create', { method: 'POST', body: plan });

/** Deletes a plan for everyone. The laptops learn of it on their next pull. */
export const deletePlan = (id) => request('plan-delete', { method: 'POST', body: { id } });

/** The church's linked laptops, its recent sync activity, and whether this user may link or unlink (canManage). */
export const listDevices = () => request('devices-list');

/** A one-time link code for a new laptop (admins only). Returns { code, expiresAt }. */
export const createLinkCode = () => request('link-code-create', { method: 'POST' });

/** Unlinks one of the church's laptops by its device id (admins only). */
export const unlinkDevice = (deviceId) => request('device-unlink', { method: 'POST', body: { deviceId } });

/** The church's calendar day memos: { notes: { "YYYY-MM-DD": "…" }, available }. `available` is false until the server can store them. */
export const listDayNotes = () => request('day-notes');

/** Sets one day's memo, or removes it when `note` is blank. Returns { ok, date, note }. */
export const saveDayNote = (date, note) => request('day-notes', { method: 'POST', body: { date, note } });
