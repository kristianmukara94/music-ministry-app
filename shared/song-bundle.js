// The Song Lyrics export file (APCCMMA-Songs-YYYY-MM-DD.json) and the rules for importing it without ever making a second copy of a song.
// Plain JS with no Electron or database: the main process reads and writes the songs (electron/song-bundle.js), and these rules decide.
//
// A song is carried between laptops by its permanent record ID (hymns.uuid, written as `id`), never by its row number: row 7 is a different
// song on every laptop. Matching goes by that ID, then by title and language, then by title alone when the file names no language. One title
// can be several songs (two settings of the Gloria): among local songs of one title the one with the same words, then the same composer, is
// taken first, and two entries are only folded into one when their words agree.
import { CATEGORIES, LANGUAGES } from './lyrics-parser.js';
import { clampFontScale, normalizeCategories } from './song-filing.js';
import { lyricsHash, sanitizeSongSlides } from './song-slides.js';
import { isPrimaryCategory } from './song-taxonomy.js';
import { sanitizeTextStyle } from './text-style.js';

export const SONG_BUNDLE_FORMAT = 'apccmma-songs';
export const SONG_BUNDLE_VERSION = 1;
export const IMPORT_MODES = ['upsert', 'addOnly'];

// The same limits the song form saves with, so an imported song is never longer than a typed one.
const MAX_TITLE = 120;
const MAX_COMPOSER = 80;
const MAX_KEY = 12;
const MAX_CODE = 40;
const MAX_CATEGORY = 40;
const MAX_ID = 64;

/** A title as it is compared: trimmed, runs of space collapsed, letter case ignored. Accented letters match however they were typed. */
export const normalizeTitle = (title) => String(title ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

const words = (value) => String(value ?? '').replace(/\r\n?/g, '\n');
// The part names the song editor can read back. Any other would make every later save of the song fail.
const PART = /^(Verse|Pre-Chorus|Chorus|Refrain|Response|Bridge|Tag|Intro|Interlude|Instrumental|Outro)\s*\d*$/;
/** A text field from the file, or null when the file does not carry it (so the song keeps its own). */
const field = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : null);

