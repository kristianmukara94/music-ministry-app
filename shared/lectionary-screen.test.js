// The Lectionary screen: its default Bible, its card footers, header action, psalm refrain field and folded cards.
// Run with: node --test shared/lectionary-screen.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { translationForLang } from './bible-default.js';
import { lectT } from './lectionary-i18n.js';

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const deck = read('src/lectionary/LectionaryDeck.tsx');
const cards = read('src/lectionary/FullReadings.tsx');
const bibles = [{ id: 'WEB', language: 'en' }, { id: 'TGL', language: 'tl' }, { id: 'CEB', language: 'ceb' }];

test('the default Bible follows the app language, among those installed', () => {
  for (const [lang, id] of [['en', 'WEB'], ['tl', 'TGL'], ['ceb', 'CEB']]) assert.equal(translationForLang(lang, bibles), id);
  assert.equal(translationForLang('ceb', []), 'CEB');
  assert.equal(translationForLang('ceb', bibles.slice(0, 2)), 'WEB');
  assert.equal(translationForLang('tl', [{ id: 'OTHER', language: 'tl' }]), 'OTHER');
  assert.match(deck, /pickedBible \?\? translationForLang\(lang, translations\)/);
});

test('a card offers Edit and Go Live Now only, and nothing adds to the Service Queue', () => {
  for (const source of [cards, read('src/services/lectionaryService.ts')]) assert.doesNotMatch(source, /addToQueue|addReadingToQueue|addedToQueue/);
  assert.equal(lectT('en', 'addToQueue'), 'addToQueue');
});

test('Apply All sits in the page header, and the slot list names books in full', () => {
  assert.match(deck, /<ApplyAllReadings [^\n]*\/>\n\s*<\/header>/);
  assert.match(deck, /expandReference\(citationFor\(day, type\)\)/);
});

test('the psalm refrain is typed below the citation, in its own casing, and heads its card', () => {
  assert.ok(deck.indexOf("t('refrainLabel')") > deck.indexOf("t('citation')"));
  assert.match(deck, /text-accent normal-case outline-none/);
  assert.match(cards, /normal-case">R\. \{response\}/);
});

test('cards list three slides until asked, without a scrollbar of their own', () => {
  assert.match(cards, /const CARD_SLIDES = 3;/);
  assert.match(cards, /t\('showAllSlides', \{ n: slides\.length \}\)/);
  assert.doesNotMatch(cards, /overflow-y-auto|max-h-/);
});
