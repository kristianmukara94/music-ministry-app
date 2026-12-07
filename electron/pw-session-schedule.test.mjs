// A Praise & Worship session's time and language, and copying a previous lineup. Run with: node --test electron/pw-session-schedule.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

register(new URL('./test-support/electron-hook.mjs', import.meta.url));
const { HYMN_DELETE_MIGRATIONS, HYMN_FILING_MIGRATIONS, HYMN_FONT_SCALE_MIGRATIONS, HYMN_DEFAULT_SLIDES_MIGRATIONS, HYMN_CODE_MIGRATIONS, LYRICS_MIGRATIONS, LYRICS_STYLE_MIGRATIONS } = await import('./lyrics.js');
const { MASS_PLAN_MIGRATIONS, PLAN_BIBLE_MIGRATIONS, PLAN_COMMUNION_MIGRATIONS, PLAN_CUSTOM_MIGRATIONS, PLAN_LANGUAGE_MIGRATIONS, PLAN_NOTES_MIGRATIONS } = await import('./mass-plans.js');
const { PW_MIGRATIONS, PW_SCHEDULE_MIGRATIONS, createPwService } = await import('./pw-sessions.js');
const { SONG_CATEGORY_MIGRATIONS, SONG_CATEGORY_MODE_MIGRATIONS, SONG_SCOPE_MIGRATIONS } = await import('./song-categories.js');
const { TRANSFER_MIGRATIONS } = await import('./transfer.js');
const { PLAN_SYNC_MIGRATIONS } = await import('./plan-sync-schema.js');
const { LECTIONARY_MIGRATIONS } = await import('./lectionary.js');
const { MEDIA_MIGRATIONS } = await import('./media.js');
const { BIBLE_MIGRATIONS } = await import('./bible-seed.js');
const { NOTES_COPY_MIGRATIONS, NOTES_SLOT_MIGRATIONS, PRAYER_NOTES_MIGRATIONS, PRAYER_NOTES_SPLIT_MIGRATIONS, createNotesService } = await import('./notes.js');
const { MAX_CHAIN, MAX_PICTURES, MAX_SONGS } = await import('../shared/pw.js');
const { createLyricsService } = await import('./lyrics.js');
const { createSongCategoryService } = await import('./song-categories.js');

function laptopDb(withSchedule = true) {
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
    ...PLAN_CUSTOM_MIGRATIONS, ...PLAN_NOTES_MIGRATIONS, ...PW_MIGRATIONS, ...PLAN_COMMUNION_MIGRATIONS, ...SONG_CATEGORY_MIGRATIONS, ...SONG_SCOPE_MIGRATIONS, ...SONG_CATEGORY_MODE_MIGRATIONS, ...TRANSFER_MIGRATIONS, ...PLAN_SYNC_MIGRATIONS,
    ...LECTIONARY_MIGRATIONS, ...MEDIA_MIGRATIONS, ...BIBLE_MIGRATIONS, ...PRAYER_NOTES_MIGRATIONS, ...PRAYER_NOTES_SPLIT_MIGRATIONS, ...NOTES_SLOT_MIGRATIONS, ...NOTES_COPY_MIGRATIONS, ...(withSchedule ? PW_SCHEDULE_MIGRATIONS : [])]) {
    db.exec(sqlText);
  }
  db.exec('CREATE TABLE IF NOT EXISTS announcement_slides (id INTEGER PRIMARY KEY)');
  return db;
}

function service(db) {
  const pw = createPwService(db);
  pw.seedDefaultTemplate();
  return pw;
}

test('a session keeps its time and language, lists them, and a duplicate carries them', () => {
  const pw = service(laptopDb());
  const made = pw.createSession({ name: 'Friday Praise & Worship', liturgicalDate: '2026-12-04', sessionTime: ' 7:00  PM ', sessionLanguage: 'tagalog' });
  assert.deepEqual([made.sessionTime, made.sessionLanguage], ['7:00 PM', 'Tagalog']);
  assert.equal(pw.listSessions()[0].sessionTime, '7:00 PM');
  assert.equal(pw.duplicateSession(made.id).sessionLanguage, 'Tagalog');
  // Saving the lineup leaves them as they are.
  assert.equal(pw.saveSession(made.id, { name: 'Renamed', segments: made.segments }).sessionTime, '7:00 PM');
});

