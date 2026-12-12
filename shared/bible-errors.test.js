// Run with: node --test shared/bible-errors.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanIpcMessage, versesFailure, versesSuccess } from './bible-errors.js';
import { NOT_CACHED_MESSAGE, NOT_IN_TRANSLATION_MESSAGE } from './api-bible.js';

test('Electron IPC wrappers never survive into a message', () => {
  assert.equal(cleanIpcMessage(new Error("Error invoking remote method 'bible:getVerses': Error: API.Bible does not have that Bible or chapter.")), 'API.Bible does not have that Bible or chapter.');
  assert.equal(cleanIpcMessage(new Error('Plain.')), 'Plain.');
  assert.match(cleanIpcMessage(new Error('')), /Something went wrong/);
});

test('failures are classified into structured results', () => {
  assert.deepEqual({ ...versesFailure(Object.assign(new Error('x'), { code: 'not-in-translation' })) }, { ok: false, reason: 'NOT_IN_TRANSLATION', message: NOT_IN_TRANSLATION_MESSAGE });
  assert.equal(versesFailure(Object.assign(new Error('404'), { code: 'not-found' })).reason, 'NOT_IN_TRANSLATION');
  assert.equal(versesFailure(new Error(NOT_CACHED_MESSAGE)).reason, 'NOT_CACHED');
  assert.deepEqual({ ...versesFailure(new Error('Disk on fire')) }, { ok: false, reason: 'FAILED', message: 'Disk on fire' });
  assert.deepEqual({ ...versesSuccess([1]) }, { ok: true, verses: [1] });
});