/** The name of an exported file, dated by the laptop's own calendar. */
export function songBundleName(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `APCCMMA-Songs-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

/** One song as the file holds it, from a song as the library holds it. */
export function toBundleSong(song) {
  return {
    id: song.uuid,
    title: song.title,
    language: song.language,
    category: song.categories[0] ?? '',
    categories: song.categories,
    scope: song.scope,
    massSlot: song.massSlot,
    // Chords are typed among the words, so they travel inside the lyrics.
    lyrics: song.lyrics,
    key: song.key,
    author: song.composer,
    hymnalCode: song.hymnalCode,
    fontScale: song.fontScale,
    style: song.style,
    defaultSlides: song.defaultSlides,
    tags: song.tags,
    updatedAt: song.updatedAt,
  };
}

/** One song from a file, checked. Null when it has no title, so it cannot be a song. */
function cleanSong(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = field(raw.title, MAX_TITLE);
  if (!title) return null;
  const language = String(raw.language ?? '').trim().toUpperCase();
  const categories = Array.isArray(raw.categories) && raw.categories.length ? raw.categories : [raw.category];
  const lyrics = (Array.isArray(raw.lyrics) ? raw.lyrics : [])
    .map((s) => ({ stanzaType: PART.test(String(s?.stanzaType ?? '').trim()) ? String(s.stanzaType).trim() : 'Verse', lyricsText: words(s?.lyricsText) }))
    .filter((s) => s.lyricsText.trim());
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, MAX_ID) : null,
    title,
    language: LANGUAGES.includes(language) ? language : null,
    categories: normalizeCategories(categories.map((c) => String(c ?? '').trim().slice(0, MAX_CATEGORY))),
    scope: isPrimaryCategory(raw.scope) ? raw.scope : null,
    massSlot: CATEGORIES.includes(raw.massSlot) ? raw.massSlot : null,
    lyrics,
    key: field(raw.key, MAX_KEY),
    composer: field(raw.author, MAX_COMPOSER),
    hymnalCode: field(raw.hymnalCode, MAX_CODE),
    fontScale: raw.fontScale == null ? null : clampFontScale(raw.fontScale),
    style: sanitizeTextStyle(raw.style),
    defaultSlides: sanitizeSongSlides(raw.defaultSlides ?? null),
    tags: Array.isArray(raw.tags) ? [...new Set(raw.tags.map(String))] : null,
    updatedAt: typeof raw.updatedAt === 'string' && !Number.isNaN(Date.parse(raw.updatedAt)) ? raw.updatedAt : null,
  };
}

/** Reads a song file's text. Throws a message the operator can read when it is not one. `invalid` counts the entries with no title. */
export function parseSongBundle(text) {
  let data;
  try {
    data = JSON.parse(String(text).replace(/^﻿/, ''));
  } catch {
    throw new Error('This file is damaged or is not a song file. Nothing was imported.');
  }
  if (data?.format !== SONG_BUNDLE_FORMAT || !Array.isArray(data.songs)) {
    throw new Error('This is not an APCCMMA song file. Nothing was imported.');
  }
  if (data.version !== SONG_BUNDLE_VERSION) {
    throw new Error(`This song file is version ${data.version}. This version of APCCMMA reads version ${SONG_BUNDLE_VERSION}. Nothing was imported.`);
  }
  const songs = data.songs.map(cleanSong).filter(Boolean);
  return { songs, invalid: data.songs.length - songs.length };
}

/** The arrangement of slides only while it was made from exactly these words. */
const fitting = (slides, lyrics) => (slides && slides.lyricsHash === lyricsHash(lyrics) ? slides : null);

/**
 * The song as it would be after taking `record` from a file over `local` (null for a song that is new here). A field the file does not
 * carry keeps the local value, and an empty list of words or categories, or no look or slide layout, never wipes what is here.
 */
export function mergedSong(local, record) {
  const lyrics = record.lyrics.length ? record.lyrics : (local?.lyrics ?? []);
  return {
    title: record.title,
    language: record.language ?? local?.language ?? 'EN',
    composer: record.composer ?? local?.composer ?? '',
    key: record.key ?? local?.key ?? '',
    hymnalCode: record.hymnalCode ?? local?.hymnalCode ?? '',
    categories: record.categories.length ? record.categories : (local?.categories ?? []),
    scope: record.scope ?? local?.scope ?? null,
    massSlot: record.massSlot ?? local?.massSlot ?? null,
    fontScale: record.fontScale ?? local?.fontScale ?? 1,
    style: record.style ?? local?.style ?? null,
    lyrics,
    defaultSlides: fitting(record.defaultSlides, lyrics) ?? fitting(local?.defaultSlides, lyrics),
    tags: record.tags ?? local?.tags ?? [],
  };
}

/** Everything about a song that an import can change, as text, so two songs are compared by content and never by their dates. */
const fingerprint = (song) =>
  JSON.stringify([
    song.title,
    song.language,
    song.composer,
    song.key,
    song.hymnalCode,
    song.categories.map((c) => c.toLowerCase()),
    song.scope,
    song.massSlot,
    song.fontScale,
    song.style,
    song.lyrics.map((s) => [s.stanzaType, words(s.lyricsText)]),
    fitting(song.defaultSlides, song.lyrics),
    [...song.tags].sort(),
  ]);

const newest = (a, b) => (Date.parse(b.updatedAt ?? 0) >= Date.parse(a.updatedAt ?? 0) ? b : a);

/** A song's title, words and composer as they are compared, worked out once per song. */
const keysOf = (cache, song) => {
  let keys = cache.get(song);
  if (!keys) {
    const flat = (text) => String(text ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
    keys = { title: normalizeTitle(song.title), words: flat((song.lyrics ?? []).map((s) => s.lyricsText).join(' ')), composer: flat(song.composer) };
    cache.set(song, keys);
  }
  return keys;
};

/**
 * What an import would do, without writing anything. `locals` are the library's songs (deleted ones too, marked `deleted`), `records` the
 * file's songs, and `aliases` a map of file ID → local hymn ID remembered from earlier imports.
 *
 * Returns `entries`, one per song to act on: `{ record, local, status, viaTitle }`, where status is 'new' (added; `local` is set when it is
 * a deleted song coming back), 'update' or 'unchanged'. `duplicates` are the titles of file entries folded into another entry.
 */
export function planSongImport(locals, records, aliases = new Map()) {
  const duplicates = [];
  const cache = new Map();
  const keys = (song) => keysOf(cache, song);
  const sameLanguage = (a, b) => !a.language || !b.language || a.language === b.language;
  const sameWords = (a, b) => !keys(a).words || !keys(b).words || keys(a).words === keys(b).words;
  /** Whether two entries are one song: the same title, languages that do not disagree, and the same words. */
  const sameSong = (a, b) => keys(a).title === keys(b).title && sameLanguage(a, b) && sameWords(a, b);

  // The same ID twice in one file is one song: the later change wins.
  const byId = new Map();
  const unique = [];
  for (const record of records) {
    const at = record.id ? byId.get(record.id) : undefined;
    if (at === undefined) {
      if (record.id) byId.set(record.id, unique.length);
      unique.push(record);
    } else {
      duplicates.push(record.title);
      unique[at] = newest(unique[at], record);
    }
  }

  const ordered = [...locals].sort((a, b) => a.hymnId - b.hymnId);
  const byUuid = new Map(ordered.filter((l) => l.uuid).map((l) => [l.uuid, l]));
  const byHymnId = new Map(ordered.map((l) => [l.hymnId, l]));
  const byTitle = new Map();
  // A deleted song is never matched by its title.
  for (const local of ordered.filter((l) => !l.deleted)) {
    const { title } = keys(local);
    if (!byTitle.has(title)) byTitle.set(title, []);
    byTitle.get(title).push(local);
  }
  const claimed = new Set();
  const matches = unique.map(() => null);
  const claim = (i, local, viaTitle) => {
    matches[i] = { local, viaTitle };
    claimed.add(local.hymnId);
  };

  // 1. By ID, then by a remembered ID, for every record before any title is looked at, so a title never takes a song another names by ID.
  for (const find of [(id) => byUuid.get(id), (id) => byHymnId.get(aliases.get(id))]) {
    unique.forEach((record, i) => {
      const local = !matches[i] && record.id ? find(record.id) : undefined;
      if (local && !claimed.has(local.hymnId)) claim(i, local, false);
    });
  }
  // 2. By title and language, then 3. by title alone when the file names no language. Each in three rounds over every record, surest
  // first (same words, same composer, any), so one setting of a title never takes the row that another setting plainly matches.
  const rounds = [
    (record, local) => Boolean(keys(record).words) && keys(record).words === keys(local).words,
    (record, local) => Boolean(keys(record).composer) && keys(record).composer === keys(local).composer,
    () => true,
  ];
  for (const named of [true, false]) {
    for (const alike of rounds) {
      unique.forEach((record, i) => {
        if (matches[i] || Boolean(record.language) !== named) return;
        const local = byTitle.get(keys(record).title)?.find((l) => !claimed.has(l.hymnId) && sameLanguage(record, l) && alike(record, l));
        if (local) claim(i, local, true);
      });
    }
  }

  const entries = [];
  const taken = [];
  unique.forEach((record, i) => {
    const match = matches[i];
    if (!match) return;
    const { local, viaTitle } = match;
    // A matched song is spoken for as the file has it and as it is here, so neither copy is added again.
    taken.push(record);
    if (!local.deleted) taken.push(local);
    const status = local.deleted ? 'new' : fingerprint(local) === fingerprint(mergedSong(local, record)) ? 'unchanged' : 'update';
    entries.push({ record, local, status, viaTitle });
  });

  // What matched nothing is new, once per song.
  const fresh = [];
  unique.forEach((record, i) => {
    if (matches[i]) return;
    const at = fresh.findIndex((r) => sameSong(r, record));
    if (at >= 0) {
      duplicates.push(record.title);
      fresh[at] = newest(fresh[at], record);
    } else if (taken.some((r) => sameSong(r, record))) {
      duplicates.push(record.title);
    } else {
      fresh.push(record);
    }
  });
  entries.push(...fresh.map((record) => ({ record, local: null, status: 'new', viaTitle: false })));

  return { entries, duplicates };
}
