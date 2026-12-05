// Tests the cleanup tool's two calls in the main process: reading the library with its words, and the batch language and category change.
// Run with: node --test electron/hymn-tags.test.mjs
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

function setup() {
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
  return { db, service: createLyricsService(db) };
}

const song = (title) => ({ title, composer: '', language: 'EN', musicalKey: 'G', songCategory: 'Praise', raw: '[V1]\nGinoo kaloy-i\n\n[C]\nKami' });

test('the audit lists library songs with their words, without deleted ones', () => {
  const { service } = setup();
  const { id } = service.createHymn(song('One'));
  service.deleteHymn(service.createHymn(song('Two')).id);
  const list = service.hymnalAudit();
  assert.deepEqual(list.map((s) => s.id), [id]);
  assert.equal(list[0].stanzaCount, 2);
  assert.equal(list[0].text, 'Ginoo kaloy-i\nKami');
  assert.deepEqual(list[0].categories, ['Praise']);
});

test('a batch tag change writes only the filing, keeps other categories and the words', () => {
  const { service } = setup();
  const { id } = service.createHymn(song('One'));
  const before = service.getHymn(id);
  assert.equal(service.updateHymnTags([{ id, language: 'CEB', songCategory: 'Kyrie' }]), 1);
  const after = service.getHymn(id);
  assert.equal(after.language, 'CEB');
  assert.equal(after.songCategory, 'Kyrie');
  assert.deepEqual(after.categories, ['Kyrie', 'Praise']);
  assert.deepEqual(after.stanzas, before.stanzas);
  assert.equal(after.musicalKey, 'G');
  assert.equal(service.updateHymnTags([{ id, language: 'CEB' }]), 0);
});

test('a refused change leaves every song as it was', () => {
  const { service } = setup();
  const a = service.createHymn(song('One')).id;
  const b = service.createHymn(song('Two')).id;
  assert.throws(() => service.updateHymnTags([{ id: a, language: 'TL' }, { id: b, songCategory: 'Not On The List' }]));
  assert.equal(service.getHymn(a).language, 'EN');
});

test('Strip Chord Lines cleans the stored words, keeps each verse its id, and leaves a song of nothing but chords', () => {
  const { service } = setup();
  const { id } = service.createHymn({ ...song('Chords'), raw: '[O]\nG D Em C\n\n[V1]\nBb F\n[G] Ginoo kaloy-i\n\n[C]\nKami' });
  const only = service.createHymn({ ...song('Only'), raw: '[V1]\nAm D G C' }).id;
  const before = service.getHymn(id).stanzas;
  assert.deepEqual(service.stripSongChords([id, only]), { changed: 1, skipped: 1 });
  const after = service.getHymn(id).stanzas;
  assert.deepEqual(after.map((s) => s.lyricsText), ['Ginoo kaloy-i', 'Kami']);
  assert.deepEqual(after.map((s) => s.id), [before[1].id, before[2].id]);
  assert.equal(service.getHymn(only).stanzas[0].lyricsText, 'Am D G C');
});
