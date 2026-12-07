// Song Lyrics export and import: reads the library into a song file, and brings a file in as one transaction that adds new songs and
// updates existing ones in place. The matching rules are in shared/song-bundle.js. No schema change: it uses the record IDs and the
// title-match memory (transfer_song_aliases) that the library transfer already keeps.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { BrowserWindow, app, dialog, ipcMain } from 'electron';
import { createLyricsService } from './lyrics.js';
import { IMPORT_MODES, SONG_BUNDLE_FORMAT, SONG_BUNDLE_VERSION, mergedSong, parseSongBundle, planSongImport, songBundleName, toBundleSong } from '../shared/song-bundle.js';
import { categoriesOf, clampFontScale } from '../shared/song-filing.js';
import { sanitizeSongSlides } from '../shared/song-slides.js';
import { legacyCategoryFor, scopeForLegacy } from '../shared/song-taxonomy.js';
import { parseTextStyle } from '../shared/text-style.js';

const MAX_FILE_BYTES = 32 * 1024 * 1024;

/** Every song in the library with everything a file carries, deleted ones marked. */
function readSongs(db) {
  const grouped = (sql, value) => {
    const map = new Map();
    for (const row of db.prepare(sql).all()) {
      if (!map.has(row.hymnId)) map.set(row.hymnId, []);
      map.get(row.hymnId).push(value(row));
    }
    return map;
  };
  const lyrics = grouped(
    'SELECT hymn_id AS hymnId, stanza_type AS stanzaType, lyrics_text AS lyricsText FROM hymn_stanzas ORDER BY hymn_id, display_order, id',
    ({ stanzaType, lyricsText }) => ({ stanzaType, lyricsText }),
  );
  const tags = grouped('SELECT hymn_id AS hymnId, segment_key AS segmentKey FROM pw_hymn_tags ORDER BY hymn_id, segment_key', (r) => r.segmentKey);
  return db
    .prepare(
      `SELECT id AS hymnId, uuid, title, composer, language, category AS massSlot, musical_key AS key, hymnal_code AS hymnalCode,
              song_category AS songCategory, categories_json AS categoriesJson, primary_category AS scope,
              COALESCE(font_scale_wide, font_scale) AS fontScale, style, default_slides_json AS slides, updated_at AS updatedAt,
              deleted_at IS NOT NULL AS deleted
       FROM hymns ORDER BY title COLLATE NOCASE, id`,
    )
    .all()
    .map(({ songCategory, categoriesJson, fontScale, style, slides, deleted, ...row }) => ({
      ...row,
      deleted: Boolean(deleted),
      categories: categoriesOf(songCategory, categoriesJson),
      fontScale: clampFontScale(fontScale),
      style: parseTextStyle(style),
      defaultSlides: sanitizeSongSlides(slides),
      lyrics: lyrics.get(row.hymnId) ?? [],
      tags: tags.get(row.hymnId) ?? [],
    }));
}

/** The contents of a song file: the songs in `ids`, or every song when `ids` is null. Deleted songs are never exported. */
export function collectSongBundle(db, { ids = null, exportedAt = new Date().toISOString() } = {}) {
  const wanted = ids ? new Set(ids.map(Number)) : null;
  const songs = readSongs(db).filter((s) => !s.deleted && (!wanted || wanted.has(s.hymnId)));
  return { format: SONG_BUNDLE_FORMAT, version: SONG_BUNDLE_VERSION, exportedAt, songs: songs.map(toBundleSong) };
}

const readPlan = (db, records) =>
  planSongImport(
    readSongs(db),
    records,
    new Map(db.prepare('SELECT imported_uuid AS importedUuid, hymn_id AS hymnId FROM transfer_song_aliases').all().map((a) => [a.importedUuid, a.hymnId])),
  );

const categoryList = (db) => new Map(db.prepare('SELECT name FROM song_categories').all().map((r) => [r.name.toLowerCase(), r.name]));

