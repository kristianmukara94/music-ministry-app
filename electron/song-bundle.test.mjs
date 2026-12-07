// Song Lyrics export and import between two laptops (two databases): songs are added once, updated in place, and never duplicated.
// The words here are placeholders. Run with: node --test electron/song-bundle.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

register(new URL('./test-support/electron-hook.mjs', import.meta.url));
const { HYMN_DELETE_MIGRATIONS, HYMN_FILING_MIGRATIONS, HYMN_FONT_SCALE_MIGRATIONS, HYMN_DEFAULT_SLIDES_MIGRATIONS, HYMN_CODE_MIGRATIONS, LYRICS_MIGRATIONS, LYRICS_STYLE_MIGRATIONS, createLyricsService } = await import('./lyrics.js');
const { MASS_PLAN_MIGRATIONS, PLAN_BIBLE_MIGRATIONS, PLAN_COMMUNION_MIGRATIONS, PLAN_CUSTOM_MIGRATIONS, PLAN_LANGUAGE_MIGRATIONS, PLAN_NOTES_MIGRATIONS } = await import('./mass-plans.js');
const { PW_MIGRATIONS } = await import('./pw-sessions.js');
const { SONG_CATEGORY_MIGRATIONS, SONG_CATEGORY_MODE_MIGRATIONS, SONG_SCOPE_MIGRATIONS, createSongCategoryService } = await import('./song-categories.js');
const { TRANSFER_MIGRATIONS } = await import('./transfer.js');
const { PLAN_SYNC_MIGRATIONS } = await import('./plan-sync-schema.js');
const { applySongImport, collectSongBundle, previewSongImport } = await import('./song-bundle.js');
const { parseSongBundle, songBundleName } = await import('../shared/song-bundle.js');

function laptop() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.transaction = (work) => (...args) => {
    db.exec('BEGIN');
    try {
      const result = work(...args);
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };
  for (const sqlText of [...LYRICS_MIGRATIONS, ...LYRICS_STYLE_MIGRATIONS, ...HYMN_DELETE_MIGRATIONS, ...HYMN_FILING_MIGRATIONS, ...HYMN_FONT_SCALE_MIGRATIONS, ...HYMN_DEFAULT_SLIDES_MIGRATIONS, ...HYMN_CODE_MIGRATIONS, ...MASS_PLAN_MIGRATIONS, ...PLAN_LANGUAGE_MIGRATIONS, ...PLAN_BIBLE_MIGRATIONS,
    ...PLAN_CUSTOM_MIGRATIONS, ...PLAN_NOTES_MIGRATIONS, ...PW_MIGRATIONS, ...PLAN_COMMUNION_MIGRATIONS, ...SONG_CATEGORY_MIGRATIONS, ...SONG_SCOPE_MIGRATIONS, ...SONG_CATEGORY_MODE_MIGRATIONS, ...TRANSFER_MIGRATIONS, ...PLAN_SYNC_MIGRATIONS]) {
    db.exec(sqlText);
  }
  createSongCategoryService(db).createSongCategory({ name: 'Praise' });
  return { db, songs: createLyricsService(db) };
}

const song = (title, extra = {}) => ({ title, language: 'EN', songCategory: 'Praise', raw: `[V1]\nfirst line of ${title}\n\n[C]\n[G]chorus line`, ...extra });
/** The file as it reaches the other laptop: written to text and read back. */
const fileFrom = (pc, options) => parseSongBundle(JSON.stringify(collectSongBundle(pc.db, options)));
const counts = ({ added, updated, unchanged }) => ({ added, updated, unchanged });
const titles = (pc) => pc.db.prepare('SELECT title FROM hymns WHERE deleted_at IS NULL ORDER BY title').all().map((r) => r.title);
const rowCount = (pc) => pc.db.prepare('SELECT COUNT(*) AS n FROM hymns').get().n;

function pair() {
  const a = laptop();
  const b = laptop();
  const ids = ['Alpha', 'Beta', 'Gamma'].map((t) => a.songs.createHymn(song(t)).id);
  return { a, b, ids };
}

