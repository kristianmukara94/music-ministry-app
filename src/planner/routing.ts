import { isAnyOutputLive } from '../../shared/live.js';
import type { Frame, QueueItem } from '../../shared/live.js';
import { bridge } from '../live/bridge';
import { liveLyrics } from '../live/liveSongEdits';
import { dispatch, useLive } from '../live/store';
import { turnOnProjectorAndGo } from '../live/startup';
import { massPartFrame } from '../liturgy/massOrder';
import { readingKey, readingSlides } from '../lectionary/pages';
import { refrainMode } from '../lectionary/refrainMode';
import { psalmSlides, responseFrame } from '../../shared/psalm-slides.js';
import { hasResponse } from '../../shared/daily-readings.js';
import { expandReference, normalizeReadingDisplay, readingUnits, readingView, responseCardText, takesDisplay, type ReadingDisplay } from '../../shared/reading-display.js';
import { cardBackdropsForPages, pageVerses, resolveCardBackdrop } from '../../shared/card-background.js';
import { calendarDayOf } from '../../shared/liturgical-calendar.js';
import { loadPassage, scriptureSlides } from '../bible/projection';
import { parseSourceId } from '../../shared/bible-ref.js';
import { announcementSource } from '../../shared/flow-insert.js';
import { bibleT } from '../../shared/bible-i18n.js';
import { setUi, useUi } from '../state/ui';
import { slideFramesOf, stagePrayer, takePrayer } from '../notes/present';
import type { Note } from '../notes/types';
import { openQuickLivePreview } from '../golive/quickLiveSession';
import { songTitleFrame, textRowActions } from '../../shared/stage-plan-row.js';
import { slotById } from '../../shared/mass-slots.js';
import { isPsalmCard, psalmDraftFrame } from '../../shared/preview-bar.js';
import { announcementFrame } from '../announcements/frames';
import { frameForWhiteboardSlide } from '../whiteboard/projectSlide';
import { uiLangOf } from '../../shared/mass-language.js';
import { goLiveNowActions } from '../../shared/lyrics-live.js';
import { quickLiveBand, songPreviewFrames } from '../praise-worship/useQuickLiveController';
import { planLanguage } from './plan-api';
import { noteSource } from '../../shared/notes.js';
import { assetFrame } from '../media/frame';

/** How a queue item is played. `inPlace` shows songs, announcements and media where the operator is (the Go Live console), without switching panels. */
export interface PlayOptions {
  inPlace?: boolean;
}

/**
 * Stages a Holy Mass song on its title card, with its slot's name above it. Next then goes to its first stanza. Resolves false when the song is gone
 * or has no stanzas.
 */
async function songItemFrame(item: QueueItem): Promise<Frame | null> {
  const hymn = await liveLyrics.getHymn(Number(item.sourceId));
  return hymn && !hymn.deletedAt && hymn.stanzas.length > 0 ? songTitleFrame(hymn, slotById(item.slot)?.name) : null;
}

async function stageSong(item: QueueItem): Promise<boolean> {
  const frame = await songItemFrame(item);
  if (!frame) return false;
  dispatch({ type: 'projector/stage', frame });
  return true;
}

/**
 * Stages an Announcements slide, with the pictures of its folder around it. Resolves false when the slide is gone. A PowerPoint slide from the
 * Whiteboard steps through its Whiteboard folder (its deck), not through every PowerPoint picture, which all share one Announcements folder.
 * A deck slice's row (see deckSlice) steps from its slide to the end of the deck, and an older single slide's row shows its picture alone.
 */