/** What importing `bundle` (from parseSongBundle) would do. Reads only. */
export function previewSongImport(db, bundle) {
  const { entries, duplicates } = readPlan(db, bundle.songs);
  const of = (status) => entries.filter((e) => e.status === status);
  const known = categoryList(db);
  const newCategories = new Map();
  for (const { record, status } of entries) {
    if (status === 'unchanged') continue;
    for (const name of record.categories) if (!known.has(name.toLowerCase())) newCategories.set(name.toLowerCase(), name);
  }
  // Changed here after the file's copy was: updating would replace the later work, so the operator is told which songs.
  const newerHere = of('update').filter((e) => e.record.updatedAt && Date.parse(e.local.updatedAt) > Date.parse(e.record.updatedAt));
  return {
    added: of('new').length,
    updated: of('update').length,
    unchanged: of('unchanged').length,
    restored: of('new').filter((e) => e.local).length,
    invalid: bundle.invalid,
    duplicates,
    newerHere: newerHere.map((e) => e.local.title),
    newCategories: [...newCategories.values()],
  };
}

/**
 * Imports `bundle` in one transaction: all of it or none of it. `mode` 'upsert' adds new songs and updates existing ones; 'addOnly' adds
 * new songs and leaves existing ones alone. An update keeps the song's row, its ID and its stanza ids, so plans, setlists and lineups that
 * use it stay whole. Returns the counts and the ids of the songs written.
 */
export function applySongImport(db, bundle, { mode = 'upsert' } = {}) {
  if (!IMPORT_MODES.includes(mode)) throw new Error('Choose how to import the songs.');
  const lyrics = createLyricsService(db);
  const result = { added: 0, updated: 0, unchanged: 0, kept: 0, changedIds: [] };

  const work = db.transaction(() => {
    const known = categoryList(db);
    const addCategory = db.prepare('INSERT INTO song_categories (name, position) SELECT ?, COALESCE(MAX(position), 0) + 1 FROM song_categories');
    // A category the file names and this laptop lacks is added to the list; a known one is spelled as the list spells it.
    const listed = (name) => {
      const key = name.toLowerCase();
      if (!known.has(key)) {
        addCategory.run(name);
        known.set(key, name);
      }
      return known.get(key);
    };
    const insert = db.prepare("INSERT INTO hymns (title, composer, category, language, uuid, updated_at) VALUES (?, '', 'General', ?, ?, ?)");
    const idTaken = db.prepare('SELECT 1 FROM hymns WHERE uuid = ?');
    const alias = db.prepare('INSERT OR REPLACE INTO transfer_song_aliases (imported_uuid, hymn_id) VALUES (?, ?)');
    const restore = db.prepare('UPDATE hymns SET deleted_at = NULL WHERE id = ?');
    const extras = db.prepare('UPDATE hymns SET style = ?, default_slides_json = ? WHERE id = ?');
    const clearTags = db.prepare('DELETE FROM pw_hymn_tags WHERE hymn_id = ?');
    const addTag = db.prepare('INSERT OR IGNORE INTO pw_hymn_tags (hymn_id, segment_key) VALUES (?, ?)');
    const stamp = db.prepare('UPDATE hymns SET updated_at = ? WHERE id = ?');

    // Planned inside the transaction, so it acts on the library as it is now and not as it was when the preview was shown.
    for (const { record, local, status, viaTitle } of readPlan(db, bundle.songs).entries) {
      // A song matched by its title remembers the file's ID, so the next import finds it by ID even if it was renamed meanwhile.
      if (viaTitle && record.id && record.id !== local.uuid) alias.run(record.id, local.hymnId);
      if (status === 'unchanged') {
        result.unchanged += 1;
        continue;
      }
      if (status === 'update' && mode === 'addOnly') {
        result.kept += 1;
        continue;
      }
      const song = mergedSong(local, record);
      const categories = song.categories.map(listed);
      const scope = song.scope ?? scopeForLegacy(song.massSlot ?? 'General', categories[0] ?? '');
      const updatedAt = record.updatedAt ?? new Date().toISOString();
      let id = local?.hymnId;
      if (id === undefined) {
        const uuid = record.id && !idTaken.get(record.id) ? record.id : crypto.randomUUID();
        id = Number(insert.run(song.title, song.language, uuid, updatedAt).lastInsertRowid);
      } else if (local.deleted) {
        restore.run(id);
      }
      lyrics.writeSongRows(id, {
        title: song.title,
        composer: song.composer,
        category: song.massSlot ?? legacyCategoryFor(scope, categories[0] ?? ''),
        language: song.language,
        musicalKey: song.key,
        songCategory: categories[0] ?? '',
        primaryCategory: scope,
        categories,
        fontScale: song.fontScale,
        hymnalCode: song.hymnalCode,
        stanzas: song.lyrics,
      });
      extras.run(song.style ? JSON.stringify(song.style) : null, song.defaultSlides ? JSON.stringify(song.defaultSlides) : null, id);
      clearTags.run(id);
      for (const tag of song.tags) addTag.run(id, tag);
      // Last, so the song carries the file's date rather than the moment of the import.
      stamp.run(updatedAt, id);
      result[status === 'new' ? 'added' : 'updated'] += 1;
      result.changedIds.push(id);
    }
  });

  try {
    if (typeof work.immediate === 'function') work.immediate();
    else work();
  } catch (err) {
    throw new Error(`The import failed, so nothing was changed. ${err.message}`);
  }
  return result;
}

