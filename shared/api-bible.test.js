// Tests for the API.Bible rules: discovery (the 0-Bibles state and the Catholic Imprimatur mapping), USFM chapter ids for the 73-book canon,
// the JSON verse parser, the 30-day refresh rule and the footer. Run with: node --test shared/api-bible.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CATHOLIC_EDITIONS,
  DEFAULT_CHAPTER_COUNTS,
  NOT_CACHED_MESSAGE,
  NO_BIBLES_MESSAGE,
  STALE_AFTER_MS,
  apiBibleFooter,
  appLanguage,
  biblesUrl,
  bookChaptersUrl,
  chapterId,
  chapterUrl,
  describeDiscovery,
  describeHttpError,
  enabledByDefault,
  isCatholicOrPhilippine,
  isPrunableLegacy,
  sortByLabel,
  translationLabel,
  needsRefresh,
  parseBibles,
  parseChapterContent,
  parseChapterId,
  parseChapterList,
  usfmFor,
} from './api-bible.js';
import { CATHOLIC_CANON, translationFooter } from './bible-translations.js';

const bible = (id, abbreviation, extra = {}) => ({ id, abbreviation, name: abbreviation, language: { id: 'eng', name: 'English' }, ...extra });

test('GET /v1/bibles URL and the zero-Bibles state', () => {
  assert.equal(biblesUrl(), 'https://rest.api.bible/v1/bibles?include-full-details=true');
  const none = parseBibles({ data: [] });
  assert.deepEqual(none, []);
  const state = describeDiscovery(none);
  assert.equal(state.kind, 'empty');
  assert.equal(state.message, NO_BIBLES_MESSAGE);
  assert.match(state.message, /^Connected! No Bibles are enabled on this key yet\. Add translations under your App settings at api\.bible, then click Refresh Versions\.$/);
  assert.deepEqual(parseBibles(null), []);
  assert.deepEqual(parseBibles({ data: 'nope' }), []);
});

test('the four Catholic Imprimatur editions map to their uppercase ids', () => {
  const body = {
    data: [
      bible('b907c8622b59a1f7-01', 'NLTCE', { copyright: 'NLT © Tyndale', info: 'Imprimatur' }),
      bible('61fd76eafa1577c2-01', 'GNTD', { copyright: 'GNT © ABS' }),
      bible('179568874c45066f-01', 'engDRA', { copyright: 'Public Domain' }),
      bible('555fef9a6cb31151-02', 'CEVDCI', { copyright: 'CEV © ABS' }),
    ],
  };
  const out = parseBibles(body);
  assert.deepEqual(out.map((b) => b.id), ['NLTCE', 'GNTD', 'ENGDRA', 'CEVDCI']);
  assert.deepEqual(out.map((b) => b.apiId), CATHOLIC_EDITIONS.map((e) => e.apiId));
  assert.ok(out.every((b) => b.known));
  assert.equal(out[2].name, 'Douay-Rheims American 1899');
  assert.equal(out[2].openAccess, true);
  assert.equal(out[0].openAccess, false);
  assert.equal(out[0].copyright, 'NLT © Tyndale');
  assert.equal(describeDiscovery(out).kind, 'ok');
});

test('other enabled Bibles (Cebuano, Tagalog) register under uppercase ids, and never take an existing id', () => {
  const out = parseBibles({
    data: [
      bible('aaaaaaaaaaaaaaaa-01', 'cebBib', { language: { id: 'ceb', name: 'Cebuano' } }),
      bible('bbbbbbbbbbbbbbbb-01', 'ang-dating', { language: { id: 'tgl', name: 'Tagalog' } }),
      bible('cccccccccccccccc-01', 'WEB'),
      bible('dddddddddddddddd-01', 'cebBib'),
      { abbreviation: 'no id' },
    ],
  });
  assert.deepEqual(out.map((b) => b.id), ['CEBBIB', 'ANGDATING', 'WEBAPI', 'CEBBIB2']);
  assert.equal(out[0].language, 'ceb');
  assert.equal(out[0].languageName, 'Cebuano');
  assert.equal(out[1].language, 'tl');
  assert.equal(appLanguage({ id: 'xyz' }), 'en');
});