test('copyFrom takes the previous lineup, with its removed cards still removed, and its own time', () => {
  const pw = service(laptopDb());
  const first = pw.createSession({ name: 'First', liturgicalDate: '2026-11-27', sessionTime: '6:00 PM' });
  const edited = first.segments.slice(1).map((s, i) => (i === 0 ? { ...s, leader: 'Ana', notes: 'Slow' } : s));
  pw.saveSession(first.id, { segments: edited });
  const copy = pw.createSession({ name: 'Second', liturgicalDate: '2026-12-04', copyFrom: first.id });
  assert.equal(copy.segments.length, first.segments.length - 1);
  assert.deepEqual([copy.segments[0].leader, copy.segments[0].notes], ['Ana', 'Slow']);
  assert.equal(copy.sessionTime, '');
  assert.throws(() => pw.createSession({ name: 'Third', liturgicalDate: '2026-12-04', copyFrom: 999 }), /no longer exists/);
});

test('a database without the schedule columns still makes and reads sessions', () => {
  const pw = service(laptopDb(false));
  const made = pw.createSession({ name: 'Old', liturgicalDate: '2026-12-04', sessionTime: '7:00 PM' });
  assert.deepEqual([made.sessionTime, made.sessionLanguage], ['', '']);
});

test('an existing session can change or clear its time and language', () => {
  const pw = service(laptopDb());
  const made = pw.createSession({ name: 'Night', liturgicalDate: '2026-12-04' });
  const set = pw.saveSession(made.id, { sessionTime: '6:30 pm', sessionLanguage: 'Cebuano', segments: made.segments });
  assert.deepEqual([set.sessionTime, set.sessionLanguage], ['6:30 pm', 'Cebuano']);
  const cleared = pw.saveSession(made.id, { sessionTime: '', sessionLanguage: '', segments: set.segments });
  assert.deepEqual([cleared.sessionTime, cleared.sessionLanguage], ['', '']);
});

test('Export and Import carry a session’s time and language, and a file without them leaves them alone', async () => {
  const { collectLibrary, applyImport } = await import('./transfer.js');
  const fromDb = laptopDb();
  const from = service(fromDb);
  const made = from.createSession({ name: 'Night', liturgicalDate: '2026-12-04', sessionTime: '7:00 PM', sessionLanguage: 'Tagalog' });
  const file = collectLibrary(fromDb, { praiseWorship: true }, { laptop: 'A' });

  const toDb = laptopDb();
  const to = service(toDb);
  applyImport(toDb, file);
  const [here] = to.listSessions();
  assert.deepEqual([here.sessionTime, here.sessionLanguage], ['7:00 PM', 'Tagalog']);

  // A later edit of the time alone counts as a change, and Use Theirs brings it over.
  fromDb.exec("UPDATE pw_sessions SET updated_at = '2000-01-01 00:00:00'");
  from.saveSession(made.id, { sessionTime: '8:00 PM', segments: made.segments });
  const later = collectLibrary(fromDb, { praiseWorship: true }, { laptop: 'A' });
  assert.notEqual(later.praiseWorship[0].updatedAt, file.praiseWorship[0].updatedAt);

  const { sessionTime, sessionLanguage, ...older } = later.praiseWorship[0];
  const use = { [`praiseWorship:${older.id}`]: 'use' };
  applyImport(toDb, { ...later, praiseWorship: [{ ...older, updatedAt: '2001-01-01 00:00:00' }] }, use);
  assert.equal(to.listSessions()[0].sessionTime, '7:00 PM');
  applyImport(toDb, later, use);
  assert.equal(to.listSessions()[0].sessionTime, '8:00 PM');
});
