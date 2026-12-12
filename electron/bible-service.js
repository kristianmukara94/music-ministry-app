import { CATHOLIC_CANON, NABRE_ID, NABRE_TRANSLATION } from '../shared/bible-translations.js';
import { hasNabre } from './bible-pack.js';
import { VERSES_REASONS, versesFailure, versesSuccess } from '../shared/bible-errors.js';
import { NOT_IN_TRANSLATION_MESSAGE } from '../shared/api-bible.js';

export const BIBLE_SCOPES = ['all', 'ot', 'nt'];
const TRANSLATION_IDS = ['WEB', 'TGL', 'CEB', NABRE_ID];
const MAX_RESULTS = 200;
const MAX_TERMS = 12;
const MAX_TERM_LENGTH = 40;
// Snippet markers. Scripture never contains these, so the renderer can split on them safely.
const HIT_OPEN = '«';
const HIT_CLOSE = '»';


const requireInt = (value, label) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`${label} must be a positive whole number.`);
  return n;
};

/**
 * Turns free text into a safe FTS5 query. Each word becomes a quoted prefix term, so
 * punctuation and FTS operators (AND, NOT, *, :) cannot break the query. Words are joined
 * with implicit AND: every word must appear in the verse.
 */
export function ftsQuery(input) {
  const terms = String(input ?? '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, MAX_TERMS)
    .map((term) => term.slice(0, MAX_TERM_LENGTH))
    .map((term) => `"${term.replace(/"/g, '""')}"*`);
  return terms.join(' ');
}

/** Read-only access to the Bible tables. Pure: takes a database handle. */
export function createBibleService(db, { apiBible = null } = {}) {
  // The bundled ids, NABRE, and any API.Bible edition the operator has registered.
  const requireTranslation = (id) => {
    if (TRANSLATION_IDS.includes(id) || apiBible?.isApiTranslation(id)) return id;
    throw new Error(`Translation must be one of: ${[...TRANSLATION_IDS, ...(apiBible?.status().bibles.map((b) => b.id) ?? [])].join(', ')}.`);
  };

  const q = {
    translations: db.prepare('SELECT id, name, language, license, attribution FROM bible_translations ORDER BY rowid'),
    books: db.prepare(`
      SELECT b.book_number AS number, b.code, b.name, b.testament,
             (SELECT MAX(v.chapter) FROM bible_verses v
               WHERE v.translation_id = b.translation_id AND v.book_number = b.book_number) AS chapters
      FROM bible_books b
      WHERE b.translation_id = ?
      ORDER BY b.book_number`),
    chapters: db.prepare(`
      SELECT chapter, COUNT(*) AS verses FROM bible_verses
      WHERE translation_id = ? AND book_number = ?
      GROUP BY chapter ORDER BY chapter`),
    verses: db.prepare(`
      SELECT verse, text FROM bible_verses
      WHERE translation_id = ? AND book_number = ? AND chapter = ?
      ORDER BY verse`),
    search: db.prepare(`
      SELECT v.book_number AS bookNumber, b.name AS bookName, v.chapter, v.verse,
             snippet(bible_verses_fts, 0, @open, @close, '…', 16) AS snippet
      FROM bible_verses_fts
      JOIN bible_verses v ON v.id = bible_verses_fts.rowid
      JOIN bible_books b ON b.translation_id = v.translation_id AND b.book_number = v.book_number
      WHERE bible_verses_fts MATCH @query
        AND v.translation_id = @translationId
        AND (@scope = 'all'
             OR (@scope = 'ot' AND b.testament = 'OT')
             OR (@scope = 'nt' AND b.testament = 'NT')
             OR (@scope = 'book' AND v.book_number = @bookNumber))
      ORDER BY bible_verses_fts.rank, v.book_number, v.chapter, v.verse
      LIMIT @limit`),
  };

  return {
    /**
     * Every translation, each with `installed`. NABRE is always listed: until the operator imports their pack it is a placeholder with
     * no text, so the reader can say how to import it.
     */
    getTranslations() {
      const meta = new Map((apiBible?.status().bibles ?? []).map((b) => [b.id, b]));
      const hidden = new Set(apiBible?.hiddenIds() ?? []);
      const rows = q.translations.all().filter((tr) => !hidden.has(tr.id)).map((tr) => {
        const api = meta.get(tr.id);
        return api
          ? { ...tr, installed: true, source: 'api-bible', copyright: api.copyright, openAccess: api.openAccess, cachedChapters: api.cachedChapters }
          : { ...tr, installed: true };
      });
      const nabre = rows.find((tr) => tr.id === NABRE_ID);
      if (nabre) nabre.installed = hasNabre(db);
      else rows.push({ ...NABRE_TRANSLATION, installed: false });
      return rows;
    },

    /** Every book, each with `available`: false when the translation does not contain it (so the reader can dim it). */
    getBooks(translationId) {
      const id = requireTranslation(translationId);
      const rows = q.books.all(id);
      if (apiBible?.isApiTranslation(id)) {
        const missing = apiBible.missingBookNumbers(id);
        return rows.map((b) => ({ ...b, chapters: apiBible.bookChapterCount(id, b.number), available: !missing.has(b.number) }));
      }
      // The canon is the same for every translation, so NABRE without a pack still lists its 73 books (with no chapters).
      if (rows.length === 0 && id === NABRE_ID) return CATHOLIC_CANON.map((b) => ({ ...b, chapters: null, available: true }));
      // A bundled or imported Bible has a book when it has verses for it. With no verses at all (an empty pack) nothing is dimmed.
      const any = rows.some((b) => b.chapters !== null);
      return rows.map((b) => ({ ...b, available: !any || b.chapters !== null }));
    },

    /** Asks API.Bible which books a Bible has, so getBooks can mark the missing ones. Never throws; a no-op for other translations. */
    async refreshBooks(translationId) {
      const id = requireTranslation(translationId);
      if (apiBible?.isApiTranslation(id)) await apiBible.refreshBooks(id);
    },

    getChapters(translationId, bookNumber) {
      const id = requireTranslation(translationId);
      if (apiBible?.isApiTranslation(id)) return apiBible.getChapters(id, requireInt(bookNumber, 'Book'));
      return q.chapters.all(id, requireInt(bookNumber, 'Book'));
    },

    getVerses(translationId, bookNumber, chapter) {
      const id = requireTranslation(translationId);
      const book = requireInt(bookNumber, 'Book');
      const ch = requireInt(chapter, 'Chapter');
      // An API.Bible chapter may have to be fetched, so it answers with a promise; the others are read straight from SQLite.
      if (apiBible?.isApiTranslation(id)) return apiBible.getVerses(id, book, ch);
      return q.verses.all(id, book, ch);
    },

    /**
     * The same read as getVerses, but it never throws: a missing book or chapter, an uncached chapter and any other failure come back as
     * `{ ok: false, reason, message }` with a plain message, so the renderer never sees Electron's IPC error wrapper.
     */
    async getVersesResult(translationId, bookNumber, chapter) {
      try {
        const verses = await this.getVerses(translationId, bookNumber, chapter);
        if (verses.length === 0) {
          const book = this.getBooks(translationId).find((b) => b.number === Number(bookNumber));
          if (book && book.available === false) return { ok: false, reason: VERSES_REASONS.notInTranslation, message: NOT_IN_TRANSLATION_MESSAGE };
        }
        return versesSuccess(verses);
      } catch (err) {
        return versesFailure(err);
      }
    },

    /**
     * Full-text search within one translation. `scope` is 'all', 'ot', 'nt', or a book
     * number as a string (e.g. '43') to search one book.
     */
    search({ query, translationId, scope = 'all' } = {}) {
      const match = ftsQuery(query);
      if (!match) return [];
      const requestedBook = /^\d+$/.test(String(scope)) ? requireInt(scope, 'Book') : null;
      if (!requestedBook && !BIBLE_SCOPES.includes(scope)) throw new Error('Scope must be all, ot, nt, or a book number.');
      return q.search.all({
        open: HIT_OPEN,
        close: HIT_CLOSE,
        query: match,
        translationId: requireTranslation(translationId),
        scope: requestedBook ? 'book' : scope,
        bookNumber: requestedBook ?? 0,
        limit: MAX_RESULTS,
      });
    },
  };
}
