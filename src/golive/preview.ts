import type { Lang, SlideLine } from '../../shared/live.js';
import { operatorText } from '../../shared/chords.js';
import type { TextStyle } from '../../shared/text-style';
import { parseSourceId } from '../../shared/bible-ref.js';
import { bibleT } from '../../shared/bible-i18n.js';
import { bridge } from '../live/bridge';
import { liveLyrics } from '../live/liveSongEdits';
import { readingPagesOf } from '../lectionary/pages';
import { refrainMode } from '../lectionary/refrainMode';
import { psalmSlideTexts } from '../../shared/psalm-slides.js';
import { hasResponse } from '../../shared/daily-readings.js';
import { normalizeReadingDisplay, readingView, responseCardText, type ReadingDisplay } from '../../shared/reading-display.js';
import { loadPassage, scriptureSlides } from '../bible/projection';
import { massPartFrame } from '../liturgy/massOrder';
import type { SourceModule } from '../planner/types';
import { noteSource, pickSlides } from '../../shared/notes.js';
import { screenPagesOf } from '../../shared/prayer-screen.js';

/** The text of each slide of one source, and the style the projector applies to it. */
export interface PreviewSlides {
  pages: string[];
  style: TextStyle | null;
}

const lines = (slide: SlideLine[]) => slide.map((line) => line.text).join('\n');

/**
 * The slides one source would put on the screen, read the same way the planner and the decks read them. This only
 * reads: nothing is staged, shown or sent to the Mass Queue. Returns null for a source with no slides to preview.
 * `display` is a Holy Mass plan row's reading choice; a reading previewed with one shows what that row plays (its reference card, or its
 * chosen verses). Without one, the whole reading.
 */
export async function previewFor(module: SourceModule, sourceId: string, lang: Lang, opts: { display?: ReadingDisplay } = {}): Promise<PreviewSlides | null> {
  switch (module) {
    case 'mass_order': {
      const frame = massPartFrame(sourceId, lang);
      if (!frame || frame.kind !== 'deck') return null;
      return { pages: frame.slides.map(lines), style: null };
    }

    case 'lyrics': {
      const hymn = await liveLyrics.getHymn(Number(sourceId));
      if (!hymn) return null;
      return { pages: hymn.stanzas.map((stanza) => operatorText(stanza.lyricsText)), style: hymn.style ?? null };
    }

    case 'lectionary': {
      const [date, readingType] = sourceId.split('|');
      const day = await bridge.lectionary.getDay(date);
      const row = day.readings.find((r) => r.readingType === readingType);
      if (!row) return null;
      const view = opts.display ? readingView({ readingType, citation: row.citation, rawText: row.rawText, display: normalizeReadingDisplay(opts.display), response: row.congregationResponse }) : null;
      if (view?.mode === 'reference') return row.rawText ? { pages: [[readingType, view.reference].filter(Boolean).join('\n')], style: row.style ?? null } : null;
      // The psalm's short card: its reference and its response line, no stanzas.
      if (view?.mode === 'response') return { pages: [[readingType, responseCardText(view.reference, view.response)].filter(Boolean).join('\n')], style: row.style ?? null };
      if (!row.rawText) return null;
      const text = view?.mode === 'fullText' ? view.text : row.rawText;
      // The response of the psalm and of the Prayer of the Faithful stays on every page, as it does on the projector.
      const response = row.congregationResponse.trim();
      const stanzas = readingPagesOf(readingType, text);
      if (readingType === 'Responsorial Psalm' && response && refrainMode() === 'separate') return { pages: psalmSlideTexts(stanzas, response, 'separate'), style: row.style ?? null };
      const pages = stanzas.map((page) => (hasResponse(readingType) && response ? `${response}\n\n${page}` : page));
      return { pages, style: row.style ?? null };
    }

    case 'bible': {
      const ref = parseSourceId(sourceId);
      if (!ref) return null;
      const { book, chapter, verses } = await loadPassage(ref.translationId, ref.bookName, ref.chapter, ref.from, ref.to);
      const slides = scriptureSlides(verses, { bookName: book.name, chapter }, bibleT(lang, 'pageLabel'));
      return { pages: slides.map(lines), style: null };
    }

    case 'notes': {
      const source = noteSource(sourceId);
      const note = source ? await bridge.notes.get(source.id) : null;
      if (!note) return null;
      // A full-screen prayer previews the slides its row plays; a banner or a private note is one card.
      const pages = note.display === 'full' ? pickSlides(screenPagesOf(note), source!.slides).map((p) => p.text) : [note.body];
      return { pages, style: note.style ?? null };
    }

    default:
      return null;
  }
}