test('a file from one laptop adds its songs to another, with their details', () => {
  const { a, b, ids } = pair();
  createSongCategoryService(a.db).createSongCategory({ name: 'Only on A' });
  a.songs.editHymn(ids[0], song('Alpha', { musicalKey: 'F#m', composer: 'Someone', hymnalCode: '#42', categories: ['Praise', 'Only on A'], fontScale: 2 }));

  const result = applySongImport(b.db, fileFrom(a));
  assert.deepEqual(counts(result), { added: 3, updated: 0, unchanged: 0 });
  assert.deepEqual(titles(b), ['Alpha', 'Beta', 'Gamma']);
  const alpha = b.songs.getHymn(b.songs.listHymns({ search: 'Alpha' })[0].id);
  assert.equal(alpha.musicalKey, 'F#m');
  assert.equal(alpha.composer, 'Someone');
  assert.equal(alpha.hymnalCode, '#42');
  assert.equal(alpha.fontScale, 2);
  assert.deepEqual(alpha.categories, ['Praise', 'Only on A']);
  assert.deepEqual(alpha.stanzas.map((s) => s.lyricsText), ['first line of Alpha', '[G]chorus line']);
  assert.ok(createSongCategoryService(b.db).listSongCategories().some((c) => c.name === 'Only on A'));
});

test('importing the same file again changes nothing', () => {
  const { a, b } = pair();
  const file = fileFrom(a);
  applySongImport(b.db, file);
  assert.deepEqual(counts(applySongImport(b.db, file)), { added: 0, updated: 0, unchanged: 3 });
  assert.equal(rowCount(b), 3);
  // And onto the laptop it came from.
  assert.deepEqual(counts(applySongImport(a.db, file)), { added: 0, updated: 0, unchanged: 3 });
});

test('a song edited on laptop A updates the same row on laptop B, keeping its stanza ids', () => {
  const { a, b, ids } = pair();
  createSongCategoryService(a.db).createSongCategory({ name: 'Marian' });
  applySongImport(b.db, fileFrom(a));
  const before = b.songs.getHymn(b.songs.listHymns({ search: 'Beta' })[0].id);

  a.songs.editHymn(ids[1], song('Beta', { songCategory: 'Marian', raw: '[V1]\nrewritten words\n\n[C]\n[A]chorus line' }));
  const file = fileFrom(a);
  assert.deepEqual(counts(previewSongImport(b.db, file)), { added: 0, updated: 1, unchanged: 2 });
  assert.deepEqual(counts(applySongImport(b.db, file)), { added: 0, updated: 1, unchanged: 2 });

  const after = b.songs.getHymn(before.id);
  assert.equal(after.songCategory, 'Marian');
  assert.deepEqual(after.stanzas.map((s) => s.lyricsText), ['rewritten words', '[A]chorus line']);
  assert.deepEqual(after.stanzas.map((s) => s.id), before.stanzas.map((s) => s.id));
  assert.equal(rowCount(b), 3);
  assert.deepEqual(counts(applySongImport(b.db, file)), { added: 0, updated: 0, unchanged: 3 });
});

test('a new song and a changed song come in together', () => {
  const { a, b, ids } = pair();
  applySongImport(b.db, fileFrom(a));
  a.songs.editHymn(ids[0], song('Alpha', { musicalKey: 'D' }));
  a.songs.createHymn(song('Delta'));
  assert.deepEqual(counts(applySongImport(b.db, fileFrom(a))), { added: 1, updated: 1, unchanged: 2 });
  assert.deepEqual(titles(b), ['Alpha', 'Beta', 'Delta', 'Gamma']);
});

