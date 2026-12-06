// Tests for the main database's lookup indexes. Run with: node --test electron/db-lookup-indexes.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { ensureLookupIndexes, LOOKUP_INDEXES } from './db-lookup-indexes.js';

const quiet = { warn() {} };

function plansDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE mass_plans (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, liturgical_date TEXT NOT NULL);
    CREATE TABLE pw_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, liturgical_date TEXT NOT NULL);
  `);
  return db;
}

const indexNames = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name").all().map((r) => r.name);
const plan = (db, sql, ...args) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args).map((r) => r.detail).join(' | ');

test('the plan lists and the same-day lookup use the date index instead of a scan and a sort', () => {
  const db = plansDb();
  assert.deepEqual(ensureLookupIndexes(db, LOOKUP_INDEXES, quiet), ['idx_mass_plans_date', 'idx_pw_sessions_date']);
  assert.deepEqual(indexNames(db), ['idx_mass_plans_date', 'idx_pw_sessions_date']);
  const list = plan(db, 'SELECT p.id FROM mass_plans p ORDER BY p.liturgical_date DESC, p.id DESC');
  assert.match(list, /idx_mass_plans_date/);
  assert.doesNotMatch(list, /TEMP B-TREE/, 'no sort step');
  assert.match(plan(db, 'SELECT p.id FROM mass_plans p WHERE p.liturgical_date = ?', '2026-12-06'), /SEARCH p USING (COVERING )?INDEX idx_mass_plans_date/);
  assert.doesNotMatch(plan(db, 'SELECT s.id FROM pw_sessions s ORDER BY s.liturgical_date DESC, s.id DESC'), /TEMP B-TREE/);
});

test('running it again changes nothing, and the rows read the same', () => {
  const db = plansDb();
  db.prepare('INSERT INTO mass_plans (name, liturgical_date) VALUES (?, ?)').run('Sample Plan', '2026-12-06');
  ensureLookupIndexes(db, LOOKUP_INDEXES, quiet);
  const before = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
  assert.deepEqual(ensureLookupIndexes(db, LOOKUP_INDEXES, quiet), ['idx_mass_plans_date', 'idx_pw_sessions_date']);
  assert.deepEqual(db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' ORDER BY name").all(), before, 'no table changed');
  assert.deepEqual({ ...db.prepare('SELECT name, liturgical_date FROM mass_plans').get() }, { name: 'Sample Plan', liturgical_date: '2026-12-06' });
});

test('a missing table or column skips that index, and the others are still made', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE mass_plans (id INTEGER PRIMARY KEY, name TEXT)');
  assert.deepEqual(ensureLookupIndexes(db, LOOKUP_INDEXES, quiet), []);
  db.exec('CREATE TABLE pw_sessions (id INTEGER PRIMARY KEY, liturgical_date TEXT)');
  assert.deepEqual(ensureLookupIndexes(db, LOOKUP_INDEXES, quiet), ['idx_pw_sessions_date']);
});

test('a database that cannot be written is opened anyway: the index is skipped and the reason logged', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apccmma-indexes-'));
  const file = path.join(dir, 'main.db');
  const setup = new DatabaseSync(file);
  setup.exec('CREATE TABLE mass_plans (id INTEGER PRIMARY KEY, liturgical_date TEXT NOT NULL)');
  setup.close();
  const db = new DatabaseSync(file, { readOnly: true });
  const warnings = [];
  try {
    assert.deepEqual(ensureLookupIndexes(db, LOOKUP_INDEXES, { warn: (m) => warnings.push(m) }), []);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /idx_mass_plans_date was not made/);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('only plain identifiers are ever put into the statement', () => {
  const db = plansDb();
  assert.deepEqual(ensureLookupIndexes(db, [{ name: 'idx_x; DROP TABLE mass_plans', table: 'mass_plans', columns: ['id'] }], quiet), []);
  assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'mass_plans'").get());
});

test('the song library gets no language or category index: its list query could not use one', () => {
  assert.equal(LOOKUP_INDEXES.some((i) => i.table === 'hymns'), false);
  // The same filter shape as the song list in lyrics.js: with such an index there, SQLite still walks the title index.
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE hymns (id INTEGER PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL, language TEXT NOT NULL, deleted_at TEXT);
    CREATE INDEX idx_hymns_title ON hymns (title COLLATE NOCASE);
    CREATE INDEX idx_probe_lang_cat ON hymns (language, category);
  `);
  const list = plan(
    db,
    'SELECT h.id FROM hymns h WHERE h.deleted_at IS NULL AND (@category IS NULL OR h.category = @category) AND (@language IS NULL OR h.language = @language) ORDER BY h.title COLLATE NOCASE',
    { category: 'Entrance', language: 'TL' },
  );
  assert.doesNotMatch(list, /idx_probe_lang_cat/);
  const source = fs.readFileSync(path.join(import.meta.dirname, 'lyrics.js'), 'utf8');
  assert.match(source, /AND \(@language IS NULL OR h\.language = @language\)/,'the song list still filters this way; if it changes, look at this again');
});

test('the database opener makes the indexes after its migrations', () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, 'announcements.js'), 'utf8');
  const opener = source.slice(source.indexOf('export function openDatabase'));
  assert.ok(opener.indexOf('ensureLookupIndexes(db)') > opener.indexOf('pending.forEach'), 'after the migrations');
  assert.ok(opener.indexOf('ensureLookupIndexes(db)') < opener.indexOf('return db;'));
});
