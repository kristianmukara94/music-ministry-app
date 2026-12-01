// The Responsorial Psalm's slides under the two refrain presentations: 'header' pins "R. ..." above every stanza (the projector's psalm
// frame, as before); 'separate' shows each stanza alone and gives the refrain a slide of its own after it. Pure.
// Run with: node --test shared/psalm-slides.test.js
import { stripResponseMark } from './reading-display.js';

export const REFRAIN_MODES = Object.freeze(['header', 'separate']);

export const normalizeRefrainMode = (mode) => (mode === 'separate' ? 'separate' : 'header');

/** "R. <refrain>", without doubling a mark already typed. '' for no refrain. */
export function refrainLine(response) {
  const text = stripResponseMark(response);
  return text ? `R. ${text}` : '';
}

/** Whether the refrain gets slides of its own: only in 'separate' mode, with a refrain and at least one stanza. */
const separates = (pages, response, mode) => mode === 'separate' && pages.length > 0 && stripResponseMark(response) !== '';

/**
 * The slides in order, each `{ refrain, page, text }`: `page` is the stanza it belongs to, `text` the stanza, or the refrain (without its
 * mark) on a refrain slide.
 */
export function psalmSlides(pages, response, mode) {
  if (!separates(pages, response, mode)) return pages.map((text, page) => ({ refrain: false, page, text }));
  const refrain = stripResponseMark(response);
  return pages.flatMap((text, page) => [{ refrain: false, page, text }, { refrain: true, page, text: refrain }]);
}

/** The slides as plain text, a refrain slide reading "R. ...". */
export const psalmSlideTexts = (pages, response, mode) => psalmSlides(pages, response, mode).map((s) => (s.refrain ? refrainLine(s.text) : s.text));

/**
 * The projector frame of a psalm (or a Prayer of the Faithful, which always uses 'header'). With separate refrain slides it is a deck, so
 * every screen draws it with no rule of its own; a refrain slide's line takes the 'response' role, which carries the response sign.
 */
export function responseFrame({ key, title, response, pages, index = 0, style = null, cardBackdrops, mode = 'header' }) {
  const backdrops = cardBackdrops ? { cardBackdrops } : {};
  if (!separates(pages, response, mode)) return { kind: 'psalm', key, title, response: stripResponseMark(response), pages, index, style, ...backdrops };
  const slides = psalmSlides(pages, response, mode);
  return {
    kind: 'deck',
    key,
    title,
    slides: slides.map((s) => (s.refrain ? [{ role: 'response', text: s.text }] : s.text.split('\n').map((text) => ({ role: 'reader', text })))),
    index,
    style,
    // A refrain slide keeps its stanza's backdrop.
    ...(cardBackdrops ? { cardBackdrops: slides.map((s) => cardBackdrops[s.page] ?? null) } : {}),
  };
}
