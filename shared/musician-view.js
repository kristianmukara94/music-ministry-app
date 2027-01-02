// Musicians View: the read-only page at /musician that the choir and the band follow on the same WiFi, with the chords the congregation never
// sees. This file holds its settings and access code, and what the laptop sends the page. Used by the main process only and tested without
// Electron. Nothing here reaches the website: the page is served by electron/musician-server.js on the local network.
import { hasChords, isBandOnly, stripChords } from './chords.js';
import { extractLineupChordInfo } from './lineup-chords.js';
import { massLanguageOf, slotLabel } from './mass-language.js';
import { slotById } from './mass-slots.js';
import { sectionOrder, slidesFor, songsOf } from './pw.js';
import { REMOTE_PORT_MAX, REMOTE_PORT_MIN, primaryDrives } from './remote-view.js';
import { resolveSongSlides } from './song-slides.js';

// ── Settings and the access code ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const MUSICIAN_PORT = 8789;
/** Phones and tablets on the Musicians View. Counted apart from the operator's viewers, so a choir never takes the booth phone's place. */
export const MUSICIAN_DEVICE_LIMIT = 40;
export const MUSICIAN_VIEW_DEFAULTS = Object.freeze({ enabled: false, port: MUSICIAN_PORT, token: null });

/** No 0, O, 1, I or L, so a code read out loud or typed from the screen is not misread. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;
const CODE = new RegExp(`^[${CODE_LETTERS}]{${CODE_LENGTH}}$`);

/** A new access code. `randomInt(max)` gives a secure random whole number under `max`. */
export const newMusicianCode = (randomInt) => Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');

/** A code as typed ("abcd-efgh") in the one form it is compared in, or null when it cannot be a code. */
export function musicianCode(value) {
  const code = String(value ?? '').toUpperCase().replace(/[\s-]+/g, '');
  return CODE.test(code) ? code : null;
}

const isPort = (value) => Number.isInteger(value) && value >= REMOTE_PORT_MIN && value <= REMOTE_PORT_MAX;

export function sanitizeMusicianView(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return { enabled: r.enabled === true, port: isPort(r.port) ? r.port : MUSICIAN_PORT, token: musicianCode(r.token) };
}

/** Refuses a bad port with a message the settings can show. `remoteView` is the two operator viewers' settings: each page needs its own port. */
export function validateMusicianPatch(patch, remoteView) {
  if (!patch || typeof patch !== 'object') throw new Error('The request was not understood.');
  if ('enabled' in patch && typeof patch.enabled !== 'boolean') throw new Error('The request was not understood.');
  if (!('port' in patch)) return;
  if (!isPort(patch.port)) throw new Error(`The port must be a number from ${REMOTE_PORT_MIN} to ${REMOTE_PORT_MAX}.`);
  if (patch.port === remoteView?.primary?.port || patch.port === remoteView?.secondary?.port) {
    throw new Error('The Musicians View needs its own port, different from the Primary and Secondary viewers.');
  }
}

// ── A song, whole ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * A song for the page: its key and every section with its chords. The sections are the slides the song is played in, so `position` is the
 * place the live slide names. An intro that the operator's own slides leave out is put back in front, with no position: the congregation has no
 * slide for it, and the band still plays it.
 */
export function musicianSong(hymn) {
  if (!hymn || hymn.deletedAt) return null;
  const played = resolveSongSlides(hymn).stanzas;
  const sections = played.map((s, position) => ({ label: s.stanzaType, text: s.lyricsText, position }));
  if (sections.length && !isBandOnly(sections[0].text)) {
    const sung = hymn.stanzas.findIndex((s) => !isBandOnly(s.lyricsText));
    sections.unshift(...hymn.stanzas.slice(0, Math.max(0, sung)).map((s) => ({ label: s.stanzaType, text: s.lyricsText, position: null })));
  }
  return { ...songRow(hymn), composer: hymn.composer ?? '', sections };
}

/** A song as one row: its title, its key (the saved one, or the likely one when it has chords), and whether it has chords at all. */
function songRow(hymn) {
  return { id: hymn.id, title: hymn.title, key: extractLineupChordInfo(hymn)?.key ?? '', chords: hymn.stanzas.some((s) => hasChords(s.lyricsText)) };
}