async function announcementItemFrame(sourceId: string): Promise<Frame | null> {
  const source = announcementSource(sourceId);
  if (!source) return null;
  const [list, board] = await Promise.all([bridge.announcements.slides(null), bridge.whiteboard.list().catch(() => [])]);
  const slide = list.find((s) => s.id === source.slideId);
  if (!slide) return null;
  const picture = board.find((w) => w.slideId === slide.id && w.image);
  /** The file a slide was imported from: its own, or for a Whiteboard card its picture's. */
  const fileOf = (s: object) => {
    const id = 'slideId' in s ? (s as { slideId: number | null }).slideId : (s as { id: number }).id;
    return list.find((a) => a.id === id)?.sourceName ?? null;
  };
  /** The slides around `first` that the row plays: all of its deck, the deck from `first` on, or `first` alone. */
  const around = <T extends { folderId: number | null }>(first: T, deck: T[]) => {
    if (source.alone) return [first];
    const same = deck.filter((s) => s.folderId === first.folderId && (!source.deck || fileOf(s) === fileOf(first)));
    return source.from ? same.slice(Math.max(0, same.indexOf(first))) : same;
  };
  return picture ? frameForWhiteboardSlide(picture, around(picture, board.filter((w) => w.image))) : announcementFrame(slide, around(slide, list));
}

async function stageAnnouncement(sourceId: string): Promise<boolean> {
  const frame = await announcementItemFrame(sourceId);
  if (!frame) return false;
  dispatch({ type: 'projector/stage', frame });
  return true;
}

/** Puts a Media Library picture or video on the background layer. Audio plays in the Media Library, so it is skipped. */
async function showMedia(sourceId: string): Promise<void> {
  const asset = (await bridge.media.list()).find((m) => m.id === Number(sourceId));
  const frame = asset ? assetFrame(asset) : null;
  if (!frame) return;
  dispatch({ type: 'background/stage', media: frame });
  dispatch({ type: 'background/take' });
}

/**
 * Opens a Service Queue entry in the module that owns it and stages it there. Resolves true when it staged a frame
 * that should go live now, so the caller takes it. A song takes its first stanza itself once the hymn has loaded.
 */
export async function openQueueItem(item: QueueItem, index: number, opts: PlayOptions = {}): Promise<boolean> {
  // A missing source has nothing to stage, so it cannot be opened.
  if (item.stale) return false;
  dispatch({ type: 'queue/cursor', index });
  switch (item.module) {
    case 'lyrics':
      if (opts.inPlace) return stageSong(item);
      // The song deck loads the hymn, then takes its first stanza live on the queue's account.
      setUi({ view: 'lyrics', pendingFocus: { kind: 'hymn', id: Number(item.sourceId) } });
      return false;

    case 'announcements':
      if (opts.inPlace) return stageAnnouncement(item.sourceId);
      // The deck switches to the slide's folder and stages it.
      setUi({ view: 'announcements', pendingFocus: { kind: 'slide', id: announcementSource(item.sourceId)?.slideId ?? NaN } });
      return false;

    case 'media':
      if (opts.inPlace) {
        await showMedia(item.sourceId);
        return false;
      }
      // Staged on the background layer; the library shows it as staged.
      setUi({ view: 'media', pendingFocus: { kind: 'media', id: Number(item.sourceId) } });
      return false;

    case 'lectionary': {
      const [date, readingType] = item.sourceId.split('|');
      // In place (the Go Live console, the planner's ▷) the operator stays where they are, so stepping through the Mass never leaves it.
      if (!opts.inPlace) setUi({ view: 'lectionary', pendingFocus: { kind: 'reading', date, readingType } });
      // A plan's reading shows as its slot says: the reference only (the default), or its full text, all of it or a range of verses.
      return stageReading(date, readingType, { display: normalizeReadingDisplay(item.display, readingType) });
    }

    case 'mass_order': {
      // A part is shown in the language of the plan it belongs to (Kyrie in Cebuano for a Cebuano Mass), whatever the app's own language.
      const language = await planLanguage(useLive.getState().state.queuePlanId);
      const frame = massPartFrame(item.sourceId, language ? uiLangOf(language) : useUi.getState().lang);
      if (!frame) return false;
      dispatch({ type: 'projector/stage', frame });
      return true;
    }

    case 'custom': {
      // A typed response that fills a slot ("I confess to almighty God") is staged as its own slide, as the planner's ▷ does. A typed row
      // with no slot is an operator note and is never shown.
      const stage = textRowActions(item, index, slotById(item.slot)?.name ?? item.label)?.find((a) => a.type === 'projector/stage');
      if (!stage) return false;
      dispatch(stage);
      return true;
    }

    case 'notes': {
      // A prayer is staged the way its note is shown. Operator-only notes are never staged for the projector.
      const source = noteSource(item.sourceId);
      const note = source ? await bridge.notes.get(source.id) : null;
      if (note) stagePrayer(note, 0, source?.slides);
      return false;
    }

    case 'bible': {
      // The passage is staged here, in the slides the projector will show. The operator stays where they are.
      try {
        return await stageBiblePassage(item.sourceId);
      } catch (err) {
        window.alert(err instanceof Error ? err.message : String(err));
        return false;
      }
    }
  }
  return false;
}

