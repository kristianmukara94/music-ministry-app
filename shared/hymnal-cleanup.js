// Hymnal cleanup: finds junk and duplicate songs, and suggests each song's language and part of the Holy Mass from its words. Pure: no
// Electron or browser imports. Everything here only suggests; the operator reviews it before anything is changed.

import { CHORD } from './chords.js';

const fold = (value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Words of a text, folded. Hyphens and apostrophes stay inside a word, so "pag-ibig" and "kaloy-i" are one word each. */
const wordsOf = (value) => fold(value).replace(/’/g, "'").match(/\p{L}+(?:['-]\p{L}+)*/gu) ?? [];

/** The words of a text as one line with single spaces around each, for whole-phrase matching. */
const phraseText = (value) => ` ${wordsOf(value).join(' ')} `;

// ── Junk and duplicates ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** 'number' for a title of digits only, 'chords' for a chord line, else null. */
export function junkReason(title) {
  const text = String(title ?? '').trim();
  if (!text) return null;
  if (/^[\d\s.,#()\-–]+$/.test(text) && /\d/.test(text)) return 'number';
  const tokens = text.split(/[\s|,\-–]+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => CHORD.test(token)) ? 'chords' : null;
}

export const findJunk = (songs) =>
  (songs ?? []).flatMap((song) => {
    const reason = junkReason(song.title);
    return reason ? [{ song, reason }] : [];
  });

/** A title as it is compared for doubles: accents, letter case and punctuation aside, so "AMAZING GRACE!" is "Amazing Grace". */
export const plainKey = (value) => (fold(value).match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');

/**
 * Songs that share a title (case, accents and punctuation aside). Each group lists the copy to keep first: the one setlists and plans use
 * most, then the most stanzas, the most words, and the oldest. `sameWords` is true when every copy has the same lyrics; otherwise they may be different settings of one text.
 */
export function findDuplicates(songs) {
  const groups = new Map();
  for (const song of songs ?? []) {
    const key = plainKey(song.title);
    if (!key || junkReason(song.title)) continue;
    groups.set(key, [...(groups.get(key) ?? []), song]);
  }
  return [...groups.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([key, list]) => ({
      key,
      songs: [...list].sort((a, b) => (b.useCount ?? 0) - (a.useCount ?? 0) || (b.stanzaCount ?? 0) - (a.stanzaCount ?? 0) || String(b.text ?? '').length - String(a.text ?? '').length || a.id - b.id),
      sameWords: new Set(list.map((s) => plainKey(s.text))).size === 1,
    }));
}

// ── Language ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

// Only words that belong to one language. Words Tagalog and Cebuano share (sa, ang, mga, kami, santo, kordero) decide nothing.
const MARKERS = {
  EN: new Set('the and you your lord god of we our is my me with love holy glory mercy have us his to will are be all'.split(' ')),
  TL: new Set('ng hindi po iyong aming ating ay kaawaan panginoon diyos pag-ibig puso luwalhati papuri maawa poon iyo namin naming kanyang kailanman natin lahat ngayon rin din dahil wala'.split(' ')),
  CEB: new Set('ug nga kanimo kanamo imong atong akong nako nimo namo kaloy-i dili walay mao ginoo dios gugma kasingkasing himaya unta usab karon kinabuhi pagdayeg balaan gayud gyud jud pud kaayo imo amahan tanan gihapon kanunay niini ra kay'.split(' ')),
};

/** 'EN', 'TL' or 'CEB' when the words clearly say so, else null. */
export function detectLanguage(text) {
  const words = wordsOf(text);
  const [[best, hits], [, runnerUp]] = Object.entries(MARKERS)
    .map(([language, markers]) => [language, words.filter((w) => markers.has(w)).length])
    .sort((a, b) => b[1] - a[1]);
  // A short song needs fewer hits, but never a single one; and the winner must be clearly ahead.
  const needed = words.length < 12 ? 2 : 3;
  return hits >= needed && hits >= runnerUp * 1.5 && hits > runnerUp ? best : null;
}

// ── Part of the Holy Mass ────────────────────────────────────────────────────────────────────────────────────────────────────────────

// `categories` are the song category names the part may be filed under, the first one on the operator's list wins. `title` phrases are
// looked for in the title; `lyrics` phrases are distinctive enough to be trusted in the words too.
export const MASS_PART_RULES = [
  { part: 'kyrie', categories: ['Kyrie'], title: ['kyrie', 'lord have mercy', 'panginoon maawa', 'panginoon kaawaan', 'ginoo kaloy-i'], lyrics: ['kyrie eleison', 'lord have mercy', 'panginoon maawa ka', 'panginoon kaawaan mo', 'ginoo kaloy-i'] },
  { part: 'gloria', categories: ['Gloria'], title: ['gloria', 'glory to god', 'papuri sa diyos', 'luwalhati sa diyos', 'himaya sa dios'], lyrics: ['glory to god in the highest', 'papuri sa diyos sa kaitaasan', 'himaya sa dios sa kahitas-an', 'gloria in excelsis'] },
  { part: 'gospel-acclamation', categories: ['Gospel Acclamation'], title: ['alleluia', 'aleluya', 'hallelujah', 'gospel acclamation'], lyrics: [] },
  { part: 'offertory', categories: ['Preparation of the Gifts', 'Offertory Song'], title: ['offertory', 'alay', 'pag-aalay', 'paghahandog', 'handog', 'halad', 'paghalad', 'we offer'], lyrics: [] },
  { part: 'sanctus', categories: ['Holy, Holy, Holy'], title: ['sanctus', 'holy holy holy', 'santo santo', 'balaan balaan'], lyrics: ['holy holy holy lord', 'santo santo santo', 'balaan balaan balaan'] },
  { part: 'agnus-dei', categories: ['Lamb of God'], title: ['agnus dei', 'lamb of god', 'kordero'], lyrics: ['agnus dei', 'lamb of god you take away', 'kordero ng diyos', 'kordero sa dios'] },
  { part: 'communion', categories: ['Communion Procession'], title: ['communion', 'komunyon', 'tinapay ng buhay', 'pan sa kinabuhi', 'bread of life'], lyrics: [] },
  { part: 'marian', categories: ['Marian Song'], title: ['maria', 'mary', 'birhen', 'inahan', 'ina ng', 'magnificat', 'hail holy queen'], lyrics: ['hail mary', 'ave maria', 'aba ginoong maria', 'maghimaya ka maria'] },
];

const has = (haystack, phrases) => phrases.some((p) => haystack.includes(` ${p} `));

/** The Mass part a song sings ('kyrie', 'sanctus', …), or null. The title is trusted first, then distinctive lines in the words. */
export function detectMassPart({ title, text } = {}) {
  const inTitle = phraseText(title);
  const byTitle = MASS_PART_RULES.find((rule) => has(inTitle, rule.title));
  if (byTitle) return byTitle.part;
  const inText = phraseText(text);
  return MASS_PART_RULES.find((rule) => has(inText, rule.lyrics))?.part ?? null;
}

/** The name on the operator's category list that `part` is filed under, or null when the list has none of its names. */
export function categoryForPart(part, categoryNames) {
  const listed = new Map((categoryNames ?? []).map((name) => [name.toLowerCase(), name]));
  const rule = MASS_PART_RULES.find((r) => r.part === part);
  return rule?.categories.map((name) => listed.get(name.toLowerCase())).find(Boolean) ?? null;
}

/**
 * One suggestion per song that would change: `language` when the words say another language than the song has, `songCategory` when the song
 * sings a Mass part it is not filed under. `unfiled` is true when the song has no category yet.
 */
export function suggestTags(songs, categoryNames) {
  return (songs ?? []).flatMap((song) => {
    if (junkReason(song.title)) return [];
    const detected = detectLanguage(`${song.title}\n${song.text ?? ''}`);
    const language = detected && detected !== song.language ? detected : null;
    const category = categoryForPart(detectMassPart(song), categoryNames);
    const filed = (song.categories ?? []).map((name) => name.toLowerCase());
    const songCategory = category && !filed.includes(category.toLowerCase()) ? category : null;
    return language || songCategory ? [{ song, language, songCategory, unfiled: filed.length === 0 }] : [];
  });
}

// ── A setlist sent to the Holy Mass queue ────────────────────────────────────────────────────────────────────────────────────────────

const BLOCK_ORDER = ['introductory', 'word', 'eucharist', 'communion', 'concluding'];
const BLOCK_OF_SLOT = { Entrance: 'introductory', Offertory: 'eucharist', Communion: 'communion', Recessional: 'concluding' };

/**
 * Setlist entries as plan rows, leaving out deleted songs and songs the plan already has. A plan keeps its rows grouped by block, so a
 * row's block never goes back a step: the setlist's own order is the order the queue plays.
 */
export function setlistQueueRows(entries, planItems = []) {
  const queued = new Set(planItems.filter((it) => it.module === 'lyrics').map((it) => String(it.sourceId)));
  let rank = 0;
  const rows = [];
  let skipped = 0;
  for (const entry of entries ?? []) {
    if (entry.deleted) continue;
    if (queued.has(String(entry.hymnId))) {
      skipped += 1;
      continue;
    }
    rank = Math.max(rank, BLOCK_ORDER.indexOf(BLOCK_OF_SLOT[entry.category] ?? 'introductory'));
    rows.push({ block: BLOCK_ORDER[rank], module: 'lyrics', sourceId: String(entry.hymnId), label: entry.title });
  }
  return { rows, skipped };
}
