// How a Holy Mass reading slot is shown, in the plan service against the real schema: the reference only by default (a plan from before the
// choice included), Show Full Text with a verse range saved and read back, carried by templates and copies, and a database built without the
// column still saving plans. Synthetic text only. Run with: node --test electron/reading-display.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

register(new URL('./test-support/electron-hook.mjs', import.meta.url));
const { HYMN_DELETE_MIGRATIONS, HYMN_FILING_MIGRATIONS, HYMN_FONT_SCALE_MIGRATIONS, HYMN_DEFAULT_SLIDES_MIGRATIONS, HYMN_CODE_MIGRATIONS, LYRICS_MIGRATIONS, LYRICS_STYLE_MIGRATIONS } = await import('./lyrics.js');
const { MASS_PLAN_MIGRATIONS, MASS_SLOT_MIGRATIONS, PLAN_BIBLE_MIGRATIONS, PLAN_COMMUNION_MIGRATIONS, PLAN_CUSTOM_MIGRATIONS, PLAN_LANGUAGE_MIGRATIONS, PLAN_NOTES_MIGRATIONS, READING_DISPLAY_MIGRATIONS, createMassPlanService } =
  await import('./mass-plans.js');
const { PW_MIGRATIONS } = await import('./pw-sessions.js');
const { SONG_CATEGORY_MIGRATIONS, SONG_CATEGORY_MODE_MIGRATIONS, SONG_SCOPE_MIGRATIONS } = await import('./song-categories.js');
const { TRANSFER_MIGRATIONS } = await import('./transfer.js');
const { PLAN_SYNC_MIGRATIONS } = await import('./plan-sync-schema.js');
const { LECTIONARY_MIGRATIONS } = await import('./lectionary.js');
const { MEDIA_MIGRATIONS } = await import('./media.js');
const { BIBLE_MIGRATIONS } = await import('./bible-seed.js');
const { PRAYER_NOTES_MIGRATIONS } = await import('./notes.js');

const DATE = '2026-12-06';

function open({ display = true } = {}) {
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
  for (const sql of [...LYRICS_MIGRATIONS, ...LYRICS_STYLE_MIGRATIONS, ...HYMN_DELETE_MIGRATIONS, ...HYMN_FILING_MIGRATIONS, ...HYMN_FONT_SCALE_MIGRATIONS, ...HYMN_DEFAULT_SLIDES_MIGRATIONS, ...HYMN_CODE_MIGRATIONS, ...MASS_PLAN_MIGRATIONS, ...PLAN_LANGUAGE_MIGRATIONS, ...PLAN_BIBLE_MIGRATIONS,
    ...PLAN_CUSTOM_MIGRATIONS, ...PLAN_NOTES_MIGRATIONS, ...PW_MIGRATIONS, ...PLAN_COMMUNION_MIGRATIONS, ...SONG_CATEGORY_MIGRATIONS, ...SONG_SCOPE_MIGRATIONS, ...SONG_CATEGORY_MODE_MIGRATIONS,
    ...MASS_SLOT_MIGRATIONS, ...TRANSFER_MIGRATIONS, ...PLAN_SYNC_MIGRATIONS, ...LECTIONARY_MIGRATIONS, ...MEDIA_MIGRATIONS, ...BIBLE_MIGRATIONS, ...PRAYER_NOTES_MIGRATIONS,
    ...(display ? READING_DISPLAY_MIGRATIONS : [])]) {
    db.exec(sql);
  }
  // The plan read only checks that an announcement slide exists, so a minimal table is enough.
  db.exec('CREATE TABLE IF NOT EXISTS announcement_slides (id INTEGER PRIMARY KEY)');
  for (const type of ['First Reading', 'Responsorial Psalm', 'Gospel']) {
    db.prepare("INSERT INTO lectionary_readings (liturgical_date, reading_type, citation, raw_text) VALUES (?, ?, 'Sample Book 1:1-6', ?)").run(DATE, type, '1 Sample verse line 1\n2 Sample verse line 2');
  }
  return db;
}

const reading = (type, slot, display) => ({ block: 'word', module: 'lectionary', sourceId: `${DATE}|${type}`, label: type, slot, ...(display ? { display } : {}) });
const shown = (plan) => plan.items.map((i) => [i.label, i.display ?? null]);

test('a reading saved with no choice reads back with none: the reference only', () => {
  const db = open();
  const plans = createMassPlanService(db);
  const { id } = plans.createPlan({ name: 'Sunday', liturgicalDate: DATE });
  plans.savePlan(id, [reading('First Reading', 'first-reading'), reading('Gospel', 'gospel')]);
  assert.deepEqual(shown(plans.getPlan(id)), [['First Reading', null], ['Gospel', null]]);
  assert.deepEqual(db.prepare('SELECT display_json AS d FROM mass_plan_items').all().map((r) => r.d), [null, null]);
});

