// Tests the Liturgical Content Hub's model: three sections that follow from a note's category, the four entry types of the creation form, and
// the `---` text an edited note opens with.
// Run with: node --test shared/content-hub.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANNOUNCEMENT_CATEGORIES,
  MASS_FLOW_CATEGORIES,
  NOTE_CATEGORIES,
  NOTE_SECTIONS,
  NOTE_TYPES,
  OPERATOR_CATEGORIES,
  PRAYER_CATEGORIES,
  categoriesForType,
  cleanNote,
  dividedNote,
  dividedText,
  sectionOfCategory,
  typeOfNote,
  typeOfSection,
} from './notes.js';
import { stampSplit } from './prayer-split.js';

test('the eight categories saved before the Hub keep their names and order, so saved notes still validate', () => {
  assert.deepEqual(NOTE_CATEGORIES.slice(0, 8), [
    'Mass Intention', 'Oratio Imperata', 'Special Intercession', 'Novena', 'Community Prayer', 'Presider Note', 'Liturgical Cue', 'Choir / Booth Prompt',
  ]);
  assert.equal(new Set(NOTE_CATEGORIES).size, NOTE_CATEGORIES.length, 'no category is listed twice');
});

test('every category a type offers can be saved', () => {
  for (const type of NOTE_TYPES) {
    for (const category of categoriesForType(type)) {
      assert.ok(NOTE_CATEGORIES.includes(category), `${type} offers ${category}`);
      assert.doesNotThrow(() => cleanNote({ title: 'T', category, body: '', display: type === 'operator' ? 'operator' : 'full' }));
    }
  }
});

test('every category belongs to one of the three sections', () => {
  assert.deepEqual([...NOTE_SECTIONS], ['prayers', 'massFlow', 'announcements']);
  for (const c of NOTE_CATEGORIES) assert.ok(NOTE_SECTIONS.includes(sectionOfCategory(c)), c);
  for (const c of PRAYER_CATEGORIES) assert.equal(sectionOfCategory(c), 'prayers', c);
  for (const c of MASS_FLOW_CATEGORIES) assert.equal(sectionOfCategory(c), 'massFlow', c);
  for (const c of ANNOUNCEMENT_CATEGORIES) assert.equal(sectionOfCategory(c), 'announcements', c);
  for (const c of OPERATOR_CATEGORIES) assert.equal(sectionOfCategory(c), 'massFlow', `${c} is a booth cue for the Mass flow`);
  assert.equal(sectionOfCategory('Something else'), 'prayers', 'an unknown category is never lost from the Hub');
});

test('the spec\'s category tags are offered: Community Prayer, Creed, Mass Intention, Pastoral Notice', () => {
  assert.ok(categoriesForType('prayer').includes('Community Prayer'));
  assert.ok(categoriesForType('prayer').includes('Mass Intention'));
  assert.ok(categoriesForType('prayer').includes('Consecration'));
  assert.ok(categoriesForType('massFlow').includes('Creed'));
  assert.ok(categoriesForType('announcement').includes('Pastoral Notice'));
});

test('an operator note can take any category; booth cues come first', () => {
  const offered = categoriesForType('operator');
  assert.deepEqual(offered.slice(0, OPERATOR_CATEGORIES.length), [...OPERATOR_CATEGORIES]);
  assert.deepEqual([...offered].sort(), [...NOTE_CATEGORIES].sort());
});

test('a saved note opens in the form on the type it was made as', () => {
  assert.equal(typeOfNote({ display: 'full', category: 'Novena' }), 'prayer');
  assert.equal(typeOfNote({ display: 'lower', category: 'Creed' }), 'massFlow');
  assert.equal(typeOfNote({ display: 'full', category: 'Emergency Notice' }), 'announcement');
  assert.equal(typeOfNote({ display: 'operator', category: 'Pastoral Notice' }), 'operator', 'a private note is an operator note, whatever its category');
  // A note saved before the Hub with a booth category but shown full screen is still projectable.
  assert.equal(typeOfNote({ display: 'full', category: 'Presider Note' }), 'massFlow');
  assert.equal(typeOfSection('announcements'), 'announcement');
  assert.equal(typeOfSection('massFlow'), 'massFlow');
  assert.equal(typeOfSection('prayers'), 'prayer');
});

test('dividedText puts a --- line after each manual break, and typing it back gives the same note', () => {
  const body = 'One\nTwo\nThree\nFour';
  const split = stampSplit({ mode: 'manual', at: [1, 2] }, body);
  const text = dividedText(body, split);
  assert.equal(text, 'One\nTwo\n---\nThree\n---\nFour');
  const back = dividedNote(text);
  assert.equal(back.body, body);
  assert.deepEqual(back.split.at, [1, 2]);
});

