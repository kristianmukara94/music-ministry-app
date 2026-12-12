// The Bible screen: where it opens, its book filter, its Plan list, its default translation and its one-row dock.
// Run with: node --test shared/bible-screen.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { defaultPlanId, filterBooks, listedBooks, parsePlace, plansByDate, QUICK_PASSAGES, resolvePlace } from './bible-screen.js';
import { translationForLang } from './bible-default.js';
import { resolveBookCode } from './bible-ref.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const deck = read('src/bible/BibleDeck.tsx');
const { books } = JSON.parse(read('resources/bible/web.json'));

test('the reader opens on the last-viewed chapter, else Genesis 1', () => {
  assert.deepEqual(parsePlace(null), { bookNumber: 1, chapter: 1 });
  assert.deepEqual(parsePlace('{"bookNumber":0,"chapter":2}'), { bookNumber: 1, chapter: 1 });
  assert.deepEqual(parsePlace('nonsense'), { bookNumber: 1, chapter: 1 });
  assert.deepEqual(parsePlace('{"bookNumber":43,"chapter":3}'), { bookNumber: 43, chapter: 3 });
});

test('the book filter matches names and abbreviations across all 73 books', () => {
  const codes = (q) => filterBooks(books, q).map((b) => b.code);
  assert.equal(filterBooks(books, '  ').length, 73);
  assert.deepEqual(codes('tob'), ['TOB']);
  assert.deepEqual(codes('Jn'), ['JHN']);
  assert.deepEqual(codes('1 cor'), ['1CO']);
  assert.deepEqual(codes('psal'), ['PSA']);
  assert.deepEqual(codes('macc'), ['1MA', '2MA']);
  assert.deepEqual(codes('zzz'), []);
});

test('a typed filter lists books from both Testaments whichever tab is open', () => {
  for (const tab of ['OT', 'NT']) {
    const found = listedBooks(books, 'jo', tab);
    assert.deepEqual([...new Set(found.map((b) => b.testament))].sort(), ['NT', 'OT']);
    assert.deepEqual(found, filterBooks(books, 'jo'));
    for (const blank of ['', '  ']) {
      const listed = listedBooks(books, blank, tab);
      assert.ok(listed.length > 0 && listed.every((b) => b.testament === tab));
    }
  }
});

test('every quick passage names a book the data has', () => {
  for (const { book } of QUICK_PASSAGES) assert.ok(books.some((b) => b.code === resolveBookCode(book)), book);
});

test('plans are listed by date and default to the active or nearest upcoming Holy Mass', () => {
  const sorted = plansByDate([
    { id: 1, liturgicalDate: '2026-12-13' },
    { id: 2, liturgicalDate: '2026-11-29' },
    { id: 3, liturgicalDate: '2026-12-06', massTime: '9:00 AM' },
    { id: 4, liturgicalDate: '2026-12-06', massTime: '6:00 AM' },
  ]);
  assert.deepEqual(sorted.map((p) => p.id), [2, 4, 3, 1]);
  assert.equal(defaultPlanId(sorted, '2026-12-02'), 4);
  assert.equal(defaultPlanId(sorted, '2026-12-02', 3), 3);
  assert.equal(defaultPlanId(sorted, '2026-12-02', 2), 4);
  assert.equal(defaultPlanId(sorted, '2027-01-01'), 1);
  assert.equal(defaultPlanId([], '2026-12-02'), null);
});

test('nothing on the Bible screen adds to the Service Queue, and the dock wraps instead of scrolling sideways', () => {
  assert.doesNotMatch(deck, /addToQueue|queueVerse|sendToQueue|addedToQueue|\+Click to queue/);
  assert.doesNotMatch(read('shared/bible-i18n.js'), /addToQueue|addedToQueue|queueNote/);
  assert.match(deck, /<footer className="[^"]*shrink-0[^"]*flex-wrap/);
  assert.doesNotMatch(deck, /<footer className="[^"]*sticky/);
  assert.match(deck, /: translationForLang\(lang, translations \?\? \[\]\)/);
});

test('the Bible previews in the global PREVIEW panel, and the reader header wraps instead of clipping', () => {
  assert.match(deck, /usePreviewSeat\('bible'/);
  assert.doesNotMatch(deck, /<FloatingPreview|<SlidePreview/);
  assert.equal(existsSync(new URL('../src/bible/FloatingPreview.tsx', import.meta.url)), false);
  assert.match(deck, /flex min-w-0 flex-wrap items-end /);
});

test('switching to a New Testament only translation while on 2 Chronicles lands on Matthew 1', () => {
  const ntOnly = books.map((b) => ({ ...b, available: b.testament === 'NT' }));
  const chr2 = books.find((b) => b.code === '2CH').number;
  const place = resolvePlace(ntOnly, chr2, 1);
  assert.deepEqual({ ...place }, { bookNumber: 40, chapter: 1, testament: 'NT', moved: true, bookName: books.find((b) => b.number === 40).name });
  // A book the translation has stays put, chapter and all; a full Bible never moves; no books yet means no decision.
  assert.deepEqual({ ...resolvePlace(ntOnly, 43, 3) }, { bookNumber: 43, chapter: 3, testament: 'NT', moved: false });
  assert.equal(resolvePlace(books, chr2, 5).moved, false);
  assert.equal(resolvePlace([], chr2, 1), null);
  assert.equal(resolvePlace(books.map((b) => ({ ...b, available: false })), chr2, 1), null);
});

test('the reader clears stale verses before every chapter load, and uses the structured answer', () => {
  const load = deck.slice(deck.indexOf('const key = `${translationId}:${bookNumber}:${chapter}`;'));
  assert.ok(load.indexOf('setVerses([])') < load.indexOf('.getVersesResult(translationId'), 'verses are cleared before the read starts');
  assert.match(deck, /result\.reason === 'NOT_IN_TRANSLATION'/);
  assert.match(deck, /resolvePlace\(books, bookNumber, chapter\)/);
  assert.match(deck, /disabled=\{!there\}/, 'books the translation lacks cannot be clicked');
  assert.doesNotMatch(deck, /\.getVerses\(/);
});

test('an English reader defaults to a complete standard Bible, never a partial API.Bible edition', () => {
  const list = [{ id: 'KP25', language: 'en', source: 'api-bible' }, { id: 'ASV', language: 'en' }, { id: 'KJV', language: 'en' }];
  assert.equal(translationForLang('en', list), 'KJV');
  assert.equal(translationForLang('en', [list[0], list[1]]), 'ASV');
  assert.equal(translationForLang('en', [list[0], { id: 'OTHER', language: 'en' }]), 'OTHER');
  assert.equal(translationForLang('en', [{ id: 'WEB', language: 'en' }, ...list]), 'WEB');
});