/** Registers the song export and import channels. Called once from the main process. */
export function setupSongBundle(db, { onHymnChanged = () => {}, onLyricsChanged = () => {} } = {}) {
  // The file read for the preview waits here for the operator's answer, so the page never handles the songs themselves.
  let pending = null;
  const windowOf = (event) => BrowserWindow.fromWebContents(event.sender);
  const filters = [{ name: 'APCCMMA songs', extensions: ['json'] }];

  ipcMain.handle('lyrics:exportSongs', async (event, ids) => {
    const bundle = collectSongBundle(db, { ids: Array.isArray(ids) ? ids : null });
    if (!bundle.songs.length) throw new Error('There are no songs to export.');
    const picked = await dialog.showSaveDialog(windowOf(event), {
      defaultPath: path.join(app.getPath('documents'), songBundleName()),
      filters,
    });
    if (picked.canceled || !picked.filePath) return null;
    fs.writeFileSync(picked.filePath, `${JSON.stringify(bundle, null, 2)}\n`, 'utf8');
    return { count: bundle.songs.length, file: path.basename(picked.filePath) };
  });

  ipcMain.handle('lyrics:importSongsPreview', async (event) => {
    const picked = await dialog.showOpenDialog(windowOf(event), { properties: ['openFile'], filters });
    if (picked.canceled || !picked.filePaths[0]) return null;
    const file = picked.filePaths[0];
    if (fs.statSync(file).size > MAX_FILE_BYTES) throw new Error('This file is too large to be a song file. Nothing was imported.');
    const bundle = parseSongBundle(fs.readFileSync(file, 'utf8'));
    pending = { token: crypto.randomUUID(), bundle };
    return { token: pending.token, file: path.basename(file), ...previewSongImport(db, bundle) };
  });

  ipcMain.handle('lyrics:importSongsApply', (_event, token, mode) => {
    if (!pending || pending.token !== token) throw new Error('Choose the song file again.');
    const { changedIds, ...counts } = applySongImport(db, pending.bundle, { mode });
    pending = null;
    changedIds.forEach((id) => onLyricsChanged(id));
    if (changedIds.length) onHymnChanged();
    return counts;
  });

  ipcMain.handle('lyrics:importSongsCancel', (_event, token) => {
    if (pending?.token === token) pending = null;
  });
}
