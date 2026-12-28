// Chords kept with a song: saving from the Chord Editor and from Find Lyrics, the duplicate warning, searching, and what never leaves this
// computer. The laptop's schema is real and in memory. Run with: node --test electron/lyrics-chords.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

register(new URL('./test-support/electron-hook.mjs', import.meta.url));
const { HYMN_DELETE_MIGRATIONS, HYMN_FILING_MIGRATIONS, HYMN_FONT_SCALE_MIGRATIONS, HYMN_DEFAULT_SLIDES_MIGRATIONS, HYMN_CODE_MIGRATIONS, LYRICS_MIGRATIONS, LYRICS_STYLE_MIGRATIONS, createLyricsService } = await import('./lyrics.js');
const { SONG_CATEGORY_MIGRATIONS, SONG_CATEGORY_MODE_MIGRATIONS, SONG_SCOPE_MIGRATIONS, createSongCategoryService } = await import('./song-categories.js');
const { SONG_ROWS_SQL, buildSongList } = await import('./song-sync.js');
const { TRANSFER_MIGRATIONS } = await import('./transfer.js');
const { PW_MIGRATIONS } = await import('./pw-sessions.js');
const { MASS_PLAN_MIGRATIONS, PLAN_BIBLE_MIGRATIONS, PLAN_COMMUNION_MIGRATIONS, PLAN_CUSTOM_MIGRATIONS, PLAN_LANGUAGE_MIGRATIONS, PLAN_NOTES_MIGRATIONS } = await import('./mass-plans.js');
const { PLAN_SYNC_MIGRATIONS } = await import('./plan-sync-schema.js');
const { LECTIONARY_MIGRATIONS } = await import('./lectionary.js');
const { MEDIA_MIGRATIONS } = await import('./media.js');
const { BIBLE_MIGRATIONS } = await import('./bible-seed.js');
const { PRAYER_NOTES_MIGRATIONS } = await import('./notes.js');

function library() {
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
    ...PLAN_CUSTOM_MIGRATIONS, ...PLAN_NOTES_MIGRATIONS, ...PW_MIGRATIONS, ...PLAN_COMMUNION_MIGRATIONS, ...SONG_CATEGORY_MIGRATIONS, ...SONG_SCOPE_MIGRATIONS, ...SONG_CATEGORY_MODE_MIGRATIONS, ...TRANSFER_MIGRATIONS, ...PLAN_SYNC_MIGRATIONS,
    ...LECTIONARY_MIGRATIONS, ...MEDIA_MIGRATIONS, ...BIBLE_MIGRATIONS, ...PRAYER_NOTES_MIGRATIONS]) db.exec(sql);
  createSongCategoryService(db).createSongCategory({ name: 'General' });
  const announced = [];
  return { db, announced, service: createLyricsService(db, { onLyricsChanged: (id) => announced.push(id) }) };
}

const RAW = '[Intro]\nG  C\n\n[Verse 1]\n[G]Amazing [C]grace, how sweet\nThe [D/F#]sound\n\n[Chorus]\nPraise [G]God';
const input = (over = {}) => ({ title: 'Amazing Grace', composer: 'John Newton', songCategory: 'General', language: 'EN', musicalKey: 'G', raw: RAW, ...over });
const slides = (hymn) => hymn.stanzas.map(({ id, stanzaType, lyricsText }) => ({ id, stanzaType, lyricsText }));

test('a song is stored with its chords, and found by its words as they are sung', () => {
  const { service } = library();
  const { id } = service.importHymn(input());
  const hymn = service.getHymn(id);
  assert.deepEqual(hymn.stanzas.map((s) => s.stanzaType), ['Intro', 'Verse 1', 'Chorus']);
  assert.equal(hymn.stanzas[1].lyricsText, '[G]Amazing [C]grace, how sweet\nThe [D/F#]sound');
  for (const search of ['amazing grace', 'grace, how', 'the sound', 'praise god']) assert.deepEqual(service.listHymns({ search }).map((h) => h.id), [id], search);
  assert.deepEqual(service.listHymns({ search: 'amazing love' }), []);
});

