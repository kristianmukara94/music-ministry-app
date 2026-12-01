import { useEffect, useState } from 'react';
import { psalmSlides } from '../../shared/psalm-slides.js';
import { paginateSection, pagesOf, withFitter } from '../announcements/paginate';
import { hasResponse, responsePagesOf } from '../../shared/daily-readings.js';
import { bindVerseNumber, mergeTrailingStub } from '../../shared/prose-pagination.js';
import { autoSplitText, needsSplit, ON_AIR_LIMITS } from '../utils/textOptimizer';

/** Psalm verses and intentions sit below the pinned response, so they get less of the slide's height. Auto-paginate measures them the same way. */
export const RESPONSE_HEIGHT_SHARE = 0.6;

/** The projector frame key of one day's reading, so the Lectionary can tell its reading is the one on screen however it got there. */
export const readingKey = (date: string, readingType: string) => `lectionary:${date}|${readingType}`;

/**
 * The one slide count for a reading's text, used by the editor's preview and the Full readings cards alike: `pages` as staged, and
 * `slides` as stepped through, with the psalm's own refrain slides between them in 'separate' mode.
 */
export function lectionarySlides(readingType: string, rawText: string, response: string, refrain: 'header' | 'separate') {
  const pages = rawText.trim() ? readingSlides(readingType, rawText) : [];
  return { pages, slides: psalmSlides(pages, response, readingType === 'Responsorial Psalm' ? refrain : 'header') };
}

const SERIF = '600 78px "Cormorant Garamond"';

/** True once the slides' serif face is loaded. Text measured before that is cut by the fallback face, so callers measure again. */
export function useSlideFontReady(): boolean {
  const [ready, setReady] = useState(() => document.fonts.check(SERIF));
  useEffect(() => {
    if (!ready) void document.fonts.load(SERIF).finally(() => setReady(true));
  }, [ready]);
  return ready;
}

/**
 * The slides a saved reading is shown as. A psalm or a Prayer of the Faithful has one slide per stanza or intention, and one too tall for the
 * screen is split again with the projector's own fit test, so no line is cut off. Other readings break at their --- lines, as they always have.
 */
export function readingPagesOf(readingType: string, rawText: string): string[] {
  if (!hasResponse(readingType)) return pagesOf(rawText);
  const pages = responsePagesOf(rawText);
  if (pages.length === 0) return [];
  // Readings and psalms are set in serif on the projector, so they are measured in serif too.
  return withFitter((fits) => pages.flatMap((page) => paginateSection(page, fits)), RESPONSE_HEIGHT_SHARE, 'serif');
}

/**
 * The slides a reading is staged as, in the Lectionary and in the Holy Mass. A psalm or a Prayer of the Faithful is cut as readingPagesOf
 * cuts it. A spoken reading keeps the operator's --- breaks, and a page still too long to read on air is cut by the Text Boundary Optimizer at
 * its paragraphs and full stops, so a reading pasted in one piece still plays as numbered slides with nothing cut off.
 */
export function readingSlides(readingType: string, rawText: string): string[] {
  if (hasResponse(readingType)) return readingPagesOf(readingType, rawText);
  return pagesOf(rawText).flatMap((raw) => {
    // Verse numbers are bound to their first word, so a number never ends a slide while its verse starts the next one.
    const page = raw.split('\n').map(bindVerseNumber).join('\n');
    if (!needsSplit(page, ON_AIR_LIMITS)) return [page];
    // Only the pages the optimizer cut are evened out: a trailing stub of a few words joins the slide before it. The operator's --- breaks stay.
    return mergeTrailingStub(autoSplitText(page, ON_AIR_LIMITS).slides, { source: page });
  });
}
