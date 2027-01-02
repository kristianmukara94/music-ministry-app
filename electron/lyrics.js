import { ipcMain } from 'electron';
import { hasChords, hasSungWords, stripChords } from '../shared/chords.js';
import { normalizeChordText } from '../shared/chordpro.js';
import { plainKey } from '../shared/hymnal-cleanup.js';
import { cleanSongTitle, importTitleProblem } from '../shared/lyrics-extract.js';
import { CATEGORIES, LANGUAGES, MAX_STANZAS, parseLyrics, sectionHeader, toTaggedLyrics } from '../shared/lyrics-parser.js';
import { arrangementWithSplit } from '../shared/pw-hot-edit.js';
import { parseTextStyle, sanitizeTextStyle } from '../shared/text-style.js';
import { SONG_CATEGORY_REQUIRED_EN, isSongCategoryMissing } from '../shared/hymn-category.js';
import { createSongCategoryService, resolveSongCategories } from './song-categories.js';
import { categoriesOf, clampFontScale, fontScaleColumns, normalizeCategories } from '../shared/song-filing.js';
import { matchStanzaIds } from '../shared/stanza-ids.js';
import { lyricsHash, rechordSongSlides, sanitizeSongSlides, songSlidesFor } from '../shared/song-slides.js';
import { isPrimaryCategory, legacyCategoryFor, normalizePrimary, scopesShownBy, DEFAULT_PRIMARY } from '../shared/song-taxonomy.js';

const MAX_TITLE = 120;
const MAX_COMPOSER = 80;
const MAX_KEY = 12;
const MAX_SETLIST_NAME = 120;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Schema for the Song Lyrics module. Appended after the Announcements migrations. */
export const LYRICS_MIGRATIONS = [
  `
  CREATE TABLE hymns (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    title       TEXT NOT NULL,
    composer    TEXT NOT NULL DEFAULT '',
    category    TEXT NOT NULL CHECK (category IN ('Entrance', 'Offertory', 'Communion', 'Recessional', 'General')),
    language    TEXT NOT NULL CHECK (language IN ('EN', 'TL', 'CEB')),
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_hymns_title ON hymns (title COLLATE NOCASE);

  CREATE TABLE hymn_stanzas (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    hymn_id         INTEGER NOT NULL REFERENCES hymns(id) ON DELETE CASCADE,
    stanza_type     TEXT NOT NULL,
    lyrics_text     TEXT NOT NULL,
    display_order   INTEGER NOT NULL
  );
  CREATE INDEX idx_hymn_stanzas_hymn ON hymn_stanzas (hymn_id, display_order);

  CREATE TABLE setlists (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    date        TEXT NOT NULL,
    name        TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE setlist_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    setlist_id  INTEGER NOT NULL REFERENCES setlists(id) ON DELETE CASCADE,
    hymn_id     INTEGER NOT NULL REFERENCES hymns(id) ON DELETE CASCADE,
    position    INTEGER NOT NULL
  );
  CREATE INDEX idx_setlist_items_order ON setlist_items (setlist_id, position);
  `,
];

const requireOneOf = (value, allowed, label) => {
  if (!allowed.includes(value)) throw new Error(`${label} must be one of: ${allowed.join(', ')}.`);
  return value;
};

// The musical key and the projector style of a song. Both are optional, so existing songs need no change.
export const LYRICS_STYLE_MIGRATIONS = [
  `ALTER TABLE hymns ADD COLUMN musical_key TEXT NOT NULL DEFAULT '';
   ALTER TABLE hymns ADD COLUMN style TEXT;`,
];

// Deleted hymns are kept for this many days, so a delete can be undone. After that the laptop removes them for good (local only).
export const RECYCLE_DAYS = 30;

/** The earliest deletion time still kept, as the database stores times: ISO text, so text comparison orders them. */
export const cutoffIso = (now) => new Date(now.getTime() - RECYCLE_DAYS * 24 * 60 * 60 * 1000).toISOString();

/**
 * Permanently deletes the hymns deleted more than RECYCLE_DAYS ago. Local only: it takes only the database, so it cannot reach the
 * cloud. The server keeps its own removed row; a later push simply does not list the song.
 */
export function purgeDeletedHymns(db, now = new Date()) {
  return db.prepare('DELETE FROM hymns WHERE deleted_at IS NOT NULL AND deleted_at < ?').run(cutoffIso(now)).changes;
}

// A hymn deleted by the planner keeps its row, its lyrics and its id, with the time it was deleted. Nothing else changes.
export const HYMN_DELETE_MIGRATIONS = [
  `ALTER TABLE hymns ADD COLUMN deleted_at TEXT;
   CREATE INDEX idx_hymns_deleted ON hymns (deleted_at);`,
];

/**
 * A song can be filed under several song categories, and has its own projector font size. `categories_json` holds the full list; the primary
 * one (the first) stays in `song_category`, so exports, the cloud sync and older queries keep working. Null means a song saved before the
 * list existed: it reads as its one `song_category`. `font_scale` multiplies the theme's lyric size on the projector (1 = the theme's own).
 * Appended to the end of the migration list only.
 */
export const HYMN_FILING_MIGRATIONS = [
  `ALTER TABLE hymns ADD COLUMN categories_json TEXT;
   ALTER TABLE hymns ADD COLUMN font_scale REAL NOT NULL DEFAULT 1.0 CHECK (font_scale >= 0.75 AND font_scale <= 1.5);`,
];

/**
 * A song's projector font size past 150%, up to 250%. `font_scale`'s CHECK constraint stops at 150% and SQLite cannot change a constraint
 * without rebuilding the table (whose stanzas, setlists and sessions cascade from it), so the larger size has its own nullable column:
 * `font_scale` keeps min(size, 150%) for older readers, and `font_scale_wide` holds the full size when it is past 150% (see fontScaleColumns
 * in shared/song-filing.js). Readers take COALESCE(font_scale_wide, font_scale). Appended to the end of the migration list only.
 */