/**
 * The first slide a queue item would put on the projector, built without staging it: what the Go Live console shows when a lineup row is
 * selected but not played, so its slides can be checked and edited while the projector keeps what it shows. Null for an item with no slide of
 * its own (a missing item, a picture or video on the background layer, a lower-third or private note, an empty song).
 */
export async function queueItemFrame(item: QueueItem, index: number): Promise<Frame | null> {
  if (item.stale) return null;
  switch (item.module) {
    case 'lyrics':
      return songItemFrame(item);
    case 'announcements':
      return announcementItemFrame(item.sourceId);
    case 'lectionary': {
      const [date, readingType] = item.sourceId.split('|');
      return (await readingFrame(date, readingType, { display: normalizeReadingDisplay(item.display, readingType) }))?.frame ?? null;
    }
    case 'mass_order': {
      const language = await planLanguage(useLive.getState().state.queuePlanId);
      return massPartFrame(item.sourceId, language ? uiLangOf(language) : useUi.getState().lang);
    }
    case 'custom': {
      const stage = textRowActions(item, index, slotById(item.slot)?.name ?? item.label)?.find((a) => a.type === 'projector/stage');
      return stage && 'frame' in stage ? (stage.frame as Frame) : null;
    }
    case 'notes': {
      const source = noteSource(item.sourceId);
      const note = source ? await bridge.notes.get(source.id).catch(() => null) : null;
      return note?.display === 'full' ? slideFramesOf(note, source?.slides)[0] ?? null : null;
    }
    case 'bible':
      return (await biblePassageFrame(item.sourceId))?.frame ?? null;
  }
  return null;
}

/**
 * Puts a queue item on the projector. Notes are looked up first, so an operator-only note never reaches the screen.
 * The take is tagged as coming from the Mass Queue, so the queue keeps its CURRENT selection.
 */
export async function takeQueueItem(item: QueueItem, index: number, opts: PlayOptions = {}): Promise<void> {
  if (item.module === 'notes') {
    const source = noteSource(item.sourceId);
    const note = source ? await bridge.notes.get(source.id) : null;
    // Every note row becomes the CURRENT selection when it is played, as a Praise & Worship lineup row does, so Next walks on past it. A
    // lower-third note goes to the lower third and a private note shows nothing; the slide on screen stays up under either.
    if (note) dispatch({ type: 'queue/cursor', index });
    if (note?.display === 'full') takePrayer(note, 'MASS_QUEUE', 0, source?.slides);
    else if (note) takePrayer(note);
    return;
  }
  if (await openQueueItem(item, index, opts)) dispatch({ type: 'projector/take', source: 'MASS_QUEUE' });
}

/**
 * Plays the queue item at `index` on the projector: the entry point for the row buttons, the row itself and the steppers.
 * With no output live (the projector or the Remote view), the operator is asked to turn the projector on, and that prompt does the take.
 * A live Remote view is enough to go straight ahead.
 */