test('an import is refused a number, a chord line or a cue as its title, and a song with no words', () => {
  const { service } = library();
  for (const [title, say] of [['106', /page number/], ['Am D G C', /chord line/], ['Ref: Salamat', /section cue/], ['Intro: G - Dm7', /section cue/], ['  ', /title/]]) assert.throws(() => service.importHymn(input({ title })), say, title);
  assert.throws(() => service.importHymn(input({ raw: '[Intro]\nG  C' })), /no words to sing/);
  assert.equal(service.listHymns().length, 0, 'nothing was written');
  const { id } = service.importHymn(input({ title: 'ALELUYA\t37' }));
  assert.deepEqual([service.getHymn(id).title, service.getHymn(id).hymnalCode], ['ALELUYA', '37']);
  assert.equal(service.getHymn(service.importHymn(input({ title: 'Bridge Over the River   12', hymnalCode: 'A-9' })).id).hymnalCode, 'A-9', 'a code typed by hand is kept');
});

test('the duplicate warning finds the same title in any case, accents or punctuation, and the same code; deleted songs do not count', () => {
  const { service } = library();
  const a = service.importHymn(input({ title: 'Pagbabalik-Loób', hymnalCode: '42' })).id;
  const b = service.importHymn(input({ title: 'Aleluya', hymnalCode: '7' })).id;
  assert.deepEqual(service.findSongMatches({ title: 'PAGBABALIK LOOB!' }).map((m) => [m.id, m.by]), [[a, 'title']]);
  assert.deepEqual(service.findSongMatches({ title: 'Something else', code: '7' }).map((m) => [m.id, m.by]), [[b, 'code']]);
  assert.deepEqual(service.findSongMatches({ title: 'aleluya', code: '42' }).map((m) => m.by), ['title', 'code'], 'the title match comes first');
  assert.deepEqual(service.findSongMatches({ title: 'Aleluya sa Dios' }), []);
  assert.deepEqual(service.findSongMatches({ title: ' ', code: '' }), []);
  assert.deepEqual(service.findSongMatches(), []);
  service.deleteHymn(b);
  assert.deepEqual(service.findSongMatches({ title: 'Aleluya' }), []);
});

test('the Chord Editor saves chords, key and a new band slide; ids, title and filing stay', () => {
  const { service, announced } = library();
  const { id } = service.importHymn(input());
  const before = service.getHymn(id);
  announced.length = 0;
  const next = slides(before).map((s) => ({ ...s, lyricsText: s.lyricsText.replaceAll('[G]', '[A]') }));
  next.splice(2, 0, { id: null, stanzaType: 'Instrumental', lyricsText: '{c: Band only build-up. Drums in the 2nd time.}\n[A] [D]\n\n' });
  assert.deepEqual(service.saveChords(id, { musicalKey: 'A', stanzas: next }), { id, stanzaCount: 4 });
  const after = service.getHymn(id);
  assert.deepEqual(after.stanzas.map((s) => s.stanzaType), ['Intro', 'Verse 1', 'Instrumental', 'Chorus']);
  assert.deepEqual(after.stanzas.filter((s) => s.stanzaType !== 'Instrumental').map((s) => s.id), before.stanzas.map((s) => s.id));
  assert.equal(after.stanzas[2].lyricsText, '{c: Band only build-up. Drums in the 2nd time.}\nA  D');
  assert.equal(after.musicalKey, 'A');
  for (const field of ['title', 'composer', 'category', 'songCategory', 'primaryCategory', 'language', 'hymnalCode', 'fontScale']) assert.deepEqual(after[field], before[field], field);
  assert.deepEqual(announced, [id], 'open windows reload the song once');
  // The song form reads it back whole.
  const { raw } = { raw: after.stanzas.map((s) => `[${s.stanzaType}]\n${s.lyricsText}`).join('\n\n') };
  service.editHymn(id, input({ musicalKey: 'A', raw }));
  assert.deepEqual(service.getHymn(id).stanzas.map((s) => [s.stanzaType, s.lyricsText]), after.stanzas.map((s) => [s.stanzaType, s.lyricsText]));
});