export const HYMN_FONT_SCALE_MIGRATIONS = [
  `ALTER TABLE hymns ADD COLUMN font_scale_wide REAL CHECK (font_scale_wide IS NULL OR (font_scale_wide > 1.5 AND font_scale_wide <= 2.5));`,
];

/**
 * A song's default slide arrangement: the slides an operator left it in on air, so the next time it is used it plays exactly those slides
 * (shared/song-slides.js). JSON, null when there is none. The words in hymn_stanzas are never changed by it. Appended to the end of the
 * migration list only.
 */
export const HYMN_DEFAULT_SLIDES_MIGRATIONS = [`ALTER TABLE hymns ADD COLUMN default_slides_json TEXT;`];

/** The parish's own hymnal number or code for a song, such as "Hymnal #42". Kept on this computer. Appended to the end of the migration list only. */
export const HYMN_CODE_MIGRATIONS = [`ALTER TABLE hymns ADD COLUMN hymnal_code TEXT NOT NULL DEFAULT '';`];

/** A hymn row with its two filing columns read into `categories` (primary first) and `fontScale`. */
const withFiling = ({ categoriesJson, fontScale, ...row }) => ({ ...row, categories: categoriesOf(row.songCategory, categoriesJson), fontScale: clampFontScale(fontScale) });

/**
 * The categories a form or import asks for, primary first. `categories` is the full list; a caller that sends only `songCategory` (an older
 * form, a file import) files the song under that one. A `songCategory` that is not first in the list is put first.
 */
function requestedCategories(input) {
  const list = Array.isArray(input.categories) ? input.categories : [];
  const primary = String(input.songCategory ?? '').trim();
  return normalizeCategories(primary ? [primary, ...list] : list);
}

/** Validates hymn metadata and parses the lyrics. Shared by create and edit so the rules cannot drift. */
function checkedHymnInput(input) {
  const title = String(input.title ?? '').trim();
  if (!title || title.length > MAX_TITLE) throw new Error(`Title must be 1 to ${MAX_TITLE} characters.`);
  const composer = String(input.composer ?? '').trim().slice(0, MAX_COMPOSER);
  // The legacy Mass slot follows from the scope and song category (see legacyCategoryFor). A caller that names one still gets it.
  const category = input.category == null || input.category === '' ? null : requireOneOf(input.category, CATEGORIES, 'Category');
  // A caller that sends no scope (an older form, a file import) saves a General song, which shows under every scope.
  const primaryCategory = input.primaryCategory == null || input.primaryCategory === '' ? DEFAULT_PRIMARY : input.primaryCategory;
  if (!isPrimaryCategory(primaryCategory)) throw new Error('Primary category must be General, Holy Mass or Praise & Worship.');
  const language = requireOneOf(input.language, LANGUAGES, 'Language');
  // The musical key, as written: C, Bb, F#m, and so on.
  const musicalKey = String(input.musicalKey ?? '').trim().slice(0, MAX_KEY);
  // The projector font size: missing means unchanged on an edit, and the theme's own size on a new song.
  const fontScale = input.fontScale == null ? null : clampFontScale(input.fontScale);

  // Missing means unchanged on an edit, so a save of the words alone never clears it.
  const hymnalCode = input.hymnalCode == null ? null : String(input.hymnalCode).trim().slice(0, 40);

  const parsed = parseLyrics(input.raw);
  if (parsed.errors.length) throw new Error(parsed.errors[0]);
  return { title, composer, category, primaryCategory, language, musicalKey, hymnalCode, fontScale, stanzas: parsed.stanzas, warnings: parsed.warnings };
}

/** Data access and lyric parsing for Song Lyrics. Pure: takes a database handle. */
/**
 * `onHymnChanged` is called after a hymn is created or edited, so the song list can be sent soon. It is called only after the save
 * is committed, and a failure in it never fails the save.
 *
 * `onLyricsChanged(id)` is called after any change an open window may be showing: a create, edit, delete, undo, or a projector style
 * change. Windows use it to reload the song, so the planners do not keep the lyrics they loaded at startup.
 */