export async function playQueueAt(index: number, opts: PlayOptions = {}): Promise<void> {
  const state = useLive.getState().state;
  const item = state.queue[index];
  if (!item) return;
  if (!isAnyOutputLive(state)) {
    // The operator chose to skip for this session: go live in the app only, with no prompt and no projector window.
    if (useUi.getState().projectorPromptChoice === 'skip') {
      await takeQueueItem(item, index, opts);
      return;
    }
    setUi({
      projectorPrompt: {
        label: item.label,
        turnOnAndGo: () => {
          setUi({ projectorPrompt: null });
          turnOnProjectorAndGo(() => {
            void takeQueueItem(item, index, opts).catch((err) => window.alert(err instanceof Error ? err.message : String(err)));
          });
        },
        // Live without the projector: no window opens and the startup helper is not used. The preview shows the item.
        skip: () => {
          setUi({ projectorPrompt: null, projectorPromptChoice: 'skip' });
          void takeQueueItem(item, index, opts).catch((err) => window.alert(err instanceof Error ? err.message : String(err)));
        },
      },
    });
    return;
  }
  await takeQueueItem(item, index, opts);
}

/**
 * Moves the Service Queue position one entry forward (+1) or back (-1), skipping entries whose source is
 * missing, and puts that entry live. Used by Next, Previous and Ctrl+Up / Ctrl+Down.
 */
export async function stepQueue(delta: 1 | -1, opts: PlayOptions = {}): Promise<void> {
  const { queue, queueCursor } = useLive.getState().state;
  if (queue.length === 0) return;
  // Nothing is selected yet: Previous selects the top item. It does not take it live.
  if (queueCursor < 0 && delta < 0) {
    dispatch({ type: 'queue/cursor', index: 0 });
    return;
  }
  let index = queueCursor + delta;
  while (index >= 0 && index < queue.length && queue[index].stale) index += delta;
  if (index < 0 || index >= queue.length) return;
  await playQueueAt(index, opts);
}

/**
 * The slides of a saved reading, read straight from the database, so it works without the deck's editor state, and the reference it goes by
 * (narrowed to its verses when a range is chosen). Null when it has no text.
 *
 * `display` is a Holy Mass plan row's choice (shared/reading-display.js): the reference only puts one card on the screen, the reading's name over
 * its citation; the Responsorial Psalm's short card adds its response line ("R. ...") under the citation, and needs only the entry's response
 * field when its stanzas are not saved; the full text plays its slides, cut to the chosen verses. Without `display` (the Lectionary, a library LIVE) the whole reading
 * plays, as it always has.
 */
