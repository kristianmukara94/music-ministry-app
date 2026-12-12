// API.Bible service for the main process: key storage, discovering the Bibles a key may use, fetching chapters on demand into the local
// Bible tables (so each chapter is read offline from then on), and the one-click full-Bible download. It has no electron import, so
// tests can run it with a fake `fetch` and an in-memory database. IPC lives in bible.js.
//
// Cached text goes into the same bible_verses table as WEB/TGL/CEB/NABRE, so search, compare and projection work unchanged. What is
// specific to API.Bible (its id, the copyright string, when each chapter was fetched) is kept in three small side tables that are
// created here with IF NOT EXISTS, so no numbered migration is needed.
import fs from 'node:fs';
import path from 'node:path';
import { CATHOLIC_CANON } from '../shared/bible-translations.js';
import {
  NOT_CACHED_MESSAGE,
  NOT_IN_TRANSLATION_MESSAGE,
  RESERVED_IDS,
  bookChaptersUrl,
  booksUrl,
  biblesUrl,
  chapterCopyright,
  chapterId,
  chapterUrl,
  defaultChapterCount,
  describeDiscovery,
  describeHttpError,
  enabledByDefault,
  isPrunableLegacy,
  needsRefresh,
  parseBibles,
  parseBookCodes,
  parseChapterContent,
  parseChapterList,
} from '../shared/api-bible.js';