test('HTTP failures read as plain messages', () => {
  assert.match(describeHttpError(401), /did not accept this key/);
  assert.match(describeHttpError(403), /did not accept this key/);
  assert.match(describeHttpError(429), /too many requests/);
  assert.match(describeHttpError(500), /\(500\)/);
});

test('the 73 books resolve to USFM chapter ids, including the deuterocanon', () => {
  assert.equal(CATHOLIC_CANON.length, 73);
  assert.equal(DEFAULT_CHAPTER_COUNTS.length, 73);
  assert.equal(usfmFor(1), 'GEN');
  assert.equal(usfmFor(66), 'REV');
  assert.deepEqual([67, 68, 69, 70, 71, 72, 73].map(usfmFor), ['TOB', 'JDT', 'WIS', 'SIR', 'BAR', '1MA', '2MA']);
  assert.equal(chapterId(69, 3), 'WIS.3');
  assert.equal(chapterId(40, 5), 'MAT.5');
  assert.equal(chapterId(72, 1), '1MA.1');
  assert.equal(chapterId(74, 1), null);
  assert.equal(chapterId(1, 0), null);
  assert.equal(chapterId(1, 1.5), null);
  for (const book of CATHOLIC_CANON) {
    const id = chapterId(book.number, 1);
    assert.deepEqual(parseChapterId(id), { bookNumber: book.number, code: book.code, chapter: 1 });
  }
  assert.equal(parseChapterId('WIS.intro'), null);
  assert.equal(parseChapterId('XXX.1'), null);
});

test('chapter requests carry the reader options, and a book lists its chapters', () => {
  assert.equal(
    chapterUrl('b907c8622b59a1f7-01', 'WIS.3'),
    'https://rest.api.bible/v1/bibles/b907c8622b59a1f7-01/chapters/WIS.3?content-type=json&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true',
  );
  assert.equal(bookChaptersUrl('b907c8622b59a1f7-01', 'WIS'), 'https://rest.api.bible/v1/bibles/b907c8622b59a1f7-01/books/WIS/chapters');
  assert.deepEqual(parseChapterList({ data: [{ id: 'WIS.intro' }, { id: 'WIS.2' }, { id: 'WIS.1' }] }), [1, 2]);
});

const CHAPTER = {
  data: {
    id: 'WIS.3',
    copyright: 'Douay-Rheims American 1899 — Public Domain',
    content: [
      { name: 'para', type: 'tag', attrs: { style: 's1' }, items: [{ text: 'A Heading', type: 'text', attrs: {} }] },
      {
        name: 'para',
        type: 'tag',
        attrs: { style: 'p' },
        items: [
          { name: 'verse', type: 'tag', attrs: { number: '1', style: 'v', sid: 'WIS 3:1' } },
          { text: 'But the souls of the just  are in the hand of God,', type: 'text', attrs: { verseId: 'WIS.3.1' } },
          { name: 'note', type: 'tag', attrs: { style: 'f' }, items: [{ text: 'a footnote that must not appear', type: 'text', attrs: {} }] },
          { text: ' and the torment of death shall not touch them.[a]', type: 'text', attrs: { verseId: 'WIS.3.1' } },
          { name: 'verse', type: 'tag', attrs: { number: '2-3', style: 'v', sid: 'WIS 3:2-3' } },
          { name: 'char', type: 'tag', attrs: { style: 'wj' }, items: [{ text: 'In the sight of the unwise†', type: 'text', attrs: { verseId: 'WIS.3.2' } }] },
        ],
      },
      {
        name: 'para',
        type: 'tag',
        attrs: { style: 'q' },
        items: [
          { name: 'verse', type: 'tag', attrs: { number: '4', style: 'v' } },
          { text: 'For if in the sight of men *they suffered torments,', type: 'text', attrs: {} },
        ],
      },
    ],
  },
};