test('songs made separately on each laptop are matched by title, not by row number', () => {
  const a = laptop();
  const b = laptop();
  a.songs.createHymn(song('Holy  Ground'));
  a.songs.createHymn(song('Alpha'));
  // On B, row 1 is a different song, and Holy Ground is row 2 with other spacing and capitals.
  b.songs.createHymn(song('Something Else'));
  const local = b.songs.createHymn(song('holy ground', { raw: 'older words' })).id;

  assert.deepEqual(counts(applySongImport(b.db, fileFrom(a))), { added: 1, updated: 1, unchanged: 0 });
  assert.deepEqual(titles(b), ['Alpha', 'Holy  Ground', 'Something Else']);
  assert.equal(b.songs.getHymn(local).stanzas[0].lyricsText, 'first line of Holy  Ground');
  assert.equal(b.songs.getHymn(1).title, 'Something Else');

  // The match is remembered: a rename on A still reaches the same row.
  const holy = a.songs.listHymns({ search: 'Holy' })[0].id;
  a.songs.editHymn(holy, song('Holy Ground (new setting)'));
  assert.deepEqual(counts(applySongImport(b.db, fileFrom(a))), { added: 0, updated: 1, unchanged: 1 });
  assert.equal(b.songs.getHymn(local).title, 'Holy Ground (new setting)');
});

test('the same title in two languages is two songs; a file with no language matches by title', () => {
  const a = laptop();
  const b = laptop();
  b.songs.createHymn(song('Gloria'));
  a.songs.createHymn(song('Gloria', { language: 'TL' }));
  assert.deepEqual(counts(applySongImport(b.db, fileFrom(a))), { added: 1, updated: 0, unchanged: 0 });

  const noLanguage = parseSongBundle(JSON.stringify({ format: 'apccmma-songs', version: 1, songs: [{ title: ' gloria ' }, { title: '' }] }));
  assert.equal(noLanguage.invalid, 1);
  assert.deepEqual(counts(previewSongImport(b.db, noLanguage)), { added: 0, updated: 1, unchanged: 0 });
  applySongImport(b.db, noLanguage);
  assert.equal(rowCount(b), 2);
  // A file that carries only a title never wipes the words.
  assert.equal(b.songs.getHymn(1).stanzas.length, 2);
  assert.equal(b.songs.getHymn(1).language, 'EN');
});

test('repeated entries inside one file add one song', () => {
  const { a, b } = pair();
  const bundle = collectSongBundle(a.db);
  const [first] = bundle.songs;
  bundle.songs.push({ ...first }, { ...first, id: 'another-id', title: '  ALPHA ' }, { ...first, id: undefined, language: undefined });
  const file = parseSongBundle(JSON.stringify(bundle));
  const preview = previewSongImport(b.db, file);
  assert.equal(preview.added, 3);
  assert.equal(preview.duplicates.length, 3);
  applySongImport(b.db, file);
  assert.deepEqual(titles(b), ['Alpha', 'Beta', 'Gamma']);
  assert.deepEqual(counts(applySongImport(b.db, file)), { added: 0, updated: 0, unchanged: 3 });
});

test('"add new songs only" leaves existing songs as they are', () => {
  const { a, b, ids } = pair();
  applySongImport(b.db, fileFrom(a));
  a.songs.editHymn(ids[0], song('Alpha', { musicalKey: 'D' }));
  a.songs.createHymn(song('Delta'));
  const result = applySongImport(b.db, fileFrom(a), { mode: 'addOnly' });
  assert.deepEqual(counts(result), { added: 1, updated: 0, unchanged: 2 });
  assert.equal(result.kept, 1);
  assert.equal(b.songs.listHymns({ search: 'Alpha' })[0].musicalKey, '');
});

test('a song deleted here comes back as the same row, and one changed here later is named in the preview', () => {
  const { a, b, ids } = pair();
  applySongImport(b.db, fileFrom(a));
  const beta = b.songs.listHymns({ search: 'Beta' })[0].id;
  b.songs.deleteHymn(beta);
  const file = fileFrom(a);
  assert.equal(previewSongImport(b.db, file).restored, 1);
  assert.deepEqual(counts(applySongImport(b.db, file)), { added: 1, updated: 0, unchanged: 2 });
  assert.equal(rowCount(b), 3);
  assert.equal(b.songs.getHymn(beta).deletedAt, null);

  const alpha = b.songs.listHymns({ search: 'Alpha' })[0].id;
  b.songs.editHymn(alpha, song('Alpha', { musicalKey: 'E' }));
  b.db.prepare("UPDATE hymns SET updated_at = '2999-01-01T00:00:00.000Z' WHERE id = ?").run(alpha);
  assert.deepEqual(previewSongImport(b.db, fileFrom(a)).newerHere, ['Alpha']);
  assert.equal(ids.length, 3);
});

