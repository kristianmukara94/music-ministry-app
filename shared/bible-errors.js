// Turns whatever went wrong while reading a chapter into a plain, structured answer, so the reader never shows Electron's
// "Error invoking remote method 'bible:getVerses': Error: ..." wrapper. Pure; run with: node --test shared/bible-errors.test.js
import { NOT_CACHED_MESSAGE, NOT_IN_TRANSLATION_MESSAGE } from './api-bible.js';

export const VERSES_REASONS = Object.freeze({ notInTranslation: 'NOT_IN_TRANSLATION', notCached: 'NOT_CACHED', failed: 'FAILED' });

const IPC_PREFIX = /^(?:Uncaught )?(?:Error invoking remote method '[^']*':\s*)?(?:(?:[A-Za-z]*Error):\s*)?/;

/** An error's message without Electron's IPC wrapper or an "Error:" prefix. */
export function cleanIpcMessage(err) {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  return raw.replace(IPC_PREFIX, '').trim() || 'Something went wrong while reading that chapter.';
}

/** `{ ok: false, reason, message }` for a failed chapter read. */
export function versesFailure(err) {
  const message = cleanIpcMessage(err);
  const code = err?.code;
  if (code === 'not-in-translation' || code === 'not-found') return { ok: false, reason: VERSES_REASONS.notInTranslation, message: NOT_IN_TRANSLATION_MESSAGE };
  if (code === 'not-cached' || message.includes(NOT_CACHED_MESSAGE)) return { ok: false, reason: VERSES_REASONS.notCached, message: NOT_CACHED_MESSAGE };
  return { ok: false, reason: VERSES_REASONS.failed, message };
}

/** `{ ok: true, verses }`. */
export const versesSuccess = (verses) => ({ ok: true, verses });