test('Show Full Text and a verse range are saved and read back; a reference-only choice is stored as nothing', () => {
  const db = open();
  const plans = createMassPlanService(db);
  const { id } = plans.createPlan({ name: 'Sunday', liturgicalDate: DATE });
  plans.savePlan(id, [
    reading('First Reading', 'first-reading', { displayMode: 'fullText', verseRange: { start: 2, end: 4 } }),
    reading('Responsorial Psalm', 'psalm', { displayMode: 'fullText' }),
    reading('Gospel', 'gospel', { displayMode: 'reference' }),
  ]);
  assert.deepEqual(shown(plans.getPlan(id)), [
    ['First Reading', { displayMode: 'fullText', verseRange: { start: 2, end: 4 } }],
    ['Responsorial Psalm', { displayMode: 'fullText' }],
    ['Gospel', null],
  ]);
  // A damaged value reads as the reference only, never as an error.
  db.prepare("UPDATE mass_plan_items SET display_json = '{not json' WHERE label = 'First Reading'").run();
  assert.deepEqual(shown(plans.getPlan(id))[0], ['First Reading', null]);
});

test('a choice on a row that takes none is not stored', () => {
  const db = open();
  const plans = createMassPlanService(db);
  const { id } = plans.createPlan({ name: 'Sunday', liturgicalDate: DATE });
  plans.savePlan(id, [{ block: 'word', module: 'custom', sourceId: 'Sample note', label: 'Sample note', display: { displayMode: 'fullText' } }]);
  assert.deepEqual(db.prepare('SELECT display_json AS d FROM mass_plan_items').all().map((r) => r.d), [null]);
  assert.equal(plans.getPlan(id).items[0].display, undefined);
});

test('a template and a copy keep the choice', () => {
  const db = open();
  const plans = createMassPlanService(db);
  const { id } = plans.createPlan({ name: 'Sunday', liturgicalDate: DATE });
  const full = { displayMode: 'fullText', verseRange: { start: 1, end: 2 } };
  plans.savePlan(id, [reading('Gospel', 'gospel', full), reading('First Reading', 'first-reading')]);
  const saved = plans.saveTemplate({ name: 'Sample template', items: plans.getPlan(id).items });
  assert.deepEqual(plans.getTemplate(saved.id).items.map((i) => [i.label, i.display ?? null]), [['Gospel', full], ['First Reading', null]]);
  const copy = plans.duplicatePlan(id);
  assert.deepEqual(shown(plans.getPlan(copy.id)), shown(plans.getPlan(id)));
});

test('a reading card background, with a verse of its own, is saved and read back, and a reference card with one is stored', () => {
  const db = open();
  const plans = createMassPlanService(db);
  const { id } = plans.createPlan({ name: 'Sunday', liturgicalDate: DATE });
  const cardBackground = { type: 'preset', value: 'cathedral-stone', overlayOpacity: 0.5, perVerse: { 2: { type: 'season', value: 'auto', overlayOpacity: 0.7 } } };
  const referenceCard = { displayMode: 'reference', cardBackground: { type: 'image', value: 'apcc-media://media/7', overlayOpacity: 0.6 } };
  plans.savePlan(id, [
    reading('First Reading', 'first-reading', { displayMode: 'fullText', verseRange: { start: 1, end: 2 }, cardBackground }),
    reading('Gospel', 'gospel', referenceCard),
  ]);
  assert.deepEqual(shown(plans.getPlan(id)), [
    ['First Reading', { displayMode: 'fullText', verseRange: { start: 1, end: 2 }, cardBackground }],
    ['Gospel', referenceCard],
  ]);
  // A copy keeps the backgrounds too.
  const copy = plans.duplicatePlan(id);
  assert.deepEqual(shown(plans.getPlan(copy.id)), shown(plans.getPlan(id)));
});

test('a database built without the column still saves and opens plans, every reading on the reference only', () => {
  const db = open({ display: false });
  const plans = createMassPlanService(db);
  const { id } = plans.createPlan({ name: 'Sunday', liturgicalDate: DATE });
  plans.savePlan(id, [reading('Gospel', 'gospel', { displayMode: 'fullText' })]);
  assert.deepEqual(shown(plans.getPlan(id)), [['Gospel', null]]);
});

test('the column is added at the end of the migration list, once', () => {
  assert.deepEqual(READING_DISPLAY_MIGRATIONS, ['ALTER TABLE mass_plan_items ADD COLUMN display_json TEXT;']);
  const source = readFileSync(new URL('./announcements.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(source, /\.\.\.PLAN_APPEARANCE_MIGRATIONS,\s*\.\.\.READING_DISPLAY_MIGRATIONS,\s*\.\.\.ROSARY_CONCLUDING_MIGRATIONS,\s*\.\.\.BIBLE_NABRE_MIGRATIONS,\s*\.\.\.MEDIA_STARTER_MIGRATIONS,\s*\.\.\.HYMN_CODE_MIGRATIONS,\s*\.\.\.PW_SCHEDULE_MIGRATIONS,\s*\];/);
});