test('only the chosen songs are exported, and deleted ones never', () => {
  const { a, ids } = pair();
  assert.deepEqual(collectSongBundle(a.db, { ids: [ids[2]] }).songs.map((s) => s.title), ['Gamma']);
  a.songs.deleteHymn(ids[2]);
  assert.deepEqual(collectSongBundle(a.db).songs.map((s) => s.title), ['Alpha', 'Beta']);
  assert.equal(songBundleName(new Date(2026, 11, 8, 3)), 'APCCMMA-Songs-2026-12-08.json');
});

test('a failure part way through leaves the library untouched', () => {
  const { a, b } = pair();
  b.db.exec("CREATE TRIGGER refuse_gamma BEFORE INSERT ON hymns WHEN NEW.title = 'Gamma' BEGIN SELECT RAISE(ABORT, 'refused'); END;");
  assert.throws(() => applySongImport(b.db, fileFrom(a)), /nothing was changed/);
  assert.equal(rowCount(b), 0);
});

test('a file that is not a song file is refused', () => {
  assert.throws(() => parseSongBundle('not json'), /not a song file/);
  assert.throws(() => parseSongBundle('{"format":"apccmma-library","songs":[]}'), /not an APCCMMA song file/);
  assert.throws(() => parseSongBundle('{"format":"apccmma-songs","version":2,"songs":[]}'), /version 2/);
});

test('two settings under one title both travel, and each updates its own row', () => {
  const a = laptop();
  const b = laptop();
  const first = a.songs.createHymn(song('Gloria', { composer: 'One', raw: 'words of setting one' })).id;
  const second = a.songs.createHymn(song('Gloria', { composer: 'Two', raw: 'words of setting two' })).id;
  assert.deepEqual(counts(applySongImport(b.db, fileFrom(a))), { added: 2, updated: 0, unchanged: 0 });
  assert.deepEqual(counts(applySongImport(b.db, fileFrom(a))), { added: 0, updated: 0, unchanged: 2 });

  // A laptop that typed both itself, with other IDs: a file carrying only setting two leaves setting one alone.
  const c = laptop();
  const one = c.songs.createHymn(song('Gloria', { composer: 'One', raw: 'words of setting one' })).id;
  const two = c.songs.createHymn(song('Gloria', { composer: 'Two', raw: 'older words of two' })).id;
  assert.deepEqual(counts(applySongImport(c.db, fileFrom(a, { ids: [second] }))), { added: 0, updated: 1, unchanged: 0 });
  assert.equal(c.songs.getHymn(one).stanzas[0].lyricsText, 'words of setting one');
  assert.equal(c.songs.getHymn(two).stanzas[0].lyricsText, 'words of setting two');
  assert.equal(rowCount(c), 2);
  assert.deepEqual(counts(applySongImport(c.db, fileFrom(a, { ids: [first, second] }))), { added: 0, updated: 0, unchanged: 2 });
});

test('a part name the song editor cannot read becomes a verse, so the song can still be saved', () => {
  const b = laptop();
  const file = parseSongBundle(JSON.stringify({ format: 'apccmma-songs', version: 1, songs: [{ title: 'Hand made', category: 'Praise', lyrics: [{ stanzaType: 'Intro', lyricsText: 'a line' }] }] }));
  applySongImport(b.db, file);
  assert.equal(b.songs.getHymn(1).stanzas[0].stanzaType, 'Verse');
  b.songs.editLyrics(1, '[V]\nanother line');
});