test('chapter JSON becomes {verse, text} rows with notes, headings and markers removed', () => {
  assert.deepEqual(parseChapterContent(CHAPTER), [
    { verse: 1, text: 'But the souls of the just are in the hand of God, and the torment of death shall not touch them.' },
    { verse: 2, text: 'In the sight of the unwise' },
    { verse: 4, text: 'For if in the sight of men they suffered torments,' },
  ]);
  assert.deepEqual(parseChapterContent({ data: { content: [] } }), []);
  assert.deepEqual(parseChapterContent(null), []);
});

test('text before the first verse marker (a Psalm heading) joins verse 1', () => {
  const rows = parseChapterContent({
    data: {
      content: [
        {
          name: 'para',
          type: 'tag',
          attrs: { style: 'd' },
          items: [
            { text: 'A psalm of David.', type: 'text', attrs: {} },
            { name: 'verse', type: 'tag', attrs: { number: '1' } },
            { text: 'The Lord is my shepherd.', type: 'text', attrs: {} },
          ],
        },
      ],
    },
  });
  assert.deepEqual(rows, [{ verse: 1, text: 'A psalm of David. The Lord is my shepherd.' }]);
});

test('standard-licence chapters older than 30 days are due a refresh; open access never', () => {
  const now = new Date('2026-12-01T00:00:00Z');
  const fresh = new Date(now.getTime() - 29 * 86400000).toISOString();
  const old = new Date(now.getTime() - STALE_AFTER_MS - 1000).toISOString();
  assert.equal(needsRefresh({ fetchedAt: fresh }, now), false);
  assert.equal(needsRefresh({ fetchedAt: old }, now), true);
  assert.equal(needsRefresh({ fetchedAt: old, openAccess: true }, now), false);
  assert.equal(needsRefresh({ fetchedAt: 'garbage' }, now), true);
});

test('the footer shows the copyright exactly as API.Bible returned it', () => {
  const copyright = 'Holy Bible, New Living Translation, copyright © 1996, 2004, 2015 by Tyndale House Foundation.';
  assert.equal(apiBibleFooter(copyright, 'NLTCE'), copyright);
  assert.equal(translationFooter({ id: 'NLTCE', name: 'New Living Translation Catholic Edition', source: 'api-bible', copyright, license: 'x', attribution: 'y' }), copyright);
  assert.equal(translationFooter({ id: 'NLTCE', name: 'NLT', source: 'api-bible', copyright: '', license: 'x', attribution: 'y' }), 'y');
  assert.match(apiBibleFooter('', 'NLT'), /via API\.Bible/);
  assert.equal(translationFooter({ id: 'WEB', license: 'Public domain', attribution: 'WEB.' }, 'License'), 'License: Public domain. WEB.');
  assert.match(NOT_CACHED_MESSAGE, /^Chapter not cached yet — connect to internet or switch to an offline translation$/);
});

test('editions sharing a dblId collapse to one, preferring the known Catholic edition, then -01', () => {
  const out = parseBibles({
    data: [
      bible('111111111111aaaa-03', 'dupC', { dblId: 'dbl-1' }),
      bible('111111111111aaaa-01', 'dupA', { dblId: 'dbl-1' }),
      bible('555fef9a6cb31151-01', 'cevOld', { dblId: 'dbl-2' }),
      bible('555fef9a6cb31151-02', 'CEVDCI', { dblId: 'dbl-2' }),
      bible('222222222222bbbb-01', 'solo'),
      bible('333333333333cccc-01', 'solo2'),
    ],
  });
  assert.deepEqual(out.map((b) => b.apiId), ['111111111111aaaa-01', '555fef9a6cb31151-02', '222222222222bbbb-01', '333333333333cccc-01']);
  assert.equal(out[1].id, 'CEVDCI');
});

