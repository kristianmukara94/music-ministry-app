// The Christmas & Easter folder and the built-in liturgical backdrops, against the real schema. Run with:
// node --test electron/media-starters.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { LITURGICAL_BACKDROPS } from '../shared/liturgical-backdrops.js';

register(new URL('./test-support/electron-hook.mjs', import.meta.url));
const { MEDIA_MIGRATIONS, MEDIA_AUDIO_MIGRATIONS, MEDIA_FOLDER_MIGRATIONS, MEDIA_EDITOR_MIGRATIONS, MEDIA_STARTER_MIGRATIONS, createMediaService } = await import('./media.js');
const { resolveAsset } = await import('./assets.js');

function open(before = () => {}) {
  const db = new DatabaseSync(':memory:');
  for (const sql of [...MEDIA_MIGRATIONS, ...MEDIA_AUDIO_MIGRATIONS, ...MEDIA_FOLDER_MIGRATIONS, ...MEDIA_EDITOR_MIGRATIONS]) db.exec(sql);
  before(db);
  for (const sql of MEDIA_STARTER_MIGRATIONS) db.exec(sql);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apcc-media-starters-'));
  return { db, root, service: createMediaService(db, root, {}) };
}
const folderOf = (service, id) => service.listFolders().find((f) => f.id === id)?.name;

test('Christmas & Easter is a built-in folder after Advent', () => {
  const { service } = open();
  assert.deepEqual(service.listFolders().slice(0, 3).map((f) => [f.name, f.builtin]), [['Advent', true], ['Christmas & Easter', true], ['Lent', true]]);
});

test('a folder the parish already made under that name becomes the built-in one and keeps its media', () => {
  const { service } = open((db) => {
    db.exec(`INSERT INTO media_folders (name, sort) VALUES ('christmas & easter', 90)`);
    db.exec(`INSERT INTO media_assets (filename, file_path, media_type, folder_id) VALUES ('Crib.jpg', 'media/x.jpg', 'image', last_insert_rowid())`);
  });
  const matches = service.listFolders().filter((f) => /christmas/i.test(f.name));
  assert.equal(matches.length, 1);
  assert.equal(matches[0].builtin, true);
  assert.equal(service.list()[0].folderId, matches[0].id);
});

test('six backdrops are written to the media folder and filed by season', () => {
  const { service, root } = open();
  assert.equal(service.seedStarterBackdrops(), 6);
  const filed = Object.fromEntries(service.list().map((m) => [m.filename, folderOf(service, m.folderId)]));
  assert.deepEqual(filed, {
    'Sanctuary Violet': 'Advent',
    'Lenten Ash & Violet': 'Lent',
    'White & Gold Glory': 'Christmas & Easter',
    'Ordinary Time Green': 'Ordinary Time',
    'Pentecost Red': 'Feasts & Solemnities',
    'Marian Blue': 'Feasts & Solemnities',
  });
  for (const m of service.list()) {
    const file = resolveAsset(root, service.filePath(m.id));
    assert.ok(file, 'the stored path is one the app will serve');
    assert.match(fs.readFileSync(file, 'utf8'), /^<svg [^>]*width="1920" height="1080"/);
  }
});

test('they are added once: a deleted backdrop stays deleted, and the parish media stays first', () => {
  const { service, db } = open();
  db.exec(`INSERT INTO media_assets (filename, file_path, media_type) VALUES ('Parish.jpg', 'media/p.jpg', 'image')`);
  service.seedStarterBackdrops();
  assert.equal(service.list()[0].filename, 'Parish.jpg');
  service.deleteMedia(service.list().find((m) => m.filename === 'Marian Blue').id);
  assert.equal(service.seedStarterBackdrops(), 0);
  assert.equal(service.list().length, 6);
});

test('a card with an earlier name takes the new one, and a name the parish typed is kept', () => {
  const { service } = open();
  service.seedStarterBackdrops();
  const idOf = (name) => service.list().find((m) => m.filename === name).id;
  service.renameMedia(idOf('White & Gold Glory'), 'White and Gold Glory.svg');
  service.renameMedia(idOf('Marian Blue'), 'Our Lady');
  assert.equal(service.seedStarterBackdrops(), 0);
  const names = service.list().map((m) => m.filename);
  assert.ok(names.includes('White & Gold Glory') && !names.includes('White and Gold Glory.svg'));
  assert.ok(names.includes('Our Lady') && !names.includes('Marian Blue'));
});

test('every backdrop has its own key and file name', () => {
  for (const field of ['key', 'name', 'file']) assert.equal(new Set(LITURGICAL_BACKDROPS.map((b) => b[field])).size, LITURGICAL_BACKDROPS.length, field);
});