// ── What is live ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The song slide in a projector frame, or null for a reading, a prayer, an announcement, a picture and the rest. */
function songSlideOf(frame) {
  if (frame?.kind === 'lyrics') {
    return { id: frame.song?.hymnId ?? null, title: frame.title, label: frame.label, text: frame.text, position: frame.song?.position ?? null, part: 0, parts: 1 };
  }
  if (frame?.kind !== 'pw') return null;
  // A Holy Mass song opens on a card with its title: the band is about to play it.
  if (frame.massSong) return { id: frame.massSong.hymnId, title: frame.slide.label, label: null, text: '', position: -1, part: 0, parts: 1 };
  const s = frame.slide;
  if (s?.kind !== 'lyrics') return null;
  return { id: s.hymnId, title: s.hymnTitle, label: s.label, text: s.text, position: s.position ?? null, sectionId: s.sectionId, part: s.part ?? 0, parts: s.parts ?? 1 };
}

const plain = (line) => stripChords(line).replace(/\s+/g, ' ').trim();

/** What is left of a stanza after the slide that shows `page` of it, for a stanza cut over several slides. */
function restOfStanza(stanza, page) {
  const lines = String(stanza ?? '').split('\n');
  const last = String(page ?? '').split('\n').map(plain).filter(Boolean).at(-1);
  const at = last ? lines.findIndex((line) => plain(line) === last) : -1;
  return at < 0 ? '' : lines.slice(at + 1).join('\n').trim();
}

/**
 * The song's sections in the order they are played now, as positions, and where the live slide is in that order. In a Praise & Worship card
 * the operator can repeat and drop sections, so a chorus stands there several times: the one nearest the live slide's own place is meant.
 */
function playOrder(hymn, slide, frame, segment, songs) {
  const played = resolveSongSlides(hymn);
  const natural = { order: played.stanzas.map((_, i) => i), at: slide.position ?? -1 };
  if (!segment || !slide.sectionId) return natural;
  const order = sectionOrder(played, segment.arrangement).map((id) => played.stanzas.findIndex((s) => String(s.id) === id));
  const sungOrder = order.flatMap((position, i) => (isBandOnly(played.stanzas[position].lyricsText) ? [] : [i]));
  let entry = -1;
  let best = null;
  slidesFor(segment, { hymns: songs.map(resolveSongSlides) }).forEach((s, index) => {
    if (s.kind !== 'lyrics' || s.hymnId !== hymn.id) return;
    if (s.part === 0) entry += 1;
    if (s.sectionId !== slide.sectionId || s.part !== slide.part) return;
    const off = Math.abs(index - (frame.index ?? 0));
    if (!best || off < best.off) best = { off, at: sungOrder[entry % sungOrder.length] };
  });
  return { order, at: best ? best.at : order.indexOf(slide.position) };
}

/**
 * The band's sections around the live slide. `lead` is what the band plays just before it, which the projector skips (an intro before verse 1).
 * `ahead` is what comes after it, up to and with the next section that is sung.
 */
function around(hymn, slide, play) {
  const stanzas = resolveSongSlides(hymn).stanzas;
  const section = (position) => ({ label: stanzas[position].stanzaType, text: stanzas[position].lyricsText });
  const bandAt = (i) => i >= 0 && i < play.order.length && isBandOnly(stanzas[play.order[i]].lyricsText);
  // The intro that the operator's own slides leave out. It still comes before the first of them.
  const opening = musicianSong(hymn).sections.filter((s) => s.position === null).map(({ label, text }) => ({ label, text }));
  const lead = [];
  if (slide.part === 0) for (let i = play.at - 1; bandAt(i); i -= 1) lead.unshift(section(play.order[i]));
  if (slide.part === 0 && play.at === 0) lead.push(...opening);
  const ahead = play.at < 0 ? [...opening] : [];
  if (slide.part + 1 < slide.parts) {
    ahead.push({ label: slide.label, text: restOfStanza(stanzas[slide.position]?.lyricsText, slide.text) });
  } else {
    for (let i = play.at + 1; i < play.order.length; i += 1) {
      ahead.push(section(play.order[i]));
      if (!bandAt(i)) break;
    }
  }
  return { lead, ahead };
}

/**
 * The songs a musician may open, by where they are planned: the loaded Holy Mass, the loaded Praise & Worship lineup, and the setlists of the
 * coming days. `library` reads the laptop's database (electron/musician-library.js). Titles of readings, prayers and intentions are not sent.
 */
