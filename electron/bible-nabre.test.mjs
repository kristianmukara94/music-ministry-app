// Tests for NABRE in the Bible service: it is always listed, it shows how to import until the operator's own pack is in, the import is
// all-or-nothing, and the migration keeps the bundled Bibles as they were. The schema is real and in memory.
// Run with: node --test electron/bible-nabre.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const { BIBLE_MIGRATIONS, BIBLE_NABRE_MIGRATIONS } = await import('./bible-seed.js');
const { createBibleService } = await import('./bible-service.js');
const { hasNabre, importNabrePack, importNabrePackFile, keepPackCopy, removeNabre, restoreKeptPack } = await import('./bible-pack.js');
const { NABRE_FOOTER } = await import('../shared/bible-translations.js');

function newDb({ migrate = true } = {}) {
  const db = new DatabaseSync(':memory:');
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
  for (const sql of BIBLE_MIGRATIONS) db.exec(sql);
  db.exec("INSERT INTO bible_translations VALUES ('WEB', 'World English Bible', 'en', 'Public domain', 'WEB.')");
  db.exec("INSERT INTO bible_translations VALUES ('TGL', 'Tagalog', 'tl', 'CC BY-SA', 'ULB.')");
  db.exec("INSERT INTO bible_books VALUES ('WEB', 43, 'JHN', 'John', 'NT')");
  db.exec("INSERT INTO bible_verses (translation_id, book_number, chapter, verse, text) VALUES ('WEB', 43, 3, 16, 'For God so loved the world.')");
  db.exec("INSERT INTO bible_verses_fts (bible_verses_fts) VALUES ('rebuild')");
  // The app runs every migration inside a transaction, which the deferred foreign-key check needs.
  if (migrate) for (const sql of BIBLE_NABRE_MIGRATIONS) db.transaction(() => db.exec(sql))();
  return db;
}

const PACK = {
  translation: { id: 'NABRE' },
  verses: [
    [43, 3, 16, 'Test verse about love and the world.'],
    [43, 3, 17, 'Second test verse.'],
    [67, 1, 1, 'A Tobit test verse.'],
    [73, 7, 1, 'A Maccabees test verse.'],
  ],
};

test('the migration lets the table hold NABRE and keeps every bundled translation, book and verse', () => {
  const db = newDb();
  assert.deepEqual(db.prepare('SELECT id FROM bible_translations ORDER BY rowid').all().map((r) => r.id), ['WEB', 'TGL']);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM bible_verses').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM bible_books').get().n, 1);
  // The search index still finds the old verse: its rowids were not touched.
  assert.equal(createBibleService(db).search({ query: 'loved', translationId: 'WEB' }).length, 1);
  // The old table could not take NABRE; the new one can.
  const old = newDb({ migrate: false });
  assert.throws(() => old.exec("INSERT INTO bible_translations VALUES ('NABRE', 'x', 'en', 'l', 'a')"), /CHECK/);
  assert.doesNotThrow(() => db.exec("INSERT INTO bible_translations VALUES ('NABRE', 'x', 'en', 'l', 'a')"));
  // And the language list is still guarded.
  assert.throws(() => db.exec("INSERT INTO bible_translations VALUES ('XX', 'x', 'fr', 'l', 'a')"), /CHECK/);
});

test('NABRE is listed beside World English Bible before any import, marked not installed', () => {
  const db = newDb();
  const list = createBibleService(db).getTranslations();
  assert.deepEqual(list.map((tr) => [tr.id, tr.installed]), [['WEB', true], ['TGL', true], ['NABRE', false]]);
  const nabre = list.find((tr) => tr.id === 'NABRE');
  assert.equal(nabre.name, 'NABRE — New American Bible (CBCP / PH Lectionary)');
  assert.equal(nabre.attribution, NABRE_FOOTER);
});

test('before the import NABRE lists the 73 books with no chapters or verses, so nothing resolves wrongly', () => {
  const service = createBibleService(newDb());
  const books = service.getBooks('NABRE');
  assert.equal(books.length, 73);
  assert.ok(books.every((b) => b.chapters === null));
  assert.deepEqual(service.getVerses('NABRE', 43, 3), []);
  assert.deepEqual(service.getChapters('NABRE', 43), []);
  assert.deepEqual(service.search({ query: 'world', translationId: 'NABRE' }), []);
  assert.throws(() => service.getBooks('XYZ'), /Translation must be one of/);
});

test('importing a pack installs NABRE: books, chapters, verses and search all read it', () => {
  const db = newDb();
  const service = createBibleService(db);
  const result = importNabrePack(db, PACK);
  assert.deepEqual(result, { verses: 4, books: 3 });
  assert.equal(hasNabre(db), true);
  assert.equal(service.getTranslations().find((tr) => tr.id === 'NABRE').installed, true);
  const books = service.getBooks('NABRE');
  assert.equal(books.length, 73);
  assert.equal(books.find((b) => b.code === 'JHN').chapters, 3);
  assert.equal(books.find((b) => b.code === 'TOB').chapters, 1);
  assert.deepEqual(service.getVerses('NABRE', 43, 3).map((v) => v.verse), [16, 17]);
  assert.equal(service.search({ query: 'maccabees', translationId: 'NABRE' })[0].bookName, '2 Maccabees');
  // The bundled Bible is untouched.
  assert.equal(service.getVerses('WEB', 43, 3)[0].text, 'For God so loved the world.');
  assert.equal(service.search({ query: 'loved', translationId: 'NABRE' }).length, 0);
});

