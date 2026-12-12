import fs from 'node:fs';
import path from 'node:path';
import { cbcpDayUrl, cbcpFallbackDayUrl, cbcpSyncDates, parseCbcpDay, readingsToSave } from '../shared/cbcp-readings.js';

const FETCH_TIMEOUT_MS = 15000;
const MAX_PAGE_BYTES = 4 * 1024 * 1024;

const cachePathOf = (cacheDir, date) => path.join(cacheDir, `${date}.json`);

function readCache(cacheDir, date) {
  try {
    const parsed = JSON.parse(fs.readFileSync(cachePathOf(cacheDir, date), 'utf8'));
    return Array.isArray(parsed?.readings) && parsed.readings.length ? parsed : null;
  } catch {
    return null;
  }
}

/** The fetched page, parsed. A day the CBCP has not posted is `null`; a network failure throws `{ offline: true }`. */
async function fetchParsed(url, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { 'User-Agent': 'APCCMMA-lectionary-helper' } });
  } catch (err) {
    throw Object.assign(new Error('Could not reach cbcp.ph.'), { offline: true, cause: err });
  }
  if (res.status === 404) return null;
  if (!res.ok) throw Object.assign(new Error(`cbcp.ph answered with an error (${res.status}).`), { offline: true });
  const html = await res.text();
  if (html.length > MAX_PAGE_BYTES) throw new Error('The CBCP page was larger than expected.');
  return parseCbcpDay(html);
}

/**
 * Fills the Lectionary from the CBCP's page for a date. `lectionary` is the lectionary service (getDay, saveReading), `cacheDir` where each
 * fetched day is kept as JSON so it is still available offline, `fetchImpl` the network (swapped in tests).
 *
 * Slots that already have text are kept unless `overwrite`. With no network the cached copy of the day is used; with neither, the operator
 * is told plainly. Readings land in the Lectionary tables, so the reader and the Holy Mass Planner pick them up with no further mapping.
 */
export function createCbcpReadings({ lectionary, cacheDir, fetchImpl = globalThis.fetch }) {
  /** Saves a parsed day into the Lectionary, keeping slots that already have text unless `overwrite`. */
  const applyParsed = (date, parsed, fromCache, overwrite) => {
    const toSave = readingsToSave(parsed, lectionary.getDay(date), { overwrite });
    for (const r of toSave) {
      lectionary.saveReading({ date, seasonInfo: parsed.seasonInfo, readingType: r.readingType, citation: r.citation, congregationResponse: r.congregationResponse, rawText: r.rawText });
    }
    const savedTypes = toSave.map((r) => r.readingType);
    return {
      date,
      seasonInfo: parsed.seasonInfo,
      fromCache,
      saved: savedTypes,
      kept: parsed.readings.map((r) => r.readingType).filter((type) => !savedTypes.includes(type)),
    };
  };
  const api = {
    /**
     * Sync CBCP: fetches `from` and the days after it, one at a time, so the whole week is cached for offline use. A day the CBCP has not
     * posted is skipped; going offline stops at the first day with no cached copy. Never throws: each day reports what happened.
     */
    async syncRange(from, days = 7, options = {}) {
      const results = [];
      for (const date of cbcpSyncDates(from, days)) {
        try {
          results.push({ ok: true, ...(await api.fetchDay(date, options)) });
        } catch (err) {
          results.push({ ok: false, date, message: err.message });
        }
      }
      return results;
    },
    async fetchDay(date, { overwrite = false } = {}) {
      const url = cbcpDayUrl(date);
      if (!url) throw new Error('Choose a real date to fetch readings for.');

      let parsed;
      let fromCache = false;
      try {
        parsed = await fetchParsed(url, fetchImpl);
        // cbcp.ph's /readings/ permalinks can 404 for posted days; the query form still serves them, and 404s only for days not posted.
        if (!parsed) parsed = await fetchParsed(cbcpFallbackDayUrl(date), fetchImpl);
        if (!parsed) throw new Error('The CBCP has not posted readings for that date yet.');
        try {
          fs.mkdirSync(cacheDir, { recursive: true });
          fs.writeFileSync(cachePathOf(cacheDir, date), JSON.stringify(parsed));
        } catch (err) {
          // Not being able to cache never stops the readings being saved.
          console.error('Could not cache CBCP readings:', err);
        }
      } catch (err) {
        if (!err.offline) throw err;
        parsed = readCache(cacheDir, date);
        if (!parsed) throw Object.assign(new Error('You are offline and these readings have not been fetched before. Connect once to fetch them.'), { offline: true });
        fromCache = true;
      }

      return applyParsed(date, parsed, fromCache, overwrite);
    },
    /**
     * Automatic sync for one date: a day already cached with text is applied from the JSON cache with no network; otherwise it is fetched.
     * Slots that already have text are kept. Offline with no cache throws `{ offline: true }`.
     */
    async ensureDay(date) {
      if (!cbcpDayUrl(date)) throw new Error('Choose a real date to fetch readings for.');
      const cached = readCache(cacheDir, date);
      if (cached) return applyParsed(date, cached, true, false);
      return api.fetchDay(date);
    },
    /**
     * Automatic prefetch of `from` and the days after it: cached days cost no network, and the first unreachable day stops the run, so being
     * offline never waits out a timeout per day. Never throws: each day reports what happened (`ok: false` with `offline` when skipped).
     */
    async ensureRange(from, days = 7) {
      const results = [];
      let offline = false;
      for (const date of cbcpSyncDates(from, days)) {
        if (offline && !readCache(cacheDir, date)) {
          results.push({ ok: false, date, offline: true, message: 'Offline.' });
          continue;
        }
        try {
          results.push({ ok: true, ...(await api.ensureDay(date)) });
        } catch (err) {
          if (err.offline) offline = true;
          results.push({ ok: false, date, offline: Boolean(err.offline), message: err.message });
        }
      }
      return results;
    },
  };
  return api;
}