const FETCH_TIMEOUT_MS = 20000;
const MAX_BODY_CHARS = 4 * 1024 * 1024;
// Two chapters at a time with a short gap keeps a whole-Bible download well under API.Bible's rate limits.
const DOWNLOAD_CONCURRENCY = 2;
const DOWNLOAD_GAP_MS = 120;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS api_bible_translations (
    translation_id TEXT PRIMARY KEY,
    api_id         TEXT NOT NULL,
    copyright      TEXT NOT NULL DEFAULT '',
    open_access    INTEGER NOT NULL DEFAULT 0,
    language_name  TEXT NOT NULL DEFAULT '',
    registered_at  TEXT NOT NULL
  );
  -- Every Bible the key can see, so Settings can list them offline. Only the rows with enabled = 1 are registered in the reader.
  CREATE TABLE IF NOT EXISTS api_bible_catalog (
    translation_id TEXT PRIMARY KEY,
    api_id         TEXT NOT NULL UNIQUE,
    dbl_id         TEXT NOT NULL DEFAULT '',
    name           TEXT NOT NULL,
    language       TEXT NOT NULL DEFAULT 'en',
    language_id    TEXT NOT NULL DEFAULT '',
    language_name  TEXT NOT NULL DEFAULT '',
    license        TEXT NOT NULL DEFAULT '',
    copyright      TEXT NOT NULL DEFAULT '',
    open_access    INTEGER NOT NULL DEFAULT 0,
    known          INTEGER NOT NULL DEFAULT 0,
    catholic       INTEGER NOT NULL DEFAULT 0,
    enabled        INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS api_bible_chapters (
    translation_id TEXT NOT NULL,
    book_number    INTEGER NOT NULL,
    chapter        INTEGER NOT NULL,
    fetched_at     TEXT NOT NULL,
    copyright      TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (translation_id, book_number, chapter)
  );
  CREATE TABLE IF NOT EXISTS api_bible_books (
    translation_id TEXT NOT NULL,
    book_number    INTEGER NOT NULL,
    chapters       INTEGER NOT NULL,
    PRIMARY KEY (translation_id, book_number)
  );
  CREATE TABLE IF NOT EXISTS api_bible_missing_books (
    translation_id TEXT NOT NULL,
    book_number    INTEGER NOT NULL,
    PRIMARY KEY (translation_id, book_number)
  );
`;

/** An error the reader can show as is. `code` lets the caller tell offline from a refused key. */
const failure = (message, code, extra = {}) => Object.assign(new Error(message), { code, ...extra });

/**
 * Where the key lives: one small file in the app data folder. It is encrypted with the operating system's store when `safeStorage` is
 * given and available (Electron), and the renderer is only ever told whether a key exists and its last four characters.
 */
export function createKeyStore(dir, { safeStorage = null } = {}) {
  const file = path.join(dir, 'api-bible-key.json');
  const canEncrypt = () => Boolean(safeStorage?.isEncryptionAvailable?.());
  return {
    get() {
      try {
        const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (typeof saved.key !== 'string' || !saved.key) return '';
        return saved.encrypted ? safeStorage.decryptString(Buffer.from(saved.key, 'base64')) : saved.key;
      } catch {
        return '';
      }
    },
    set(key) {
      fs.mkdirSync(dir, { recursive: true });
      const text = String(key ?? '').trim();
      if (!text) {
        fs.rmSync(file, { force: true });
        return;
      }
      const encrypted = canEncrypt();
      const saved = { encrypted, key: encrypted ? safeStorage.encryptString(text).toString('base64') : text };
      fs.writeFileSync(file, JSON.stringify(saved), { mode: 0o600 });
    },
  };
}

/** `••••1234` for a stored key, so Settings can show that one is saved without ever holding it. */
export const maskKey = (key) => (key ? `${'•'.repeat(8)}${key.slice(-4)}` : '');

export function createApiBibleService(db, { keyStore, fetchImpl = globalThis.fetch, now = () => new Date(), env = process.env, onProgress = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  db.exec(SCHEMA);
  // `touched` marks a Bible the user switched on or off by hand, so pruning and "Reset" can tell leftovers from choices.
  if (!db.prepare('PRAGMA table_info(api_bible_catalog)').all().some((c) => c.name === 'touched')) {
    db.exec('ALTER TABLE api_bible_catalog ADD COLUMN touched INTEGER NOT NULL DEFAULT 0');
  }

  const q = {
    upsertTranslation: db.prepare(`
      INSERT INTO bible_translations (id, name, language, license, attribution) VALUES (@id, @name, @language, @license, @attribution)
      ON CONFLICT (id) DO UPDATE SET name = excluded.name, language = excluded.language, license = excluded.license, attribution = excluded.attribution`),
    upsertMeta: db.prepare(`
      INSERT INTO api_bible_translations (translation_id, api_id, copyright, open_access, language_name, registered_at)
      VALUES (@id, @apiId, @copyright, @openAccess, @languageName, @at)
      ON CONFLICT (translation_id) DO UPDATE SET api_id = excluded.api_id, copyright = excluded.copyright,
        open_access = excluded.open_access, language_name = excluded.language_name`),
    insertBook: db.prepare('INSERT OR IGNORE INTO bible_books (translation_id, book_number, code, name, testament) VALUES (?, ?, ?, ?, ?)'),
    // A Bible switched off in Settings is not an API translation any more; one with no catalog row (registered by an older version) is on.
    meta: db.prepare(`
      SELECT t.translation_id AS id, t.api_id AS apiId, t.copyright, t.open_access AS openAccess FROM api_bible_translations t
      LEFT JOIN api_bible_catalog c ON c.translation_id = t.translation_id
      WHERE t.translation_id = ? AND COALESCE(c.enabled, 1) = 1`),
    allMeta: db.prepare(`
      SELECT t.translation_id AS id, t.api_id AS apiId, t.copyright, t.open_access AS openAccess, t.language_name AS languageName
      FROM api_bible_translations t LEFT JOIN api_bible_catalog c ON c.translation_id = t.translation_id
      WHERE COALESCE(c.enabled, 1) = 1`),
    hidden: db.prepare('SELECT t.translation_id AS id FROM api_bible_translations t JOIN api_bible_catalog c ON c.translation_id = t.translation_id WHERE c.enabled = 0'),
    catalogAll: db.prepare(`
      SELECT translation_id AS id, api_id AS apiId, dbl_id AS dblId, name, language, language_id AS languageId, language_name AS languageName,
             license, copyright, open_access AS openAccess, known, catholic, enabled,
             (SELECT COUNT(*) FROM api_bible_chapters ch WHERE ch.translation_id = api_bible_catalog.translation_id) AS cachedChapters
      FROM api_bible_catalog ORDER BY name COLLATE NOCASE`),
    catalogOne: db.prepare('SELECT translation_id AS id, api_id AS apiId, name, language, language_name AS languageName, license, copyright, open_access AS openAccess FROM api_bible_catalog WHERE translation_id = ?'),
    catalogByApi: db.prepare('SELECT translation_id AS id, api_id AS apiId, enabled FROM api_bible_catalog'),
    upsertCatalog: db.prepare(`
      INSERT INTO api_bible_catalog (translation_id, api_id, dbl_id, name, language, language_id, language_name, license, copyright, open_access, known, catholic, enabled)
      VALUES (@id, @apiId, @dblId, @name, @language, @languageId, @languageName, @license, @copyright, @openAccess, @known, @catholic, @enabled)
      ON CONFLICT (translation_id) DO UPDATE SET api_id = excluded.api_id, dbl_id = excluded.dbl_id, name = excluded.name, language = excluded.language,
        language_id = excluded.language_id, language_name = excluded.language_name, license = excluded.license, copyright = excluded.copyright,
        open_access = excluded.open_access, known = excluded.known, catholic = excluded.catholic`),
    setEnabled: db.prepare('UPDATE api_bible_catalog SET enabled = ?, touched = 1 WHERE translation_id = ?'),
    setEnabledAuto: db.prepare('UPDATE api_bible_catalog SET enabled = ?, touched = 0 WHERE translation_id = ?'),
    catalogRows: db.prepare(`
      SELECT translation_id AS id, api_id AS apiId, name, language, language_name AS languageName, license, copyright, open_access AS openAccess,
             known, enabled, touched,
             (SELECT COUNT(*) FROM api_bible_chapters ch WHERE ch.translation_id = api_bible_catalog.translation_id) AS cachedChapters
      FROM api_bible_catalog`),
    dropCatalog: db.prepare('DELETE FROM api_bible_catalog WHERE translation_id = ?'),
    registeredIds: db.prepare('SELECT translation_id AS id FROM api_bible_translations'),
    cached: db.prepare('SELECT fetched_at AS fetchedAt, copyright FROM api_bible_chapters WHERE translation_id = ? AND book_number = ? AND chapter = ?'),
    verses: db.prepare('SELECT verse, text FROM bible_verses WHERE translation_id = ? AND book_number = ? AND chapter = ? ORDER BY verse'),
    oldRows: db.prepare('SELECT id, text FROM bible_verses WHERE translation_id = ? AND book_number = ? AND chapter = ?'),
    deleteVerse: db.prepare('DELETE FROM bible_verses WHERE id = ?'),
    insertVerse: db.prepare('INSERT INTO bible_verses (translation_id, book_number, chapter, verse, text) VALUES (?, ?, ?, ?, ?)'),
    ftsDelete: db.prepare("INSERT INTO bible_verses_fts (bible_verses_fts, rowid, text) VALUES ('delete', ?, ?)"),
    ftsInsert: db.prepare('INSERT INTO bible_verses_fts (rowid, text) VALUES (?, ?)'),
    markChapter: db.prepare(`
      INSERT INTO api_bible_chapters (translation_id, book_number, chapter, fetched_at, copyright) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (translation_id, book_number, chapter) DO UPDATE SET fetched_at = excluded.fetched_at, copyright = excluded.copyright`),
    cachedChapters: db.prepare('SELECT book_number AS book, chapter FROM api_bible_chapters WHERE translation_id = ?'),
    cachedCount: db.prepare('SELECT COUNT(*) AS n FROM api_bible_chapters WHERE translation_id = ?'),
    bookChapters: db.prepare('SELECT chapters FROM api_bible_books WHERE translation_id = ? AND book_number = ?'),
    setBookChapters: db.prepare(`
      INSERT INTO api_bible_books (translation_id, book_number, chapters) VALUES (?, ?, ?)
      ON CONFLICT (translation_id, book_number) DO UPDATE SET chapters = excluded.chapters`),
    missingBooks: db.prepare('SELECT book_number AS book FROM api_bible_missing_books WHERE translation_id = ?'),
    markMissing: db.prepare('INSERT OR IGNORE INTO api_bible_missing_books (translation_id, book_number) VALUES (?, ?)'),
    clearMissing: db.prepare('DELETE FROM api_bible_missing_books WHERE translation_id = ?'),
    clearMissingBook: db.prepare('DELETE FROM api_bible_missing_books WHERE translation_id = ? AND book_number = ?'),
    versesOfTranslation: db.prepare('SELECT id, text FROM bible_verses WHERE translation_id = ?'),
    chapterRowsFor: db.prepare('SELECT chapter, COUNT(*) AS verses FROM bible_verses WHERE translation_id = ? AND book_number = ? GROUP BY chapter'),
  };

  const state = { downloads: new Map(), inflight: new Map(), lastSync: null };

  const apiKey = () => (keyStore?.get() || String(env?.API_BIBLE_KEY ?? '')).trim();

  /** One GET to API.Bible. Throws a plain error: `offline` when it cannot be reached, `key` when the key is refused. */
  async function request(url, key = apiKey()) {
    if (!key) throw failure('Add your API.Bible key in Settings first.', 'no-key');
    let res;
    try {
      res = await fetchImpl(url, { headers: { 'api-key': key, Accept: 'application/json' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    } catch (err) {
      throw failure('Could not reach API.Bible. Check the internet connection.', 'offline', { cause: err });
    }
    if (!res.ok) throw failure(describeHttpError(res.status), res.status === 401 || res.status === 403 ? 'key' : res.status === 404 ? 'not-found' : 'http', { status: res.status });
    const text = await res.text();
    if (text.length > MAX_BODY_CHARS) throw failure('API.Bible sent a larger reply than expected.', 'http');
    try {
      return JSON.parse(text);
    } catch {
      throw failure('API.Bible sent a reply that could not be read.', 'http');
    }
  }

  /** Puts one Bible into the reader's tables, so it joins the TRANSLATION and COMPARE WITH lists. Call inside a transaction. */
  function registerOne(b) {
    q.upsertTranslation.run({
      id: b.id,
      name: b.name,
      language: b.language,
      license: b.license,
      attribution: b.copyright || `${b.name} — via API.Bible.`,
    });
    q.upsertMeta.run({ id: b.id, apiId: b.apiId, copyright: b.copyright, openAccess: b.openAccess ? 1 : 0, languageName: b.languageName, at: now().toISOString() });
    for (const book of CATHOLIC_CANON) q.insertBook.run(b.id, book.number, book.code, book.name, book.testament);
  }

  /**
   * Records every Bible the key can see in the catalog and registers only the ones that are switched on. A Bible seen before keeps its
   * translation id and the user's choice; a new one is switched on only when `enabledByDefault` says so (Catholic editions, licensed
   * Bibles). A Bible registered by an older version, which had no choice yet, stays on only if it would be on by default or has chapters.
   */
  function register(bibles) {
    const before = new Map(q.catalogByApi.all().map((r) => [r.apiId, r]));
    const legacy = new Set(q.registeredIds.all().map((r) => r.id));
    const taken = new Set([...RESERVED_IDS, ...[...before.values()].map((r) => r.id)]);
    db.transaction(() => {
      for (const b of bibles) {
        const seen = before.get(b.apiId);
        if (seen) b.id = seen.id;
        else {
          // A fresh Bible must not take an id the catalog already holds.
          const base = b.id;
          let candidate = base;
          for (let n = 2; taken.has(candidate); n += 1) candidate = `${base}${n}`;
          b.id = candidate;
          taken.add(candidate);
        }
        const enabled = seen ? Boolean(seen.enabled) : legacy.has(b.id) ? enabledByDefault(b) || q.cachedCount.get(b.id).n > 0 : enabledByDefault(b);
        q.upsertCatalog.run({
          id: b.id, apiId: b.apiId, dblId: b.dblId, name: b.name, language: b.language, languageId: b.languageId, languageName: b.languageName,
          license: b.license, copyright: b.copyright, openAccess: b.openAccess ? 1 : 0, known: b.known ? 1 : 0, catholic: b.catholic ? 1 : 0, enabled: enabled ? 1 : 0,
        });
        if (enabled) registerOne(b);
      }
      // A Bible the key no longer lists disappears from Settings unless it is switched on (its offline text stays either way).
      const listed = new Set(bibles.map((b) => b.apiId));
      for (const r of before.values()) if (!listed.has(r.apiId) && !r.enabled) q.dropCatalog.run(r.id);
    })();
    pruneLegacy();
  }

  /** Switches off enabled open-access rows nobody chose and nothing was downloaded for, so they leave the dropdowns at once. */
  function pruneLegacy() {
    db.transaction(() => {
      for (const r of q.catalogRows.all()) if (r.enabled && isPrunableLegacy(r)) q.setEnabledAuto.run(0, r.id);
    })();
  }

  /**
   * Back to the defaults: the Catholic Imprimatur editions and explicitly licensed Bibles on, everything else off. A Bible with downloaded
   * chapters stays on, so offline text is never hidden by surprise. Clears every manual choice.
   */
  function resetToDefaults() {
    db.transaction(() => {
      for (const r of q.catalogRows.all()) {
        const on = Boolean(r.known) || enabledByDefault(r) || r.cachedChapters > 0;
        q.setEnabledAuto.run(on ? 1 : 0, r.id);
        if (on) registerOne({ ...r, openAccess: Boolean(r.openAccess) });
        else cancelDownload(r.id);
      }
    })();
    return catalog();
  }

  /** Switches one Bible on or off in the reader's dropdowns. Its downloaded text is kept when it is switched off. */
  function setEnabled(translationId, enabled) {
    const row = q.catalogOne.get(translationId);
    if (!row) throw failure('That Bible is not in the list. Refresh Versions first.', 'http');
    db.transaction(() => {
      q.setEnabled.run(enabled ? 1 : 0, translationId);
      if (enabled) registerOne({ ...row, openAccess: Boolean(row.openAccess) });
      else cancelDownload(translationId);
    })();
    return catalog();
  }

  /** The Bibles the key can see, each with whether it is shown in the reader. */
  const catalog = () => q.catalogAll.all().map((r) => ({ ...r, openAccess: Boolean(r.openAccess), known: Boolean(r.known), catholic: Boolean(r.catholic), enabled: Boolean(r.enabled) }));

  /** The Bibles registered so far, for Settings and the reader. */
  const registered = () =>
    q.allMeta.all().map((m) => {
      const row = db.prepare('SELECT name, language, license FROM bible_translations WHERE id = ?').get(m.id) ?? {};
      return { id: m.id, apiId: m.apiId, name: row.name ?? m.id, language: row.language ?? 'en', languageName: m.languageName, license: row.license ?? '', copyright: m.copyright, openAccess: Boolean(m.openAccess), cachedChapters: q.cachedCount.get(m.id).n };
    });

  /** `GET /v1/bibles`. Returns what Settings shows; never throws for an empty list. */
  async function syncVersions() {
    const bibles = parseBibles(await request(biblesUrl()));
    register(bibles);
    state.lastSync = now().toISOString();
    const shown = registered();
    return { ...describeDiscovery(bibles, shown.length), bibles: shown, catalog: catalog(), syncedAt: state.lastSync };
  }

  // -- Chapters -------------------------------------------------------------------------------------------------------------

  /** Writes one chapter's verses, replacing any earlier copy, and keeps the search index in step. */
  function saveChapter(translationId, bookNumber, chapter, rows, copyright) {
    db.transaction(() => {
      for (const old of q.oldRows.all(translationId, bookNumber, chapter)) {
        q.ftsDelete.run(old.id, old.text);
        q.deleteVerse.run(old.id);
      }
      for (const r of rows) {
        const { lastInsertRowid } = q.insertVerse.run(translationId, bookNumber, chapter, r.verse, r.text);
        q.ftsInsert.run(lastInsertRowid, r.text);
      }
      q.markChapter.run(translationId, bookNumber, chapter, now().toISOString(), copyright);
    })();
  }

  /** Fetches a chapter from API.Bible and caches it. Parallel requests for one chapter share a single fetch. */
  function fetchChapter(translationId, bookNumber, chapter) {
    const key = `${translationId}:${bookNumber}:${chapter}`;
    if (state.inflight.has(key)) return state.inflight.get(key);
    const job = (async () => {
      const meta = q.meta.get(translationId);
      const id = chapterId(bookNumber, chapter);
      if (!meta || !id) throw failure('That chapter is not available in this translation.', 'http');
      let body;
      try {
        body = await request(chapterUrl(meta.apiId, id));
      } catch (err) {
        // A 404 on chapter 1 means the Bible does not contain the book at all (a New Testament only edition asked for Genesis): remember
        // it, so the books list can dim it. A 404 on a later chapter just means that chapter is missing.
        if (err.code === 'not-found') {
          if (chapter === 1) q.markMissing.run(translationId, bookNumber);
          throw failure(NOT_IN_TRANSLATION_MESSAGE, 'not-in-translation', { status: 404 });
        }
        throw err;
      }
      const rows = parseChapterContent(body);
      if (rows.length === 0) throw failure('API.Bible has no text for that chapter.', 'not-in-translation');
      q.clearMissingBook.run(translationId, bookNumber);
      saveChapter(translationId, bookNumber, chapter, rows, chapterCopyright(body, meta.copyright));
      return rows;
    })().finally(() => state.inflight.delete(key));
    state.inflight.set(key, job);
    return job;
  }

  /** Whether an id is an API.Bible translation registered here. */
  const isApiTranslation = (id) => Boolean(q.meta.get(id));

  /**
   * The verses of a chapter. A cached chapter is returned at once; a standard-licence one older than 30 days is also refreshed quietly in the
   * background. An uncached chapter is fetched and saved; offline, it throws NOT_CACHED_MESSAGE so the reader can show it inline.
   */
  async function getVerses(translationId, bookNumber, chapter) {
    const cached = q.cached.get(translationId, bookNumber, chapter);
    const rows = cached ? q.verses.all(translationId, bookNumber, chapter) : [];
    if (cached && rows.length) {
      const meta = q.meta.get(translationId);
      if (meta && needsRefresh({ fetchedAt: cached.fetchedAt, openAccess: Boolean(meta.openAccess) }, now())) {
        fetchChapter(translationId, bookNumber, chapter).catch(() => {});
      }
      return rows;
    }
    try {
      return await fetchChapter(translationId, bookNumber, chapter);
    } catch (err) {
      if (err.code === 'offline' || err.code === 'no-key') throw failure(NOT_CACHED_MESSAGE, 'not-cached');
      throw err;
    }
  }

  /** Chapters of a book: the exact list once it has been downloaded, else the canon's usual count. */
  function getChapters(translationId, bookNumber) {
    const have = new Map(q.chapterRowsFor.all(translationId, bookNumber).map((r) => [r.chapter, r.verses]));
    const stored = q.bookChapters.get(translationId, bookNumber)?.chapters;
    const count = Math.max(stored ?? defaultChapterCount(bookNumber), ...have.keys(), 0);
    return Array.from({ length: count }, (_, i) => ({ chapter: i + 1, verses: have.get(i + 1) ?? 0 }));
  }

  /** Book numbers this Bible is known not to contain: from its own book list when it could be read, or from a chapter 404. */
  const missingBookNumbers = (translationId) => new Set(q.missingBooks.all(translationId).map((r) => r.book));

  const booksChecked = new Set();

  /**
   * Asks API.Bible which books the Bible really has and remembers the ones it lacks (once per session per Bible; a failed ask is retried).
   * Never throws: offline, the last answer (or the chapter 404s seen so far) stands. A book with cached chapters always counts as present.
   */
  async function refreshBooks(translationId) {
    const meta = q.meta.get(translationId);
    if (!meta || booksChecked.has(translationId)) return;
    try {
      const have = new Set(parseBookCodes(await request(booksUrl(meta.apiId))));
      if (have.size === 0) return;
      const cachedBooks = new Set(q.cachedChapters.all(translationId).map((r) => r.book));
      db.transaction(() => {
        q.clearMissing.run(translationId);
        for (const book of CATHOLIC_CANON) if (!have.has(book.code) && !cachedBooks.has(book.number)) q.markMissing.run(translationId, book.number);
      })();
      booksChecked.add(translationId);
    } catch {
      /* offline or refused: keep what is known */
    }
  }

  /** The chapter count shown beside each book. */
  const bookChapterCount = (translationId, bookNumber) => {
    const have = q.chapterRowsFor.all(translationId, bookNumber).map((r) => r.chapter);
    return Math.max(q.bookChapters.get(translationId, bookNumber)?.chapters ?? defaultChapterCount(bookNumber), ...have, 0) || null;
  };

  // -- Full-Bible download --------------------------------------------------------------------------------------------------

  const snapshotOf = (job) => ({ translationId: job.translationId, state: job.state, booksDone: job.booksDone, booksTotal: CATHOLIC_CANON.length, chaptersDone: job.chaptersDone, failed: job.failed, message: job.message });

  const publish = (job) => {
    const snapshot = snapshotOf(job);
    try {
      onProgress(snapshot);
    } catch {
      // A closed window must not stop the download.
    }
    return snapshot;
  };

  /** Waits while the download is paused; resolves false when it has been cancelled. */
  async function gate(job) {
    while (job.state === 'paused') await new Promise((r) => job.wakers.push(r));
    return job.state === 'running';
  }

  async function runDownload(job) {
    const { translationId } = job;
    const meta = q.meta.get(translationId);
    const have = new Set(q.cachedChapters.all(translationId).map((r) => `${r.book}:${r.chapter}`));
    try {
      for (const book of CATHOLIC_CANON) {
        if (!(await gate(job))) return;
        let chapters = [];
        try {
          chapters = parseChapterList(await request(bookChaptersUrl(meta.apiId, book.code)));
        } catch (err) {
          if (err.code === 'offline' || err.code === 'key' || err.code === 'no-key') throw err;
        }
        if (chapters.length === 0) chapters = Array.from({ length: defaultChapterCount(book.number) }, (_, i) => i + 1);
        q.setBookChapters.run(translationId, book.number, chapters.length);

        const todo = chapters.filter((c) => !have.has(`${book.number}:${c}`));
        let next = 0;
        const worker = async () => {
          while (next < todo.length) {
            if (!(await gate(job))) return;
            const chapter = todo[next++];
            try {
              await fetchChapter(translationId, book.number, chapter);
            } catch (err) {
              if (err.code === 'offline' || err.code === 'key' || err.code === 'no-key') throw err;
              job.failed += 1;
            }
            job.chaptersDone += 1;
            await sleep(DOWNLOAD_GAP_MS);
          }
        };
        await Promise.all(Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, todo.length) }, worker));
        if (job.state === 'cancelled') return;
        job.booksDone += 1;
        publish(job);
      }
      job.state = 'done';
      job.message = job.failed ? `Downloaded with ${job.failed} chapter${job.failed === 1 ? '' : 's'} missing. Start again to retry them.` : 'Downloaded. This Bible now works offline.';
    } catch (err) {
      job.state = 'error';
      job.message = err.code === 'offline' ? 'The connection dropped. Start again to continue where it stopped.' : err.message;
    } finally {
      publish(job);
    }
  }

  /** Starts caching every chapter of a translation. Chapters already cached are skipped, so it can be run again to resume. */
  function startDownload(translationId) {
    if (!q.meta.get(translationId)) throw failure('That translation is not an API.Bible translation.', 'http');
    const running = state.downloads.get(translationId);
    if (running && (running.state === 'running' || running.state === 'paused')) return publish(running);
    const job = { translationId, state: 'running', booksDone: 0, chaptersDone: 0, failed: 0, message: '', wakers: [] };
    state.downloads.set(translationId, job);
    void runDownload(job);
    return publish(job);
  }

  /** Releases every worker waiting on the pause gate. */
  const wake = (job) => job.wakers.splice(0).forEach((r) => r());

  const jobOf = (translationId) => state.downloads.get(translationId) ?? null;

  function pauseDownload(translationId) {
    const job = jobOf(translationId);
    if (job?.state === 'running') {
      job.state = 'paused';
      job.message = 'Paused.';
    }
    return job ? publish(job) : null;
  }

  function resumeDownload(translationId) {
    const job = jobOf(translationId);
    if (job?.state === 'paused') {
      job.state = 'running';
      job.message = '';
      wake(job);
    }
    return job ? publish(job) : null;
  }

  function cancelDownload(translationId) {
    const job = jobOf(translationId);
    if (job && (job.state === 'running' || job.state === 'paused')) {
      job.state = 'cancelled';
      job.message = 'Cancelled. What was downloaded stays on this computer.';
      wake(job);
    }
    return job ? publish(job) : null;
  }

  /** Deletes a translation's cached text (the translation stays listed, and chapters are fetched again when opened). */
  function clearCache(translationId) {
    if (!q.meta.get(translationId)) throw failure('That translation is not an API.Bible translation.', 'http');
    cancelDownload(translationId);
    db.transaction(() => {
      for (const row of q.versesOfTranslation.all(translationId)) q.ftsDelete.run(row.id, row.text);
      db.prepare('DELETE FROM bible_verses WHERE translation_id = ?').run(translationId);
      db.prepare('DELETE FROM api_bible_chapters WHERE translation_id = ?').run(translationId);
      db.prepare('DELETE FROM api_bible_books WHERE translation_id = ?').run(translationId);
      q.clearMissing.run(translationId);
    })();
    state.downloads.delete(translationId);
    return { cleared: true };
  }

  return {
    status: () => ({ hasKey: Boolean(apiKey()), keyMask: maskKey(apiKey()), fromServerEnv: !keyStore?.get() && Boolean(env?.API_BIBLE_KEY), bibles: registered(), catalog: catalog(), lastSync: state.lastSync }),
    setEnabled,
    resetToDefaults,
    /** Ids of API.Bible translations switched off in Settings; the reader hides them though their rows stay. */
    hiddenIds: () => q.hidden.all().map((r) => r.id),
    saveKey(key) {
      keyStore.set(String(key ?? '').trim());
      return this.status();
    },
    clearKey() {
      keyStore.set('');
      return this.status();
    },
    syncVersions,
    isApiTranslation,
    /** What the reader needs about one translation: its copyright line and whether a download is running. */
    info(translationId) {
      const meta = q.meta.get(translationId);
      if (!meta) return null;
      return { copyright: meta.copyright, cachedChapters: q.cachedCount.get(translationId).n, download: jobOf(translationId) ? snapshotOf(jobOf(translationId)) : null };
    },
    /** The copyright of a cached chapter if it has one, else the Bible's. This is what the reader footer shows. */
    copyrightFor(translationId, bookNumber, chapter) {
      const row = chapter ? q.cached.get(translationId, bookNumber, chapter) : null;
      return row?.copyright || q.meta.get(translationId)?.copyright || '';
    },
    getVerses,
    getChapters,
    missingBookNumbers,
    refreshBooks,
    bookChapterCount,
    startDownload,
    pauseDownload,
    resumeDownload,
    cancelDownload,
    clearCache,
  };
}