test('importing again replaces the earlier pack, and a bad pack changes nothing', () => {
  const db = newDb();
  importNabrePack(db, PACK);
  assert.throws(() => importNabrePack(db, { translation: { id: 'NABRE' }, verses: [[43, 1, 1, 'ok'], [999, 1, 1, 'bad']] }), /73-book Catholic canon/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM bible_verses WHERE translation_id = 'NABRE'").get().n, 4);
  importNabrePack(db, { translation: { id: 'NABRE' }, verses: [[1, 1, 1, 'In the beginning.']] });
  const service = createBibleService(db);
  assert.equal(service.getVerses('NABRE', 43, 3).length, 0);
  assert.equal(service.getVerses('NABRE', 1, 1)[0].text, 'In the beginning.');
  assert.equal(service.search({ query: 'tobit', translationId: 'NABRE' }).length, 0);
});

test('a pack file is read from disk; a missing or non-JSON file gets a plain message', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabre-'));
  const db = newDb();
  const good = path.join(dir, 'nabre.json');
  fs.writeFileSync(good, JSON.stringify(PACK));
  assert.equal(importNabrePackFile(db, good).verses, 4);
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, 'not json');
  assert.throws(() => importNabrePackFile(db, bad), /not a Bible pack/);
  assert.throws(() => importNabrePackFile(db, path.join(dir, 'missing.json')), /could not be read/);
});

test('a kept copy of the pack refills NABRE after the database was rebuilt, and never replaces an import', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabre-'));
  const source = path.join(dir, 'picked.json');
  fs.writeFileSync(source, JSON.stringify(PACK));
  const keep = path.join(dir, 'kept');
  keepPackCopy(keep, source);

  const fresh = newDb();
  assert.equal(hasNabre(fresh), false);
  assert.equal(restoreKeptPack(fresh, keep), true);
  assert.equal(hasNabre(fresh), true);
  assert.equal(restoreKeptPack(fresh, keep), false, 'already imported');
  assert.equal(restoreKeptPack(newDb(), path.join(dir, 'nothing-here')), false, 'no kept copy');
});

test('removing NABRE returns it to the not-installed state', () => {
  const db = newDb();
  importNabrePack(db, PACK);
  removeNabre(db);
  assert.equal(hasNabre(db), false);
  assert.equal(createBibleService(db).getTranslations().find((tr) => tr.id === 'NABRE').installed, false);
});

test('a Zefania or books/chapters pack file imports, and Wisdom and Sirach read back by chapter and verse', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabre-'));
  const xmlFile = path.join(dir, 'pack.xml');
  fs.writeFileSync(
    xmlFile,
    '<XMLBIBLE><BIBLEBOOK bname="Wisdom"><CHAPTER cnumber="3"><VERS vnumber="1">The souls of the just.</VERS><VERS vnumber="2">In the view of the foolish.</VERS></CHAPTER></BIBLEBOOK>'
      + '<BIBLEBOOK bname="Sirach"><CHAPTER cnumber="24"><VERS vnumber="1">Wisdom sings.</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>',
  );
  const db = newDb();
  assert.deepEqual(importNabrePackFile(db, xmlFile), { verses: 3, books: 2 });
  const service = createBibleService(db);
  assert.deepEqual(service.getVerses('NABRE', 69, 3).map((v) => v.text), ['The souls of the just.', 'In the view of the foolish.']);
  assert.equal(service.getVerses('NABRE', 70, 24)[0].text, 'Wisdom sings.');

  const jsonFile = path.join(dir, 'pack.json');
  fs.writeFileSync(jsonFile, JSON.stringify({ translation: { id: 'NABRE' }, books: [{ name: 'Sirach', chapters: [['Every wise man.']] }] }));
  importNabrePackFile(db, jsonFile);
  assert.equal(service.getVerses('NABRE', 70, 1)[0].text, 'Every wise man.');
  assert.equal(service.getVerses('NABRE', 69, 3).length, 0, 'the second import replaced the first');
});

test('removing the pack also deletes its kept copy, so a restart does not bring it back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nabre-keep-'));
  const file = path.join(dir, 'in.json');
  fs.writeFileSync(file, JSON.stringify(PACK));
  const keep = path.join(dir, 'kept');
  const db = newDb();
  importNabrePackFile(db, file);
  keepPackCopy(keep, file);
  removeNabre(db, keep);
  assert.equal(restoreKeptPack(db, keep), false);
  assert.equal(hasNabre(db), false);
});
