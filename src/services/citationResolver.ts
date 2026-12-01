// A Lectionary citation turned into reading text from the offline Bible, ready for the editor and its slides.
//
// The text is the shipped Bible translation's (WEB, TGL or CEB), not the lectionary translation read at Mass in the Philippines, and psalm
// verse numbers can differ by one or two where a psalm has a title. It is a starting point the operator checks and saves; the Lectionary
// says where it came from until then.
import { bibleDraftText } from '../../shared/bible-draft.js';
import { readingSlides } from '../lectionary/pages';
import type { ReadingType } from '../lectionary/types';
import { getTranslations, getVersesByCitation, type CitationLookup } from './bibleService';

export interface ResolvedScripture {
  citation: string;
  translationId: string;
  book: string;
  chapter: number;
  startVerse: number;
  endVerse: number;
  /** For the editor: one verse to a line with no verse numbers, a psalm's stanzas split by blank lines, and the ending or acclamation. */
  text: string;
  /** The slides it plays as, cut by the same Text Boundary Optimizer budget the projector uses, so no slide is cut off. */
  slides: string[];
}

export type ResolveResult = { status: 'ok'; scripture: ResolvedScripture } | Exclude<CitationLookup, { status: 'ok' }>;

/** Parts whose text is scripture. The Prayer of the Faithful is the parish's own. */
export const fromScripture = (readingType: ReadingType) => readingType !== 'Prayer of the Faithful';

export async function resolveCitationToText(citation: string, readingType: ReadingType, translationId = 'WEB', date?: string): Promise<ResolveResult> {
  const lookup = await getVersesByCitation(citation, translationId);
  if (lookup.status !== 'ok') return lookup;
  const { result } = lookup;
  const language = (await getTranslations().catch(() => [])).find((tr) => tr.id === translationId)?.language ?? 'en';

  const text = bibleDraftText(result.passages, readingType, { language, date });

  const first = result.passages[0][0];
  const last = result.passages.at(-1)!.at(-1)!;
  return {
    status: 'ok',
    scripture: {
      citation,
      translationId,
      book: result.bookName,
      chapter: first.chapter,
      startVerse: first.verse,
      endVerse: last.verse,
      text,
      slides: readingSlides(readingType, text),
    },
  };
}