test('only Catholic editions and licensed Bibles switch on by default; the filter keeps Catholic and Philippine Bibles', () => {
  const out = parseBibles({
    data: [
      bible('b907c8622b59a1f7-01', 'NLTCE', { copyright: 'NLT © Tyndale' }),
      bible('179568874c45066f-01', 'engDRA', { copyright: 'Public Domain' }),
      bible('aaaaaaaaaaaaaaa1-01', 'lic', { copyright: '© A Publisher. All rights reserved.' }),
      bible('aaaaaaaaaaaaaaa2-01', 'pd', { copyright: 'Public Domain' }),
      bible('aaaaaaaaaaaaaaa3-01', 'cc', { copyright: 'Creative Commons BY 4.0' }),
      bible('aaaaaaaaaaaaaaa4-01', 'fra', { language: { id: 'fra', name: 'French' }, copyright: 'Public Domain' }),
      bible('aaaaaaaaaaaaaaa5-01', 'ceb', { language: { id: 'ceb', name: 'Cebuano' }, copyright: 'Public Domain' }),
      bible('aaaaaaaaaaaaaaa6-01', 'vulg', { language: { id: 'lat', name: 'Latin' }, name: 'Clementine Vulgate', copyright: 'Public Domain' }),
    ],
  });
  assert.deepEqual(out.filter(enabledByDefault).map((b) => b.id), ['NLTCE', 'ENGDRA', 'LIC']);
  assert.deepEqual(out.filter(isCatholicOrPhilippine).map((b) => b.id), ['NLTCE', 'ENGDRA', 'LIC', 'PD', 'CC', 'CEBAPI', 'VULG']);
});

test('open-access / unlicensed Bibles are not on by default; Catholic and licensed ones are', () => {
  assert.equal(enabledByDefault({ known: true }), true);
  assert.equal(enabledByDefault({ openAccess: false, copyright: '' }), false);
  assert.equal(enabledByDefault({ openAccess: false, copyright: 'Public Domain' }), false);
  assert.equal(enabledByDefault({ openAccess: false, copyright: 'Licensed by CC-BY 4.0' }), false);
  assert.equal(enabledByDefault({ openAccess: false, copyright: '© Tyndale House Foundation', license: 'API.Bible licence' }), true);
});

test('labels carry the uppercase code and sort A–Z ignoring case', () => {
  assert.equal(translationLabel('NLTCE', 'New Living Translation Catholic Edition'), 'NLTCE — New Living Translation Catholic Edition');
  assert.equal(translationLabel('gntd', 'Good News Translation'), 'GNTD — Good News Translation');
  assert.equal(translationLabel('ENGDRA', 'ENGDRA'), 'ENGDRA');
  assert.equal(translationLabel('ENGDRA', 'ENGDRA — Douay-Rheims'), 'ENGDRA — Douay-Rheims');
  const labels = ['NLTCE — x', 'engdra — y', 'GNTD — z', 'CEVDCI — w'].map((label) => ({ label }));
  assert.deepEqual(sortByLabel(labels).map((o) => o.label), ['CEVDCI — w', 'engdra — y', 'GNTD — z', 'NLTCE — x']);
});

test('only untouched, undownloaded, unlicensed rows are prunable', () => {
  const row = { known: false, touched: false, cachedChapters: 0, openAccess: true, copyright: '' };
  assert.equal(isPrunableLegacy(row), true);
  assert.equal(isPrunableLegacy({ ...row, touched: true }), false);
  assert.equal(isPrunableLegacy({ ...row, cachedChapters: 3 }), false);
  assert.equal(isPrunableLegacy({ ...row, known: true }), false);
  assert.equal(isPrunableLegacy({ ...row, openAccess: false, copyright: '© Licensor' }), false);
});
