// Telling the language of saved readings, on made-up text. Run with: node --test shared/reading-language.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readingLanguage } from './reading-language.js';

test('each of the three languages is told apart', () => {
  assert.equal(readingLanguage('The Lord said to them that the gift is for you and your house.'), 'en');
  assert.equal(readingLanguage('Sinabi ng Panginoon na hindi niya ito gagawin sapagkat kayo ay kanyang bayan.'), 'tl');
  assert.equal(readingLanguage('Miingon ang Ginoo kanila nga dili kamo mahadlok kay ako uban kaninyo ug sa inyong banay.'), 'ceb');
});

test('too little to go on says nothing', () => {
  assert.equal(readingLanguage(['', 'Alleluia, alleluia.']), null);
});