async function readingFrame(date: string, readingType: string, { display }: { display?: ReadingDisplay } = {}): Promise<{ frame: Frame; reference: string; response?: string } | null> {
  const day = await bridge.lectionary.getDay(date);
  const row = day.readings.find((r) => r.readingType === readingType);
  if (!row) return null;
  const key = readingKey(date, readingType);

  const view = display ? readingView({ readingType, citation: row.citation, rawText: row.rawText, display, response: row.congregationResponse }) : null;
  if (!row.rawText && !(view?.mode === 'response' && (view.response || view.reference))) return null;
  // The slot's own background (shared/card-background.js), worked out for the plan's day so Auto Season Theme wears its season or solemnity.
  const background = display?.cardBackground ?? null;
  const liturgicalDay = background ? seasonDay(date) : {};
  if (view?.mode === 'reference') {
    const title = [day.seasonInfo, readingType, view.reference].map((s) => s.trim()).filter(Boolean).join(' · ');
    const cardBackdrop = resolveCardBackdrop(background, liturgicalDay);
    // One card: the reading's name as the headline (hidden with the slot titles, as a prayer's is) over its reference.
    const card: Frame = { kind: 'text', key, title, headline: readingType, text: view.reference || readingType, bg: null, style: row.style, ...(cardBackdrop ? { cardBackdrop } : {}) };
    return { frame: card, reference: view.reference };
  }
  if (view?.mode === 'response') {
    const title = [day.seasonInfo, readingType, view.reference].map((s) => s.trim()).filter(Boolean).join(' · ');
    const cardBackdrop = resolveCardBackdrop(background, liturgicalDay);
    // One card: the psalm's name as the headline over its reference and its response line; the stanzas wait for Show Full Text. An entry with no
    // response shows its reference alone.
    const card: Frame = { kind: 'text', key, title, headline: readingType, text: responseCardText(view.reference, view.response) || readingType, bg: null, style: row.style, ...(cardBackdrop ? { cardBackdrop } : {}) };
    return { frame: card, reference: view.reference, response: view.response };
  }
  const text = view?.mode === 'fullText' ? view.text : row.rawText;
  const reference = view?.mode === 'fullText' ? view.reference : expandReference(row.citation.trim());

  const pages = readingSlides(readingType, text);
  const title = [day.seasonInfo, readingType, reference].map((s) => s.trim()).filter(Boolean).join(' · ');
  // Each slide's backdrop: the verse it starts may have its own. A reading cut by stanza counts its slides from the first stanza shown.
  const cardBackdrops = background
    ? cardBackdropsForPages(background, pages, {
        kind: readingUnits(row.rawText).kind,
        firstUnit: view?.mode === 'fullText' && view.range ? view.range.start : 1,
        day: liturgicalDay,
      })
    : undefined;
  const backdrops = cardBackdrops ? { cardBackdrops } : {};
  // The psalm and the Prayer of the Faithful keep their response pinned above every stanza or intention.
  const frame: Frame = hasResponse(readingType)
    ? responseFrame({ key, title, response: row.congregationResponse, pages, style: row.style, ...backdrops, mode: readingType === 'Responsorial Psalm' ? refrainMode() : 'header' })
    : {
        kind: 'deck',
        key,
        title,
        // Blank lines stay in as empty reader lines, so paragraph spacing survives.
        slides: pages.map((page) => page.split('\n').map((text) => ({ role: 'reader' as const, text }))),
        index: 0,
        style: row.style,
        ...backdrops,
      };
  return { frame, reference };
}

/**
 * Every slide a Holy Mass reading row would play with `display`, and the verse each slide starts (null where it starts none): what the card
 * background picker previews and lists. Null when the reading has no saved text.
 */
export async function readingRowSlides(sourceId: string, display: ReadingDisplay): Promise<{ slides: Frame[]; verses: (number | null)[]; kind: 'verse' | 'part' } | null> {
  const [date, readingType] = sourceId.split('|');
  const read = await readingFrame(date, readingType, { display: normalizeReadingDisplay(display) });
  if (!read) return null;
  const slides = slidesOf(read.frame);
  const day = await bridge.lectionary.getDay(date);
  const row = day.readings.find((r) => r.readingType === readingType);
  const kind = readingUnits(row?.rawText ?? '').kind;
  const view = readingView({ readingType, citation: row?.citation ?? '', rawText: row?.rawText ?? '', display: normalizeReadingDisplay(display), response: row?.congregationResponse });
  const pages = read.frame.kind === 'deck' ? read.frame.slides.map((s) => s.map((l) => l.text).join('\n')) : read.frame.kind === 'psalm' ? read.frame.pages : [];
  const firstUnit = view.mode === 'fullText' && view.range ? view.range.start : 1;
  let verses = pages.length ? pageVerses(pages, { kind, firstUnit }) : [null];
  // A psalm with refrain slides is a deck with more slides than stanzas: verses are counted by stanza, and a refrain slide starts none.
  if (readingType === 'Responsorial Psalm' && read.frame.kind === 'deck' && view.mode === 'fullText') {
    const stanzas = readingSlides(readingType, view.text);
    const starts = pageVerses(stanzas, { kind, firstUnit });
    verses = psalmSlides(stanzas, row?.congregationResponse ?? '', 'separate').map((s) => (s.refrain ? null : starts[s.page]));
  }
  return { slides, verses, kind };
}