function songLists(state, library) {
  const rows = (items) => items.flatMap(({ id, part }) => {
    const hymn = library.song(id);
    return hymn && !hymn.deletedAt ? [{ ...songRow(hymn), part: part ?? '' }] : [];
  });
  const lists = [];
  const plan = state.queuePlanId == null ? null : library.plan(state.queuePlanId);
  const lang = massLanguageOf(plan?.language);
  const mass = rows((state.queue ?? []).filter((r) => r.module === 'lyrics' && !r.stale).map((r) => {
    const slot = r.slot ? slotById(r.slot) : null;
    return { id: Number(r.sourceId), part: slot ? slotLabel(slot, lang) : '' };
  }));
  if (mass.length) lists.push({ id: 'mass', kind: 'mass', name: plan?.name ?? '', songs: mass });
  const session = state.pw ? library.session(state.pw.sessionId) : null;
  const praise = rows((session?.segments ?? []).flatMap((s) => songsOf(s).map((id) => ({ id, part: s.name }))));
  if (praise.length) lists.push({ id: 'pw', kind: 'pw', name: session.name, songs: praise });
  const onAir = state.projector.live?.setlist?.id ?? state.projector.beforeBlackout?.setlist?.id ?? null;
  for (const setlist of library.setlists(onAir)) {
    const songs = rows(setlist.entries.filter((e) => !e.deleted).map((e) => ({ id: e.hymnId })));
    if (songs.length) lists.push({ id: `setlist-${setlist.id}`, kind: 'setlist', name: setlist.name, songs });
  }
  return lists;
}

/** The next song after what is live: in the setlist it was sent from, in the Praise & Worship lineup, or in the Holy Mass. Null at the end. */
function nextSongId(state, frame, slide, library) {
  if (frame?.setlist) {
    const entries = library.setlists(frame.setlist.id).find((s) => s.id === frame.setlist.id)?.entries ?? [];
    return entries.slice(frame.setlist.index + 1).find((e) => !e.deleted)?.hymnId ?? null;
  }
  if (frame?.kind === 'pw' && !frame.massSong) {
    const segments = (state.pw && library.session(state.pw.sessionId)?.segments) || [];
    const at = segments.findIndex((s) => s.key === state.pw.segmentKey);
    if (at < 0) return null;
    const own = songsOf(segments[at]);
    // On a song, the songs after it on the same card. On a card's opening title, prayer or reading, its songs are still to come.
    const still = slide ? own.slice(own.indexOf(slide.id) + 1) : frame.slide?.kind === 'title' || segments[at].content?.kind !== 'song' ? own : [];
    return [...still, ...segments.slice(at + 1).flatMap(songsOf)][0] ?? null;
  }
  if (!(state.queueCursor >= 0)) return null;
  const row = state.queue.slice(state.queueCursor + 1).find((r) => r.module === 'lyrics' && !r.stale);
  return row ? Number(row.sourceId) : null;
}

/**
 * Everything the Musicians View shows, from the live state. `status` is `song`, `other` (a reading, a prayer, an announcement, the Welcome Screen:
 * no chords) or `idle`. While the projector is blacked out the band keeps its place, with `dark` set. `onAir` is false while the projector is
 * off, as at a practice: the page follows the booth all the same.
 */
export function musicianSnapshot(state, library) {
  const p = state.projector;
  const dark = p.live?.kind === 'blackout';
  const frame = dark ? p.beforeBlackout : p.live;
  const slide = songSlideOf(frame);
  const hymn = slide?.id == null ? null : library.song(slide.id);
  const segment = frame?.kind === 'pw' && !frame.massSong && state.pw ? library.session(state.pw.sessionId)?.segments.find((s) => s.key === state.pw.segmentKey) ?? null : null;
  const next = nextSongId(state, frame, slide, library);
  const nextHymn = next === null ? null : library.song(next);
  const status = slide ? 'song' : !frame || frame.kind === 'idle' || frame.kind === 'black' ? 'idle' : 'other';
  const play = hymn ? playOrder(hymn, slide, frame, segment, segment ? songsOf(segment).map((id) => library.song(id)).filter(Boolean) : []) : null;
  return {
    status,
    dark,
    onAir: primaryDrives(state),
    song: slide ? (hymn ? { ...songRow(hymn), title: slide.title || hymn.title } : { id: null, title: slide.title ?? '', key: '', chords: hasChords(slide.text) }) : null,
    now: slide?.label ? { label: slide.label, text: slide.text, position: slide.position, part: slide.part, parts: slide.parts } : null,
    ...(hymn ? around(hymn, slide, play) : { lead: [], ahead: [] }),
    nextSong: nextHymn && !nextHymn.deletedAt ? songRow(nextHymn) : null,
    lists: songLists(state, library),
    // Goes up when a song is saved on the laptop, so a page with the whole song open reads it again.
    rev: library.rev(),
  };
}

/** The songs a snapshot lets a musician open. Any other id is answered as not found, so the page is never a way into the whole library. */
export function songsOpenTo(snapshot) {
  const ids = new Set((snapshot?.lists ?? []).flatMap((l) => l.songs.map((s) => s.id)));
  for (const song of [snapshot?.song, snapshot?.nextSong]) if (song?.id != null) ids.add(song.id);
  return ids;
}