test('dividedText leaves the text as it is for no split, an automatic split, or a split made for older text', () => {
  const body = 'One\nTwo';
  assert.equal(dividedText(body, null), body);
  assert.equal(dividedText(body, { mode: 'auto' }), body);
  const stale = stampSplit({ mode: 'manual', at: [0] }, 'Older\ntext');
  assert.equal(dividedText(body, stale), body, 'a stale split is not drawn as dividers');
  assert.equal(dividedText(body, { mode: 'manual', at: [1, 7] }), body, 'a break after the last line makes no divider');
});

test('a language tag sits at the end of the title and filters entries', async () => {
  const { NOTE_LANGUAGES, matchesLanguage, noteLanguage, stripLanguage, withLanguage } = await import('./notes.js');
  assert.deepEqual([...NOTE_LANGUAGES], ['EN', 'TL', 'CEB']);
  assert.equal(noteLanguage('Our Father [TL]'), 'TL');
  assert.equal(noteLanguage('Gloria (ceb)'), 'CEB');
  assert.equal(noteLanguage('Our Father'), null);
  assert.equal(withLanguage('Our Father [TL]', 'EN'), 'Our Father [EN]');
  assert.equal(withLanguage('Our Father [TL]', ''), 'Our Father');
  assert.equal(stripLanguage('Creed [EN]'), 'Creed');
  assert.ok(matchesLanguage('Creed [EN]', '') && matchesLanguage('Creed [EN]', 'EN') && !matchesLanguage('Creed [EN]', 'TL') && !matchesLanguage('Creed', 'EN'));
  assert.ok(withLanguage('x'.repeat(300), 'TL').length <= 200);
});

test('DUPLICATE keeps category, projection mode, theme and slide breaks, as a new unlinked entry', async () => {
  const { duplicateInput, cleanNote } = await import('./notes.js');
  const note = {
    id: 7, title: 'Creed [TL]', category: 'Creed', body: 'I believe\n\nin one God', display: 'lower', slot: 'creed',
    style: { bgColor: '#4A0E14', textColor: '#FAF6E9' }, split: { mode: 'manual', at: [0] },
  };
  const copy = duplicateInput(note);
  assert.equal(copy.id, undefined, 'a copy is a new entry');
  assert.equal(copy.slot, null);
  assert.equal(copy.title, 'Creed (copy) [TL]');
  assert.deepEqual([copy.category, copy.display, copy.body, copy.style, copy.split], [note.category, note.display, note.body, note.style, note.split]);
  assert.doesNotThrow(() => cleanNote(copy));
});

test('ADD TO PLAN appends the whole entry as a notes row in the chosen block', async () => {
  const { planItemOfNote, noteSource } = await import('./notes.js');
  const item = planItemOfNote({ id: 12, title: 'Prayer of St. Michael' }, 'closing');
  assert.deepEqual(item, { block: 'closing', module: 'notes', sourceId: '12', label: 'Prayer of St. Michael' });
  assert.deepEqual(noteSource(item.sourceId), { id: 12, slides: null });
});

test('the Hub stages through the PREVIEW channel, adds to a plan, and no longer pushes to the queue', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/notes/NotesPrayersView.tsx', import.meta.url), 'utf8');
  assert.match(src, /usePreviewSeat\('hub'/, 'staging goes through the seat on the PREVIEW panel');
  assert.match(src, /reveal\(slideFrameOf\(/);
  assert.match(src, /appendToPlan\(planId/);
  assert.match(src, /Add to plan/);
  assert.doesNotMatch(src, /Push to queue|addToQueue/i);
  assert.match(src, /Duplicate/);
  const present = readFileSync(new URL('../src/notes/present.ts', import.meta.url), 'utf8');
  assert.match(present, /revealStaged\(/, 'the panel is revealed, never opened, so staging stays silent');
});

test('splits (automatic and manual) give slides that fit the screen under the headline, and re-split on change', async () => {
  const { screenPagesOf, fitsScreen, splitSummaryOf, placeBreak } = await import('./prayer-screen.js');
  const sentence = 'Lord, hear our prayer and grant us the grace to live in your peace each day of our lives.';
  const body = Array.from({ length: 14 }, () => sentence).join(' ');
  const note = { title: 'A Long Prayer For The Whole Community', body, style: null, split: null };
  const auto = screenPagesOf(note);
  assert.ok(auto.length > 1);
  for (const p of auto) assert.ok(fitsScreen(p.text, note.title, p.fontPx));
  assert.equal(splitSummaryOf(note).slides, auto.length);

  const lined = { ...note, body: `${body}\nAmen.\nGlory be.` };
  const { split } = placeBreak(lined.body, null, 0);
  const manual = screenPagesOf({ ...lined, split });
  for (const p of manual) assert.ok(fitsScreen(p.text, lined.title, p.fontPx));
  const cleared = screenPagesOf({ ...lined, split: placeBreak(lined.body, split, 0).split });
  assert.notEqual(cleared.length, 0);
  assert.equal(splitSummaryOf({ ...lined, split }).slides, manual.length);
});