/** The season and rank Auto Season Theme reads for a plan's day. A date it cannot read falls back to Ordinary Time. */
function seasonDay(date: string): { season?: string; rank?: string } {
  try {
    const { season, rank } = calendarDayOf(date);
    return { season, rank };
  } catch {
    return {};
  }
}

/**
 * Stages a saved reading straight from the database, so it works without the deck's editor state. Resolves true when staged. A Holy Mass row's
 * reading (`display` given) also stages its name and reference (and a psalm's response) on the Lower 3rd when nothing is showing there, so the band reads the same
 * reference as the screen.
 */
export async function stageReading(date: string, readingType: string, opts: { display?: ReadingDisplay } = {}): Promise<boolean> {
  const read = await readingFrame(date, readingType, opts);
  if (!read) return false;
  dispatch({ type: 'projector/stage', frame: read.frame });
  // The psalm's band reads as its card does: the reading and its reference on top, its response underneath.
  const line1 = read.response ? [readingType, read.reference].filter(Boolean).join(' · ') : readingType;
  const line2 = read.response ? `R. ${read.response}` : read.reference;
  if (opts.display && takesDisplay(readingType) && line2 && useLive.getState().state.lowerThird.live === null) {
    dispatch({ type: 'lowerThird/stage', value: { line1, line2 } });
  }
  return true;
}

/** Counts the reading cards re-staged, so an earlier display choice never lands over a newer one. */
let readingRestage = 0;

/**
 * Follows a reading row's new display choice (reference or full text, verses, background) when that reading is the one staged, keeping its
 * slide where the new one has it. It only ever changes what is staged: nothing is opened and nothing goes on air.
 */
export async function restageReading(date: string, readingType: string, display: ReadingDisplay): Promise<void> {
  const run = ++readingRestage;
  const key = readingKey(date, readingType);
  const isOwn = (frame: Frame) => (frame.kind === 'text' || frame.kind === 'deck' || frame.kind === 'psalm') && frame.key === key;
  if (!isOwn(useLive.getState().state.projector.staged)) return;
  const next = (await readingFrame(date, readingType, { display: normalizeReadingDisplay(display, readingType) }))?.frame;
  const staged = useLive.getState().state.projector.staged;
  if (run !== readingRestage || !next || !isOwn(staged)) return;
  const at = staged.kind === 'deck' || staged.kind === 'psalm' ? staged.index : 0;
  const frame = next.kind === 'deck' || next.kind === 'psalm' ? { ...next, index: Math.min(at, slidesOf(next).length - 1) } : next;
  dispatch({ type: 'projector/stage', frame });
}

/** Counts the psalm previews asked for, so a card still being read never lands over a newer one. */
let psalmPreview = 0;

/**
 * Shows a Responsorial Psalm's card in the Live preview with `response` as its "R." line: the draft being typed, or the saved one. It only
 * ever changes what is staged, never what is on air. A card already staged is rewritten in place. Otherwise it is staged only with
 * `stage`, and not while the projector is paused, as Resume would put it on air. `reload` reads the card from the Lectionary again (after a
 * save). Resolves true when the preview shows this psalm.
 */