test('the Chord Editor never loses words: a sung slide cannot be dropped or emptied, and nothing is written when it is refused', () => {
  const { service } = library();
  const { id } = service.importHymn(input());
  const before = service.getHymn(id);
  const all = slides(before);
  const save = (stanzas) => () => service.saveChords(id, { stanzas });
  assert.throws(save(all.slice(0, 2)), /Chorus is missing/);
  assert.throws(save(all.map((s) => (s.stanzaType === 'Verse 1' ? { ...s, lyricsText: 'G  C' } : s))), /Verse 1 has no words left/);
  assert.throws(save([...all, { id: 9999, stanzaType: 'Tag', lyricsText: 'x' }]), /changed somewhere else/);
  assert.throws(save([...all, { id: all[0].id, stanzaType: 'Intro', lyricsText: 'G' }]), /changed somewhere else/, 'one slide twice');
  assert.throws(save([...all, { id: null, stanzaType: 'Whatever', lyricsText: 'G' }]), /needs a section/);
  assert.throws(save(all.map((s) => (s.stanzaType === 'Chorus' ? { ...s, lyricsText: `${s.lyricsText}\n[Bridge]\nmore` } : s))), /starts a new section/);
  assert.throws(save([]), /missing/);
  assert.deepEqual(service.getHymn(id), before);
  // A band slide can go, by leaving it out or emptying it.
  service.saveChords(id, { stanzas: all.slice(1) });
  assert.deepEqual(service.getHymn(id).stanzas.map((s) => s.id), all.slice(1).map((s) => s.id));
  service.deleteHymn(id);
  assert.throws(save(all.slice(1)), /was deleted/);
  assert.throws(() => service.saveChords(12345, { stanzas: all }), /no longer exists/);
});

test("a song's saved slides keep their cuts and looks when only the chords change, and get the new chords", () => {
  const { service } = library();
  const { id } = service.importHymn(input());
  const [intro, verse, chorus] = slides(service.getHymn(id));
  service.saveDefaultSlides(id, [
    { label: 'Verse 1', lines: ['Amazing grace, how sweet'], style: { fontScale: 1.5 } },
    { label: 'Verse 1', lines: ['The [D/F#]sound'], notes: 'Softly' },
    { label: 'Chorus', lines: ['Praise [G]God'] },
    { label: 'Chorus', lines: ['Reworded [G]on air'] },
  ]);
  const up = (s) => ({ ...s, lyricsText: s.lyricsText.replaceAll('[G]', '[A]').replaceAll('[C]', '[D]').replaceAll('[D/F#]', '[E/G#]').replace('G  C', 'A  D') });
  service.saveChords(id, { musicalKey: 'A', stanzas: [intro, verse, chorus].map(up) });
  const kept = service.getHymn(id).defaultSlides;
  assert.deepEqual(kept.slides.map((s) => s.lines), [['[A]Amazing [D]grace, how sweet'], ['The [E/G#]sound'], ['Praise [A]God'], ['Reworded on air']]);
  assert.equal(kept.slides[0].style.fontScale, 1.5);
  assert.equal(kept.slides[1].notes, 'Softly');
  // A changed word is a rewritten song: its slides are paged again, as after any other edit.
  service.saveChords(id, { stanzas: slides(service.getHymn(id)).map((s) => ({ ...s, lyricsText: s.lyricsText.replace('sweet', 'bitter') })) });
  assert.equal(service.getHymn(id).defaultSlides, null);
});

test('the song list sent to the website names no chord and no line of the words', () => {
  const { service, db } = library();
  const { id } = service.importHymn(input({ hymnalCode: '106' }));
  service.saveChords(id, { musicalKey: 'A', stanzas: [...slides(service.getHymn(id)), { id: null, stanzaType: 'Outro', lyricsText: '{c: Drums out}\nA' }] });
  assert.doesNotMatch(SONG_ROWS_SQL, /hymn_stanzas|lyrics|stanza|chord|default_slides/i);
  const rows = db.prepare(SONG_ROWS_SQL).all();
  assert.equal(rows.length, 1);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['hymnal_code', 'language', 'musical_key', 'primary_category', 'song_category', 'title', 'uuid']);
  const list = buildSongList(rows);
  const songs = Array.isArray(list) ? list : list.songs;
  assert.deepEqual(Object.keys(songs[0]).sort(), ['category', 'code', 'id', 'key', 'language', 'scope', 'title']);
  assert.doesNotMatch(JSON.stringify(list), /Amazing grace, how|\[G\]|\[A\]|D\/F#|E\/G#|Drums|Praise/);
});