export function createLyricsService(db, { onHymnChanged = () => {}, onLyricsChanged = () => {} } = {}) {
  const notifyLyrics = (id) => {
    try {
      onLyricsChanged(id);
    } catch {
      // The save is already done. A window that misses this reloads the song the next time it opens it.
    }
  };
  const changed = (id) => {
    try {
      onHymnChanged();
    } catch {
      // The save is already done. Sending the list is a later step, so a failure here is left for the timer to retry.
    }
    notifyLyrics(id);
  };
  const songCategories = createSongCategoryService(db);
  // Words with chords among them ("[G]Amaz[C]ing") are searched as they are sung. Only stanzas with a bracket are read this way.
  const canStrip = typeof db.function === 'function';
  if (canStrip) db.function('sung_words', { deterministic: true }, (text) => stripChords(text));
  const q = {
    list: db.prepare(`
      SELECT h.id, h.title, h.composer, h.category, h.language, h.musical_key AS musicalKey, h.hymnal_code AS hymnalCode,
             h.song_category AS songCategory, h.primary_category AS primaryCategory,
             h.categories_json AS categoriesJson, COALESCE(h.font_scale_wide, h.font_scale) AS fontScale,
             (SELECT COUNT(*) FROM hymn_stanzas s WHERE s.hymn_id = h.id) AS stanzaCount
      FROM hymns h
      WHERE h.deleted_at IS NULL
        AND (@category IS NULL OR h.category = @category)
        AND (@language IS NULL OR h.language = @language)
        AND (@songCategory IS NULL OR h.song_category = @songCategory COLLATE NOCASE
             OR EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(h.categories_json) THEN h.categories_json END) c
                        WHERE c.type = 'text' AND c.value = @songCategory COLLATE NOCASE))
        AND (@scopeA IS NULL OR h.primary_category IN (@scopeA, @scopeB))
        AND (@term IS NULL
             OR h.title LIKE @term ESCAPE '\\'
             OR h.composer LIKE @term ESCAPE '\\'
             OR h.musical_key LIKE @term ESCAPE '\\'
             OR h.hymnal_code LIKE @term ESCAPE '\\'
             OR EXISTS (SELECT 1 FROM hymn_stanzas s WHERE s.hymn_id = h.id AND (s.lyrics_text LIKE @term ESCAPE '\\'
               ${canStrip ? "OR (instr(s.lyrics_text, '[') > 0 AND sung_words(s.lyrics_text) LIKE @term ESCAPE '\\')" : ''})))
      ORDER BY h.title COLLATE NOCASE`),
    hymn: db.prepare('SELECT id, title, composer, category, language, musical_key AS musicalKey, hymnal_code AS hymnalCode, song_category AS songCategory, primary_category AS primaryCategory, categories_json AS categoriesJson, COALESCE(font_scale_wide, font_scale) AS fontScale, style AS styleJson, default_slides_json AS defaultSlidesJson, deleted_at AS deletedAt FROM hymns WHERE id = ?'),
    // A hymn in the library: not deleted. Used by the plans, so a deleted hymn is shown as deleted rather than as present.
    liveHymn: db.prepare('SELECT 1 FROM hymns WHERE id = ? AND deleted_at IS NULL'),
    deletedHymn: db.prepare('SELECT 1 FROM hymns WHERE id = ? AND deleted_at IS NOT NULL'),
    deletedList: db.prepare(`
      SELECT id, title, deleted_at AS deletedAt FROM hymns
      WHERE deleted_at IS NOT NULL AND deleted_at >= ?
      ORDER BY deleted_at DESC, id DESC`),
    softDelete: db.prepare('UPDATE hymns SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL'),
    undoDelete: db.prepare('UPDATE hymns SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL'),
    purgeOld: db.prepare('DELETE FROM hymns WHERE deleted_at IS NOT NULL AND deleted_at < ?'),
    titles: db.prepare('SELECT id, title, composer, language, song_category AS songCategory, hymnal_code AS hymnalCode FROM hymns WHERE deleted_at IS NULL ORDER BY title COLLATE NOCASE, id'),
    setStyle: db.prepare('UPDATE hymns SET style = ? WHERE id = ?'),
    defaultSlides: db.prepare('SELECT default_slides_json AS json FROM hymns WHERE id = ?'),
    setDefaultSlides: db.prepare('UPDATE hymns SET default_slides_json = ? WHERE id = ?'),
    stanzas: db.prepare(`
      SELECT id, stanza_type AS stanzaType, lyrics_text AS lyricsText, display_order AS "order"
      FROM hymn_stanzas WHERE hymn_id = ? ORDER BY display_order, id`),
    insertHymn: db.prepare('INSERT INTO hymns (title, composer, category, language, musical_key, song_category, primary_category, categories_json, font_scale, font_scale_wide, hymnal_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    insertStanza: db.prepare('INSERT INTO hymn_stanzas (hymn_id, stanza_type, lyrics_text, display_order) VALUES (?, ?, ?, ?)'),
    // An edit keeps each stanza's id, so an id is passed in; null gives the stanza a new one.
    insertStanzaWithId: db.prepare('INSERT INTO hymn_stanzas (id, hymn_id, stanza_type, lyrics_text, display_order) VALUES (?, ?, ?, ?, ?)'),
    stanzaIds: db.prepare(`
      SELECT id, stanza_type AS stanzaType, lyrics_text AS lyricsText, display_order AS position
      FROM hymn_stanzas WHERE hymn_id = ? ORDER BY display_order, id`),
    updateHymn: db.prepare('UPDATE hymns SET title = ?, composer = ?, category = ?, language = ?, musical_key = ?, song_category = ?, primary_category = ?, categories_json = ?, font_scale = ?, font_scale_wide = ?, hymnal_code = ? WHERE id = ?'),
    clearStanzas: db.prepare('DELETE FROM hymn_stanzas WHERE hymn_id = ?'),
    setlists: db.prepare('SELECT id, date, name FROM setlists ORDER BY date DESC, id DESC'),
    setlist: db.prepare('SELECT id, date, name FROM setlists WHERE id = ?'),
    insertSetlist: db.prepare('INSERT INTO setlists (name, date) VALUES (?, ?)'),
    deleteSetlist: db.prepare('DELETE FROM setlists WHERE id = ?'),
    entries: db.prepare(`
      SELECT si.position, h.id AS hymnId, h.title, h.composer, h.category, h.language, h.musical_key AS musicalKey, h.deleted_at IS NOT NULL AS deleted,
             (SELECT COUNT(*) FROM hymn_stanzas s WHERE s.hymn_id = h.id) AS stanzaCount
      FROM setlist_items si
      JOIN hymns h ON h.id = si.hymn_id
      WHERE si.setlist_id = ?
      ORDER BY si.position`),
    clearItems: db.prepare('DELETE FROM setlist_items WHERE setlist_id = ?'),
    auditSongs: db.prepare(`
      SELECT id, title, composer, language, song_category AS songCategory, categories_json AS categoriesJson
      FROM hymns WHERE deleted_at IS NULL ORDER BY title COLLATE NOCASE, id`),
    auditStanzas: db.prepare(`
      SELECT s.hymn_id AS hymnId, s.lyrics_text AS lyricsText FROM hymn_stanzas s JOIN hymns h ON h.id = s.hymn_id
      WHERE h.deleted_at IS NULL ORDER BY s.hymn_id, s.display_order, s.id`),
    retag: db.prepare('UPDATE hymns SET language = ?, song_category = ?, categories_json = ?, category = ? WHERE id = ?'),
    insertItem: db.prepare('INSERT INTO setlist_items (setlist_id, hymn_id, position) VALUES (?, ?, ?)'),
  };

  // The list is stored only when there is one; an empty filing stays null, as before.
  const categoriesJson = (categories) => (categories.length ? JSON.stringify(categories) : null);
  // The font size as its two columns: the original (to 150%) and the wide one (past 150%, else null).
  const scaleColumns = (scale) => {
    const { fontScale, fontScaleWide } = fontScaleColumns(scale);
    return [fontScale, fontScaleWide];
  };

  const insertHymnWithStanzas = db.transaction((hymn, stanzas) => {
    const { lastInsertRowid } = q.insertHymn.run(hymn.title, hymn.composer, hymn.category, hymn.language, hymn.musicalKey, hymn.songCategory, hymn.primaryCategory, categoriesJson(hymn.categories), ...scaleColumns(hymn.fontScale), hymn.hymnalCode);
    stanzas.forEach((s, i) => q.insertStanza.run(lastInsertRowid, s.stanzaType, s.lyricsText, i + 1));
    return Number(lastInsertRowid);
  });

  /**
   * Takes the id out of every saved lineup arrangement that names it, so a lineup never points at a stanza that no longer exists. Other
   * stanzas keep their place in the arrangement. Returns how many lineup segments changed. A database without the lineup tables has none.
   */
  /**
   * After a stanza is split, the second half follows the first in every saved lineup arrangement that names the first, so a lineup that sings
   * the song in its own order keeps all of the words. Returns how many lineup segments changed. A database without the lineup tables has none.
   */
  const insertSplitIntoLineups = (hymnId, firstId, secondId) => {
    let rows;
    try {
      rows = db.prepare('SELECT id, arrangement FROM pw_segments WHERE arrangement LIKE ?').all(`%"${hymnId}":%`);
    } catch {
      return 0;
    }
    let changed = 0;
    for (const row of rows) {
      const arrangement = JSON.parse(row.arrangement || '{}');
      const next = arrangementWithSplit(arrangement, hymnId, firstId, secondId);
      if (next === arrangement) continue;
      db.prepare('UPDATE pw_segments SET arrangement = ? WHERE id = ?').run(JSON.stringify(next), row.id);
      changed += 1;
    }
    return changed;
  };

  const dropStanzaIdsFromLineups = (hymnId, droppedIds) => {
    const gone = new Set(droppedIds.map(String));
    let rows;
    try {
      rows = db.prepare('SELECT id, arrangement FROM pw_segments WHERE arrangement LIKE ?').all(`%"${hymnId}":%`);
    } catch {
      return 0;
    }
    let changed = 0;
    for (const row of rows) {
      const arrangement = JSON.parse(row.arrangement || '{}');
      const key = String(hymnId);
      if (!Array.isArray(arrangement[key])) continue;
      const kept = arrangement[key].filter((sid) => !gone.has(String(sid)));
      if (kept.length === arrangement[key].length) continue;
      if (kept.length) arrangement[key] = kept;
      else delete arrangement[key];
      db.prepare('UPDATE pw_segments SET arrangement = ? WHERE id = ?').run(JSON.stringify(arrangement), row.id);
      changed += 1;
    }
    return changed;
  };

  /**
   * Replaces a hymn's details and stanzas. Each stanza keeps its id where it has a counterpart; only the removed ones lose theirs. A new
   * stanza that continues the one before it (the same part: a long verse cut into slides) follows that stanza in every saved lineup
   * arrangement, as a split on air does, so a lineup that sings the song in its own order keeps all of the words.
   */
  const writeSongRows = (id, hymn) => {
    const before = q.stanzaIds.all(id);
    const ids = hymn.ids ?? matchStanzaIds(before, hymn.stanzas);
    const dropped = before.filter((o) => !ids.includes(o.id));
    q.updateHymn.run(hymn.title, hymn.composer, hymn.category, hymn.language, hymn.musicalKey, hymn.songCategory, hymn.primaryCategory, categoriesJson(hymn.categories), ...scaleColumns(hymn.fontScale), hymn.hymnalCode, id);
    q.clearStanzas.run(id);
    const saved = hymn.stanzas.map((s, i) => {
      const result = q.insertStanzaWithId.run(ids[i], id, s.stanzaType, s.lyricsText, i + 1);
      return ids[i] ?? Number(result.lastInsertRowid);
    });
    // An arrangement made from the words as they were no longer fits rewritten words: the song goes back to automatic slides.
    const arrangement = sanitizeSongSlides(q.defaultSlides.get(id)?.json ?? null);
    if (arrangement && arrangement.lyricsHash !== lyricsHash(hymn.stanzas)) q.setDefaultSlides.run(null, id);
    const lineupsChanged = dropped.length ? dropStanzaIdsFromLineups(id, dropped.map((d) => d.id)) : 0;
    let lineupsFollowed = 0;
    hymn.stanzas.forEach((s, i) => {
      if (i > 0 && ids[i] == null && hymn.stanzas[i - 1].stanzaType === s.stanzaType) lineupsFollowed += insertSplitIntoLineups(id, saved[i - 1], saved[i]);
    });
    return { dropped, lineupsChanged, lineupsFollowed };
  };
  const replaceHymn = db.transaction(writeSongRows);
  // The Chord Editor's save: the song, and its saved slide arrangement with the new chords, together or not at all.
  const replaceChords = db.transaction((id, hymn, arrangement) => {
    writeSongRows(id, hymn);
    if (arrangement) q.setDefaultSlides.run(JSON.stringify(arrangement), id);
  });

  const replaceSetlist = db.transaction((setlistId, hymnIds) => {
    q.clearItems.run(setlistId);
    hymnIds.forEach((hymnId, i) => q.insertItem.run(setlistId, hymnId, i + 1));
    return hymnIds.length;
  });

  /**
   * Changes the language and the primary song category of several songs in one transaction. Only the filing columns are written: the words,
   * the key and the saved slide arrangement stay. Returns the ids that changed.
   */
  const retagSongs = db.transaction((changes) => {
    const done = [];
    for (const change of changes) {
      const row = q.hymn.get(Number(change.id));
      if (!row || row.deletedAt) continue;
      const current = withFiling(row);
      const language = change.language ? requireOneOf(change.language, LANGUAGES, 'Language') : current.language;
      const wanted = String(change.songCategory ?? '').trim();
      // The new category goes first; the song stays filed under the others it had.
      const categories = wanted ? resolveSongCategories(db, normalizeCategories([wanted, ...current.categories]), current.categories) : current.categories;
      const songCategory = wanted ? categories[0] : current.songCategory;
      const refiled = songCategory !== current.songCategory;
      if (language === current.language && !refiled) continue;
      const category = refiled ? legacyCategoryFor(current.primaryCategory, songCategory) : current.category;
      q.retag.run(language, songCategory, refiled ? categoriesJson(categories) : row.categoriesJson, category, current.id);
      done.push(current.id);
    }
    return done;
  });

  const requireSetlist = (id) => {
    const setlist = q.setlist.get(id);
    if (!setlist) throw new Error('That setlist no longer exists.');
    return setlist;
  };

  return {
    // For the song import, which writes many songs inside one transaction of its own. Not transactional by itself.
    writeSongRows,

    listHymns(filter = {}) {
      // Matches the title, the composer, and any line of any stanza. The term is escaped so that a typed % or _ is literal.
      const term = String(filter.search ?? '').trim();
      const escaped = term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
      // A filter scope limits the list to that scope's songs and the General ones. General, or no scope, limits nothing.
      const [scopeA = null, scopeB = null] = scopesShownBy(normalizePrimary(filter.primaryCategory)) ?? [];
      return q.list
        .all({
        scopeA,
        scopeB,
        category: CATEGORIES.includes(filter.category) ? filter.category : null,
        language: LANGUAGES.includes(filter.language) ? filter.language : null,
        // Exactly this song category (letter case aside): no prefix, no part of a name. Blank, or nothing, means every category.
        songCategory: String(filter.songCategory ?? '').trim() || null,
        term: term ? `%${escaped}%` : null,
        })
        .map(withFiling);
    },

    getHymn(id) {
      const hymn = q.hymn.get(id);
      if (!hymn) return null;
      // The style is stored as JSON. It is checked on the way out, as it is on the way in.
      const { styleJson, defaultSlidesJson, ...details } = withFiling(hymn);
      // The default slide arrangement as saved. Whether it still fits the words is the reader's check (resolveSongSlides).
      return { ...details, style: parseTextStyle(styleJson), stanzas: q.stanzas.all(id), defaultSlides: sanitizeSongSlides(defaultSlidesJson) };
    },

    /** Parses the pasted lyrics and stores the hymn with its stanzas in one transaction. */
    createHymn(input = {}) {
      // Refused before anything is parsed or written: a hymn needs a song category.
      const requested = requestedCategories(input);
      if (isSongCategoryMissing(requested[0])) throw new Error(SONG_CATEGORY_REQUIRED_EN);
      const hymn = checkedHymnInput(input);
      hymn.categories = resolveSongCategories(db, requested);
      hymn.songCategory = hymn.categories[0];
      hymn.fontScale ??= 1;
      hymn.hymnalCode ??= '';
      hymn.category ??= legacyCategoryFor(hymn.primaryCategory, hymn.songCategory);
      const id = insertHymnWithStanzas(hymn, hymn.stanzas);
      changed(id);
      return { id, warnings: hymn.warnings };
    },

    /**
     * Songs already in the library with this title (letter case, accents and punctuation aside) or this hymnal code, for the Import drawer's
     * warning. Deleted songs do not count. Nothing is written: saving after the warning is the operator's choice, and makes a copy.
     */
    findSongMatches({ title = '', code = '' } = {}) {
      const key = plainKey(title);
      const wanted = String(code).trim().toLowerCase();
      if (!key && !wanted) return [];
      return q.titles
        .all()
        .flatMap((song) => {
          const byTitle = key !== '' && plainKey(song.title) === key;
          const byCode = wanted !== '' && song.hymnalCode.trim().toLowerCase() === wanted;
          return byTitle || byCode ? [{ ...song, by: byTitle ? 'title' : 'code' }] : [];
        })
        .sort((a, b) => Number(b.by === 'title') - Number(a.by === 'title'))
        .slice(0, 10);
    },

    /**
     * Saves a song from Find Lyrics. As `createHymn`, and it holds the import's own rules: a number, a chord line or a cue ("Ref: …") is
     * refused as a title, a song book number typed after the title becomes the song's code, and a song needs words to sing.
     */
    importHymn(input = {}) {
      const { title, code } = cleanSongTitle(input.title);
      const problem = importTitleProblem(title);
      if (problem) throw new Error(problem === 'empty' ? 'Give the song a title.' : `"${title}" looks like a ${problem === 'number' ? 'page number' : problem === 'chord' ? 'chord line' : 'section cue'}, not a title. Type the song's title.`);
      if (!parseLyrics(input.raw).stanzas.some((s) => hasSungWords(s.lyricsText))) throw new Error('This song has no words to sing yet, only chords.');
      return this.createHymn({ ...input, title, hymnalCode: String(input.hymnalCode ?? '').trim() || code });
    },

    /**
     * The Chord Editor's save: `{ musicalKey, stanzas: [{ id, stanzaType, lyricsText }] }`, the song's slides in order. Every slide keeps its
     * id, so lineups and the slide on air still name it; a slide with no id is a new one for the band (an intro, an instrumental). A slide
     * with words can be corrected here but not removed. The title, filing and every other detail are written back as they are.
     *
     * A saved slide arrangement (Go Live's own cuts, sizes and backgrounds) stays when no word changed, with the new chords put into it.
     */
    saveChords(id, input = {}) {
      const row = q.hymn.get(id);
      if (!row) throw new Error('That hymn no longer exists.');
      if (row.deletedAt) throw new Error('That hymn was deleted. Undo the delete to change it.');
      const current = withFiling(row);
      const before = q.stanzas.all(id);
      const known = new Map(before.map((s) => [s.id, s]));
      const stanzas = [];
      for (const slide of Array.isArray(input.stanzas) ? input.stanzas : []) {
        const own = slide?.id == null ? null : known.get(Number(slide.id));
        if (slide?.id != null && !own) throw new Error('The song was changed somewhere else. Close the Chord Editor and open it again.');
        if (own) known.delete(own.id);
        const typed = String(slide.lyricsText ?? '');
        // An untouched slide is written back exactly as it was.
        const lyricsText = own && typed === own.lyricsText ? typed : normalizeChordText(typed);
        const stanzaType = own ? own.stanzaType : String(slide.stanzaType ?? '').trim();
        if (own && hasSungWords(own.lyricsText) && !hasSungWords(lyricsText)) throw new Error(`${stanzaType} has no words left. To remove a slide, use Edit Song.`);
        if (!lyricsText) continue;
        if (!own && !sectionHeader(`[${stanzaType}]`)?.kind) throw new Error('A new slide needs a section, such as Intro or Instrumental.');
        const tag = typed === own?.lyricsText ? null : lyricsText.split('\n').find((line) => sectionHeader(line));
        if (tag) throw new Error(`"${tag.trim()}" on a line of its own starts a new section. Take it out of ${stanzaType}, or add a slide for it.`);
        stanzas.push({ id: own?.id ?? null, stanzaType, lyricsText });
      }
      const lost = [...known.values()].find((s) => hasSungWords(s.lyricsText));
      if (lost) throw new Error(`${lost.stanzaType} is missing. To remove a slide with words, use Edit Song.`);
      if (!stanzas.some((s) => hasSungWords(s.lyricsText)) && before.some((s) => hasSungWords(s.lyricsText))) throw new Error('The song has no words left.');
      if (stanzas.length === 0) throw new Error('Add at least one slide.');
      if (stanzas.length > MAX_STANZAS) throw new Error(`A hymn can have at most ${MAX_STANZAS} stanzas.`);

      const words = (list) => JSON.stringify(list.filter((s) => hasSungWords(s.lyricsText)).map((s) => [s.stanzaType, stripChords(s.lyricsText).replace(/[ \t]+/g, ' ').trim()]));
      const saved = sanitizeSongSlides(row.defaultSlidesJson);
      const kept = saved && saved.lyricsHash === lyricsHash(before) && words(before) === words(stanzas) ? songSlidesFor(stanzas, rechordSongSlides(saved.slides, stanzas)) : null;
      replaceChords(
        id,
        {
          ...current,
          musicalKey: input.musicalKey == null ? current.musicalKey : String(input.musicalKey).trim().slice(0, MAX_KEY),
          stanzas: stanzas.map(({ stanzaType, lyricsText }) => ({ stanzaType, lyricsText })),
          ids: stanzas.map((s) => s.id),
        },
        kept,
      );
      changed(id);
      return { id, stanzaCount: stanzas.length };
    },

    /**
     * Saves several songs, each as `createHymn` would. Each is saved on its own, so one that is refused does not stop the rest. Resolves to
     * one result per input, in order: `{ id, title }` when it was saved, or `{ error }` with the reason it was not.
     */
    createHymns(inputs = []) {
      if (!Array.isArray(inputs)) throw new Error('No songs were given.');
      return inputs.map((input) => {
        try {
          const { id } = this.createHymn(input);
          return { id, title: String(input?.title ?? '').trim() };
        } catch (err) {
          return { error: err instanceof Error ? err.message : String(err) };
        }
      });
    },

    /**
     * Updates the hymn's details and replaces its stanzas with a fresh parse of `raw`. `wordsOnly` is for editLyrics, which sends the song's own
     * details back unchanged; the IPC handler never passes it, so the song form always needs a song category.
     */
    editHymn(id, input = {}, { wordsOnly = false, stanzaIds = null } = {}) {
      // Refused before anything is written: saving an existing hymn needs a song category too. Hymns already saved without one are
      // left as they are until they are next saved in the song form. A change to the words alone keeps the song's filing, whatever it is.
      const row = q.hymn.get(id);
      const current = row ? withFiling(row) : null;
      // A caller that names no list (an older form) keeps the song's other categories behind the primary one it sends.
      const requested = Array.isArray(input.categories)
        ? requestedCategories(input)
        : normalizeCategories([String(input.songCategory ?? '').trim(), ...(current?.categories.slice(1) ?? [])]);
      if (!wordsOnly && isSongCategoryMissing(requested[0])) throw new Error(SONG_CATEGORY_REQUIRED_EN);
      if (!current) throw new Error('That hymn no longer exists.');
      if (current.deletedAt) throw new Error('That hymn was deleted. Undo the delete to change it.');
      const hymn = checkedHymnInput(input);
      // Names the song already carries stay allowed even after they leave the category list, so editing other details never fails.
      hymn.categories = resolveSongCategories(db, requested, current.categories);
      hymn.songCategory = hymn.categories[0] ?? '';
      hymn.fontScale ??= current.fontScale;
      hymn.hymnalCode ??= current.hymnalCode;
      // Untouched scope and song category keep the slot the song has, so an edit to the lyrics never changes where the lineup finds it. A change
      // to either follows the new pair.
      const sameFiling = current.primaryCategory === hymn.primaryCategory && current.songCategory.toLowerCase() === hymn.songCategory.toLowerCase();
      hymn.category ??= sameFiling ? current.category : legacyCategoryFor(hymn.primaryCategory, hymn.songCategory);
      // A caller that knows which stanza each new one came from says so, in place of matching them by their words.
      if (stanzaIds?.length === hymn.stanzas.length) hymn.ids = stanzaIds;
      const { dropped, lineupsChanged, lineupsFollowed } = replaceHymn(id, hymn);
      // Each removed stanza is reported, so the operator knows its place in a lineup arrangement was taken out.
      const removed = dropped.map((d) => `${d.stanzaType} (stanza ${d.position}) was removed by this edit, and taken out of ${lineupsChanged} saved lineup arrangement${lineupsChanged === 1 ? '' : 's'}.`);
      changed(id);
      // lineupsFollowed: how many saved lineups gained a new continuation stanza, for the stanza split to report.
      return { id, warnings: [...hymn.warnings, ...removed], lineupsFollowed };
    },

    /**
     * Replaces only the song's words with a fresh parse of `raw`: the live editor's save (Edit slide on air, Add slide) and the stanza split.
     * The title, composer, key, scope and song category are written back as they are stored, so the song keeps its filing and its Mass slot.
     * A song saved before a song category was required keeps having none: the words can change on air without anyone choosing one.
     */
    editLyrics(id, raw, { stanzaIds = null } = {}) {
      const hymn = this.getHymn(id);
      if (!hymn) throw new Error('That hymn no longer exists.');
      if (hymn.deletedAt) throw new Error('That hymn was deleted. Undo the delete to change it.');
      return this.editHymn(
        id,
        {
          title: hymn.title,
          composer: hymn.composer,
          language: hymn.language,
          musicalKey: hymn.musicalKey,
          songCategory: hymn.songCategory,
          categories: hymn.categories,
          fontScale: hymn.fontScale,
          primaryCategory: hymn.primaryCategory,
          raw,
        },
        { wordsOnly: true, stanzaIds },
      );
    },

    /**
     * Splits one stanza into two that follow each other, both under the stanza's own label, for a stanza too long for one slide. The song keeps
     * its details, filing and Mass slot. The first half keeps the stanza's id, so a lineup or a slide on screen that points at it stays put, and
     * every saved lineup that sings the song in its own order gets the second half straight after the first.
     */
    splitStanza(id, index, parts) {
      const hymn = this.getHymn(id);
      if (!hymn || hymn.deletedAt) throw new Error('That hymn no longer exists.');
      const at = Number(index);
      const stanza = Number.isInteger(at) ? hymn.stanzas[at] : undefined;
      if (!stanza) throw new Error('That stanza is not in the song any more.');
      const [first, second] = (Array.isArray(parts) ? parts : []).map((part) => String(part ?? '').trim());
      if (!first || !second) throw new Error('Both halves of a split stanza need words.');
      const stanzas = [
        ...hymn.stanzas.slice(0, at),
        { stanzaType: stanza.stanzaType, lyricsText: first },
        { stanzaType: stanza.stanzaType, lyricsText: second },
        ...hymn.stanzas.slice(at + 1),
      ];
      const { lineupsFollowed, ...result } = this.editLyrics(id, toTaggedLyrics(stanzas));
      const saved = q.stanzas.all(id);
      const firstId = saved[at]?.id ?? null;
      const secondId = saved[at + 1]?.id ?? null;
      // The edit itself put the second half after the first in the saved lineups: it is a new stanza of the same part.
      const lineupsChanged = firstId === stanza.id && secondId !== null ? lineupsFollowed : 0;
      return { ...result, firstId, secondId, lineupsChanged };
    },

    /**
     * Saves the song's default slide arrangement: `slides` exactly as an operator left them on air, stamped with the hash of the song's words as
     * stored now, so the arrangement is dropped once those words are rewritten. Null (or an empty list) clears it, and the song is paged
     * automatically again (Reset Default Layout). The song's words, details and filing are not touched. Resolves to the arrangement saved, or
     * null when it was cleared.
     */
    saveDefaultSlides(id, slides) {
      const row = q.hymn.get(id);
      if (!row) throw new Error('That hymn no longer exists.');
      if (row.deletedAt) throw new Error('That hymn was deleted. Undo the delete to change it.');
      const list = Array.isArray(slides) ? slides : Array.isArray(slides?.slides) ? slides.slides : null;
      const arrangement = list?.length ? songSlidesFor(q.stanzas.all(id), list) : null;
      if (list?.length && !arrangement) throw new Error('A song slide needs some words.');
      q.setDefaultSlides.run(arrangement ? JSON.stringify(arrangement) : null, id);
      notifyLyrics(id);
      return arrangement;
    },

    /** Saves how this song is set on the projector. Null returns it to the default look. */
    setStyle(id, style) {
      if (!q.hymn.get(id)) throw new Error('That hymn no longer exists.');
      const checked = sanitizeTextStyle(style);
      q.setStyle.run(checked ? JSON.stringify(checked) : null, id);
      notifyLyrics(id);
      return checked;
    },

    /**
     * Deletes a hymn in the library. Nothing is removed: the row, its lyrics and its id stay, marked with the time it was deleted, so
     * it can be undone for RECYCLE_DAYS. The song list is sent after the delete is committed.
     */
    deleteHymn(id, now = new Date()) {
      const deleted = q.softDelete.run(now.toISOString(), id).changes > 0;
      if (deleted) changed(id);
      return deleted;
    },

    /** Hymns deleted within the last RECYCLE_DAYS, newest first, with the time each was deleted. */
    listDeletedHymns(now = new Date()) {
      return q.deletedList.all(cutoffIso(now));
    },

    /** Puts a deleted hymn back. Same row and same id, so plans and setlists that point at it are whole again. */
    undoDeleteHymn(id) {
      const restored = q.undoDelete.run(id).changes > 0;
      if (restored) changed(id);
      return restored;
    },

    /** Every song in the library with its words, for the cleanup tool to read in one go. */
    hymnalAudit() {
      const words = new Map();
      for (const { hymnId, lyricsText } of q.auditStanzas.all()) words.set(hymnId, [...(words.get(hymnId) ?? []), lyricsText]);
      const uses = new Map();
      const count = (id) => uses.set(Number(id), (uses.get(Number(id)) ?? 0) + 1);
      for (const { hymn_id: id } of db.prepare('SELECT hymn_id FROM setlist_items').all()) count(id);
      try {
        for (const { source_id: id } of db.prepare("SELECT source_id FROM mass_plan_items WHERE source_module = 'lyrics'").all()) count(id);
      } catch {
        // A database without the plan tables has no plan rows to count.
      }
      return q.auditSongs.all().map(({ categoriesJson: json, songCategory, ...song }) => ({
        ...song,
        categories: categoriesOf(songCategory, json),
        stanzaCount: words.get(song.id)?.length ?? 0,
        useCount: uses.get(song.id) ?? 0,
        text: (words.get(song.id) ?? []).join('\n'),
      }));
    },

    /** Batch language and category change: `[{ id, language?, songCategory? }]`. All or nothing. Returns how many songs changed. */
    updateHymnTags(changes) {
      const done = retagSongs(Array.isArray(changes) ? changes : []);
      done.forEach((id) => notifyLyrics(id));
      if (done.length) {
        try {
          onHymnChanged();
        } catch {
          // The save is already done; the timer sends the song list later.
        }
      }
      return done.length;
    },

    /**
     * Strip Chord Lines: takes chord lines and bracketed chords out of the stored words of each song in `ids`. A stanza of nothing but chords
     * goes. A song with nothing else, or one that cannot be saved, is left as it is and counted as skipped.
     */
    stripSongChords(ids) {
      let done = 0;
      let skipped = 0;
      for (const id of Array.isArray(ids) ? ids.map(Number) : []) {
        const hymn = this.getHymn(id);
        if (!hymn || hymn.deletedAt || !hymn.stanzas.some((s) => hasChords(s.lyricsText))) continue;
        const stanzas = hymn.stanzas.map((s) => ({ id: s.id, stanzaType: s.stanzaType, lyricsText: stripChords(s.lyricsText) })).filter((s) => s.lyricsText.trim());
        try {
          if (!stanzas.length) throw new Error('Nothing but chords.');
          // Each stanza keeps its own id, so a lineup's order still names the same verses after a chord-only stanza goes.
          this.editLyrics(id, toTaggedLyrics(stanzas), { stanzaIds: stanzas.map((s) => s.id) });
          done += 1;
        } catch {
          skipped += 1;
        }
      }
      return { changed: done, skipped };
    },

    listSetlists() {
      return q.setlists.all();
    },

    createSetlist(input = {}) {
      const name = String(input.name ?? '').trim();
      if (!name || name.length > MAX_SETLIST_NAME) throw new Error(`Setlist name must be 1 to ${MAX_SETLIST_NAME} characters.`);
      const date = String(input.date ?? '');
      if (!DATE.test(date)) throw new Error('Date must be in the form YYYY-MM-DD.');
      const { lastInsertRowid } = q.insertSetlist.run(name, date);
      return { id: Number(lastInsertRowid), name, date };
    },

    deleteSetlist(id) {
      return q.deleteSetlist.run(id).changes > 0;
    },

    listSongCategories() {
      return songCategories.listSongCategories();
    },

    createSongCategory(input = {}) {
      return songCategories.createSongCategory(input);
    },

    renameSongCategory(id, input = {}) {
      return songCategories.renameSongCategory(id, input);
    },

    deleteSongCategory(id) {
      return songCategories.deleteSongCategory(id);
    },

    getSetlist(id) {
      requireSetlist(id);
      // A hymn deleted since it was added is kept in the setlist and marked deleted, so the planner can undo the delete.
      return q.entries.all(id).map((e) => ({ ...e, deleted: Boolean(e.deleted) }));
    },

    /** Replaces the setlist's order. Hymns may appear more than once (e.g. a repeated Gloria). */
    saveSetlist(id, hymnIds) {
      requireSetlist(id);
      const ids = (Array.isArray(hymnIds) ? hymnIds : []).map(Number);
      return replaceSetlist(id, ids);
    },
  };
}

/** Registers the `lyrics:*` IPC channels. Called once from the main process. */
export function setupLyrics(db, options = {}) {
  const service = createLyricsService(db, options);
  const handle = (channel, fn) => ipcMain.handle(`lyrics:${channel}`, (_event, ...args) => fn(...args));

  handle('listHymns', (filter) => service.listHymns(filter));
  handle('getHymn', (id) => service.getHymn(Number(id)));
  handle('createHymn', (input) => service.createHymn(input));
  handle('createHymns', (inputs) => service.createHymns(inputs));
  handle('findSongMatches', (input) => service.findSongMatches(input ?? {}));
  handle('importHymn', (input) => service.importHymn(input ?? {}));
  handle('saveChords', (id, input) => service.saveChords(Number(id), input ?? {}));
  handle('deleteHymn', (id) => service.deleteHymn(Number(id)));
  handle('listDeletedHymns', () => service.listDeletedHymns());
  handle('undoDeleteHymn', (id) => service.undoDeleteHymn(Number(id)));
  handle('editHymn', (id, input) => service.editHymn(Number(id), input));
  handle('editLyrics', (id, raw) => service.editLyrics(Number(id), String(raw ?? '')));
  handle('splitStanza', (id, index, parts) => service.splitStanza(Number(id), Number(index), parts));
  handle('setStyle', (id, style) => service.setStyle(Number(id), style));
  handle('saveDefaultSlides', (id, slides) => service.saveDefaultSlides(Number(id), slides ?? null));
  handle('hymnalAudit', () => service.hymnalAudit());
  handle('updateHymnTags', (changes) => service.updateHymnTags(changes));
  handle('stripSongChords', (ids) => service.stripSongChords(ids));
  handle('listSetlists', () => service.listSetlists());
  handle('createSetlist', (input) => service.createSetlist(input));
  handle('deleteSetlist', (id) => service.deleteSetlist(Number(id)));
  handle('getSetlist', (id) => service.getSetlist(Number(id)));
  handle('listSongCategories', () => service.listSongCategories());
  handle('createSongCategory', (input) => service.createSongCategory(input));
  handle('renameSongCategory', (id, input) => service.renameSongCategory(Number(id), input));
  handle('deleteSongCategory', (id) => service.deleteSongCategory(Number(id)));
  handle('saveSetlist', (id, hymnIds) => service.saveSetlist(Number(id), hymnIds));
  return service;
}