export async function previewPsalmResponse(
  date: string,
  readingType: string,
  response: string,
  opts: { display?: ReadingDisplay; stage?: boolean; reload?: boolean } = {},
): Promise<boolean> {
  const run = ++psalmPreview;
  const { projector } = useLive.getState().state;
  const staged = projector.staged;
  const key = readingKey(date, readingType);
  const own = staged.kind === 'text' && isPsalmCard(staged, key) ? staged : null;
  if (!own && (!opts.stage || projector.paused)) return false;
  let card = own;
  if (!card || opts.reload) {
    const frame = (await readingFrame(date, readingType, { display: normalizeReadingDisplay(opts.display, readingType) }))?.frame;
    if (run !== psalmPreview || frame?.kind !== 'text') return false;
    card = frame;
  }
  const next = psalmDraftFrame(card, response);
  dispatch({ type: 'projector/stage', frame: next });
  // The Lower 3rd's staged band reads as the card does, while no band is on air.
  if (useLive.getState().state.lowerThird.live === null) {
    const [first, second] = next.text.split('\n');
    const value = second ? { line1: `${readingType} · ${first}`, line2: second } : { line1: readingType, line2: first === readingType ? '' : first };
    dispatch({ type: 'lowerThird/stage', value });
  }
  return true;
}

/**
 * The response field's focus and typing. They never open the Live preview: with it closed, only a psalm card already staged follows the
 * draft; with it open, the psalm is staged and shown.
 */
export async function syncPsalmDraft(date: string, readingType: string, response: string, display?: ReadingDisplay): Promise<void> {
  const open = useUi.getState().previewOpen;
  const shown = await previewPsalmResponse(date, readingType, response, { display, stage: open });
  if (shown && open) setUi({ stagePeek: true, previewMode: 'auto' });
}

/**
 * A Holy Mass slot card's edit button. It never opens the Live preview: only the card's ▷ and the TopBar's Preview button do. With the preview
 * already open, the card is staged with `stage`, so it is seen while it is edited. Nothing is staged while the projector is paused, as Resume
 * would put it on air, nor for a media row, which goes straight to the background on air.
 */
export async function previewEditedCard(module: QueueItem['module'], stage: () => Promise<void>): Promise<void> {
  if (!useUi.getState().previewOpen || useLive.getState().state.projector.paused || module === 'media') return;
  await stage();
}

/** The slides of a Bible passage row (its source id names the translation, book, chapter and verses), as the projector shows them. */
async function biblePassageFrame(sourceId: string): Promise<{ frame: Frame; title: string } | null> {
  const ref = parseSourceId(sourceId);
  if (!ref) return null;
  const { book, chapter, verses } = await loadPassage(ref.translationId, ref.bookName, ref.chapter, ref.from, ref.to);
  const pageLabel = bibleT(useUi.getState().lang, 'pageLabel');
  const slides = scriptureSlides(verses, { bookName: book.name, chapter }, pageLabel);
  // The passage mark lets the Bible deck badge the verses that are live when it is next opened.
  const passage = { translationId: ref.translationId, bookNumber: book.number, chapter, verses: verses.map((v) => v.verse) };
  const numbers = verses.map((v) => v.verse);
  const range = numbers.length > 1 ? `${numbers[0]}-${numbers[numbers.length - 1]}` : `${numbers[0] ?? ''}`;
  return { frame: { kind: 'deck', title: '', slides, index: 0, passage }, title: `${book.name} ${chapter}${range ? `:${range}` : ''}` };
}

/** Stages a Bible passage row as the slides the projector shows. Resolves true when staged. */
async function stageBiblePassage(sourceId: string): Promise<boolean> {
  const passage = await biblePassageFrame(sourceId);
  if (!passage) return false;
  dispatch({ type: 'projector/stage', frame: passage.frame });
  return true;
}

/** Every slide of a reading or passage frame, in order: what the Quick-Live popup's Back and Next step through. */
function slidesOf(frame: Frame): Frame[] {
  if (frame.kind === 'deck') return frame.slides.map((_, index) => ({ ...frame, index }));
  if (frame.kind === 'psalm') return frame.pages.map((_, index) => ({ ...frame, index }));
  return [frame];
}

/** What a library LIVE press did: shown, nothing to show (an empty song, an unsaved reading), or a private note that is never shown. */
export type LibraryLiveResult = 'shown' | 'empty' | 'operator';

/**
 * LIVE on a planner library row: puts a song, a prayer, a reading or a Bible passage straight on the projector "in case of need", without
 * adding it to the plan or the lineup. It is a direct show (DIRECT_DECK), so the Service Queue's CURRENT row and the Praise & Worship
 * lineup's place are left as they are (the reducer parks the run that had the screen). A song goes out on its first sung verse, through the
 * same shared actions as Song Lyrics' GO LIVE NOW, with its lower third staged (not turned on). A lower-third note goes to the lower third; a
 * private operator note shows nothing. Anything put on the projector opens the Quick-Live Mini Output Preview on every slide of the item.
 */
export async function goLiveLibraryItem(item: { module: string; sourceId: string }): Promise<LibraryLiveResult> {
  const before = useLive.getState().state;
  switch (item.module) {
    case 'lyrics': {
      const hymn = await liveLyrics.getHymn(Number(item.sourceId));
      const actions = hymn && !hymn.deletedAt ? goLiveNowActions({ hymn, band: quickLiveBand(hymn), bandStageOnly: true }) : null;
      if (!hymn || !actions) return 'empty';
      actions.forEach(dispatch);
      openQuickLivePreview(before, { title: hymn.title, frames: songPreviewFrames(hymn) });
      return 'shown';
    }
    case 'notes': {
      const source = noteSource(item.sourceId);
      const note = source ? await bridge.notes.get(source.id) : null;
      if (!note) return 'empty';
      return goLiveNote(note, source?.slides);
    }
    case 'lectionary': {
      const [date, readingType] = item.sourceId.split('|');
      const frame = (await readingFrame(date, readingType))?.frame;
      if (!frame) return 'empty';
      dispatch({ type: 'projector/stage', frame });
      dispatch({ type: 'projector/take', source: 'DIRECT_DECK' });
      openQuickLivePreview(before, { title: frame.kind === 'deck' || frame.kind === 'psalm' ? frame.title : readingType, frames: slidesOf(frame) });
      return 'shown';
    }
    case 'bible': {
      const passage = await biblePassageFrame(item.sourceId);
      if (!passage) return 'empty';
      dispatch({ type: 'projector/stage', frame: passage.frame });
      dispatch({ type: 'projector/take', source: 'DIRECT_DECK' });
      openQuickLivePreview(before, { title: passage.title, frames: slidesOf(passage.frame) });
      return 'shown';
    }
  }
  return 'empty';
}

/**
 * LIVE on a prayer (the Holy Mass library's Notes & Prayers, the Praise & Worship Library's Prayers): a full-screen prayer goes on the
 * projector as a direct show and opens the Quick-Live popup on its slides. A lower-third note goes to the lower third, with nothing to
 * preview; a private operator note never reaches an output. `slides` keeps only those slides, for a Holy Mass row that plays part of it.
 */
export function goLiveNote(note: Note, slides?: readonly number[] | null): LibraryLiveResult {
  if (note.display === 'operator') return 'operator';
  const before = useLive.getState().state;
  takePrayer(note, 'DIRECT_DECK', 0, slides);
  if (note.display === 'full') openQuickLivePreview(before, { title: note.title, frames: slideFramesOf(note, slides) });
  return 'shown';
}

/**
 * LIVE on a single slide that is not a library record (the Praise & Worship Library's segment title card): a direct show, with the
 * Quick-Live popup on that one slide.
 */
export function goLiveFrame(title: string, frame: Frame): void {
  const before = useLive.getState().state;
  // Stage + take: only a take records DIRECT_DECK as the projector's source, which the popup needs to find its item.
  dispatch({ type: 'projector/stage', frame });
  dispatch({ type: 'projector/take', source: 'DIRECT_DECK' });
  openQuickLivePreview(before, { title, frames: [frame] });
}
