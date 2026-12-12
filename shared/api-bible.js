// API.Bible (https://rest.api.bible/v1) rules, pure and shared: the Catholic editions the app recognises, how an enabled Bible becomes a
// translation id, the USFM chapter ids for the 73-book canon, and how a chapter's JSON becomes `{ verse, text }` rows.
// No network, no database: electron/api-bible.js does the fetching and caching, so every rule here can be tested on its own.

import { CATHOLIC_CANON, apiBibleFooter } from './bible-translations.js';

export const API_BIBLE_BASE = 'https://rest.api.bible/v1';

/** The reader's offline message for an uncached chapter. The service throws exactly this text, and the reader shows it inline. */
export const NOT_CACHED_MESSAGE = 'Chapter not cached yet — connect to internet or switch to an offline translation';

/** Shown calmly in the reader when the open book or chapter is not part of the chosen translation. */
export const NOT_IN_TRANSLATION_MESSAGE = 'This book or chapter is not included in the selected translation.';

/** What Settings shows when a key works but has no Bibles enabled. */
export const NO_BIBLES_MESSAGE =
  'Connected! No Bibles are enabled on this key yet. Add translations under your App settings at api.bible, then click Refresh Versions.';

/** A cached chapter of a standard-licence Bible is refreshed in the background once it is this old. */
export const STALE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

/** The Catholic Imprimatur editions the app knows by their API.Bible id. `openAccess` editions never need a licence refresh. */
export const CATHOLIC_EDITIONS = [
  { apiId: 'b907c8622b59a1f7-01', id: 'NLTCE', name: 'New Living Translation Catholic Edition', language: 'en', openAccess: false },
  { apiId: '61fd76eafa1577c2-01', id: 'GNTD', name: 'Good News Translation Catholic Edition', language: 'en', openAccess: false },
  { apiId: '179568874c45066f-01', id: 'ENGDRA', name: 'Douay-Rheims American 1899', language: 'en', openAccess: true },
  { apiId: '555fef9a6cb31151-02', id: 'CEVDCI', name: 'Contemporary English Version Interconfessional Edition', language: 'en', openAccess: false },
];

const KNOWN_BY_API_ID = new Map(CATHOLIC_EDITIONS.map((e) => [e.apiId, e]));

/** Ids the app already uses for other translations. An API.Bible edition that would take one gets an `API` suffix instead. */
export const RESERVED_IDS = ['WEB', 'TGL', 'CEB', 'NABRE'];

const LANGUAGE_BY_ISO = { eng: 'en', en: 'en', tgl: 'tl', fil: 'tl', tl: 'tl', ceb: 'ceb' };

/** The app's language code (en, tl, ceb) for an API.Bible language object; anything else reads as English. */
export const appLanguage = (language) => LANGUAGE_BY_ISO[String(language?.id ?? '').toLowerCase()] ?? 'en';

const cleanId = (text) => String(text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const OPEN_ACCESS_TEXT = /public domain|open access|creative commons|\bcc[ -]by\b|no rights reserved|free to (use|copy|distribute)/i;
const CATHOLIC_TEXT = /catholic|douay|vulgate|deuterocanon|imprimatur|nabre|jerusalem|nihil obstat/i;
const PHILIPPINE_LANGUAGES = new Set(['eng', 'en', 'tgl', 'fil', 'tl', 'ceb']);

/**
 * Of several editions sharing one `dblId` (the Digital Bible Library's id for the same text), the one to keep: a Catholic edition the
 * app knows, then the `-01` primary text edition, then the first the API listed.
 */
function preferredEdition(group) {
  const rank = (raw) => (KNOWN_BY_API_ID.has(raw.id) ? 0 : /-01$/.test(raw.id) ? 1 : 2);
  return group.reduce((best, raw) => (rank(raw) < rank(best) ? raw : best), group[0]);
}

/** Drops the duplicate editions of one `dblId`, keeping the preferred one at the position of the group's first appearance. */
export function dedupeByDblId(rows) {
  const groups = new Map();
  for (const raw of rows) {
    if (!raw || typeof raw.id !== 'string' || !raw.id) continue;
    const key = typeof raw.dblId === 'string' && raw.dblId ? `dbl:${raw.dblId}` : `id:${raw.id}`;
    groups.set(key, [...(groups.get(key) ?? []), raw]);
  }
  return [...groups.values()].map(preferredEdition);
}

/** Whether a parsed Bible belongs in the Settings list's default "Catholic & Philippine" view. */
export const isCatholicOrPhilippine = (bible) =>
  Boolean(bible.known) || bible.catholic === true || PHILIPPINE_LANGUAGES.has(String(bible.languageId ?? '').toLowerCase());

/**
 * Whether a newly discovered Bible joins the reader's dropdowns on its own: the four Catholic Imprimatur editions, and any Bible that
 * carries a standard (non-open-access) licence. Open Access Bibles are never switched on automatically.
 */
export const enabledByDefault = (bible) => {
  if (bible.known) return true;
  const copyright = String(bible.copyright ?? '').trim();
  // No copyright line (or a public-domain / Creative Commons one) is never an explicit licence, so it stays off.
  return !bible.openAccess && copyright !== '' && !OPEN_ACCESS_TEXT.test(`${copyright} ${bible.license ?? ''}`);
};

/** A Bible's label in the reader's dropdowns and Settings: its uppercase code first, so a narrow closed select still shows which one. */
export const translationLabel = (id, name) => {
  const code = String(id ?? '').toUpperCase();
  const text = String(name ?? '').trim();
  if (!text || text.toUpperCase() === code) return code;
  return text.toUpperCase().startsWith(`${code} `) ? text : `${code} — ${text}`;
};

/** A copy of `items` in A–Z order of `label(item)`, ignoring case and accents. */
export const sortByLabel = (items, label = (x) => x.label) =>
  [...items].sort((a, b) => String(label(a)).localeCompare(String(label(b)), undefined, { sensitivity: 'base' }));

/**
 * Whether a catalog row is a leftover open-access Bible to prune: not one the app should show by default, never toggled by the user,
 * and with nothing downloaded.
 */
export const isPrunableLegacy = (row) => !row.known && !row.touched && !(row.cachedChapters > 0) && !enabledByDefault(row);

/**
 * Turns the body of `GET /v1/bibles?include-full-details=true` into the Bibles the key can use, one entry per Bible (editions sharing a
 * `dblId` collapse to one):
 * `{ apiId, dblId, id, abbreviation, name, language, languageId, languageName, license, copyright, openAccess, known, catholic }`.
 * `id` is the uppercase translation id the reader uses. Entries without an id are ignored.
 */
export function parseBibles(body) {
  const rows = dedupeByDblId(Array.isArray(body?.data) ? body.data : []);
  const taken = new Set(RESERVED_IDS);
  const out = [];
  for (const raw of rows) {
    const known = KNOWN_BY_API_ID.get(raw.id);
    let id = known?.id ?? (cleanId(raw.abbreviationLocal) || cleanId(raw.abbreviation) || cleanId(raw.id));
    if (!known && RESERVED_IDS.includes(id)) id = `${id}API`;
    // Two Bibles can share an abbreviation; the second one keeps the first's text safe by taking a numbered id.
    let candidate = id;
    for (let n = 2; taken.has(candidate); n += 1) candidate = `${id}${n}`;
    taken.add(candidate);
    const license = String(raw.info ?? raw.license ?? '').trim() || (known?.openAccess ? 'Open Access' : 'API.Bible licence');
    const name = String(known?.name ?? raw.nameLocal ?? raw.name ?? candidate).trim();
    out.push({
      apiId: raw.id,
      dblId: typeof raw.dblId === 'string' ? raw.dblId : '',
      id: candidate,
      abbreviation: String(raw.abbreviation ?? candidate),
      name,
      language: known?.language ?? appLanguage(raw.language),
      languageId: String(raw.language?.id ?? '').toLowerCase(),
      languageName: String(raw.language?.name ?? raw.language?.nameLocal ?? ''),
      license,
      copyright: String(raw.copyright ?? '').trim(),
      openAccess: known?.openAccess ?? OPEN_ACCESS_TEXT.test(`${raw.info ?? ''} ${raw.copyright ?? ''}`),
      known: Boolean(known),
      catholic: Boolean(known) || CATHOLIC_TEXT.test(`${name} ${raw.name ?? ''} ${raw.description ?? ''} ${raw.info ?? ''}`),
    });
  }
  return out;
}

/** What Settings should show after a discovery call: the "0 Bibles" message, or the list. `enabled` is how many joined the reader. */
export function describeDiscovery(bibles, enabled = null) {
  if (bibles.length === 0) return { kind: 'empty', message: NO_BIBLES_MESSAGE };
  const found = `${bibles.length} Bible${bibles.length === 1 ? ' is' : 's are'} available on this key`;
  const shown = enabled === null ? '.' : `; ${enabled} ${enabled === 1 ? 'is' : 'are'} shown in the Bible reader. Tick Show in Bible Dropdown to add more.`;
  return { kind: 'ok', message: `Connected! ${found}${shown}` };
}

/** The plain-English reason for a failed API.Bible call, by HTTP status. */
export function describeHttpError(status) {
  if (status === 401 || status === 403) return 'API.Bible did not accept this key. Check it at api.bible and try again.';
  if (status === 404) return 'API.Bible does not have that Bible or chapter.';
  if (status === 429) return 'API.Bible says too many requests were made. Wait a little and try again.';
  return `API.Bible answered with an error (${status}).`;
}

/** The USFM code for a book number (1-73), or null. Our canon codes are the USFM ones: GEN..REV, then TOB JDT WIS SIR BAR 1MA 2MA. */
export const usfmFor = (bookNumber) => CATHOLIC_CANON[Number(bookNumber) - 1]?.code ?? null;

/** The API.Bible chapter id for a book number and chapter, such as `WIS.3` or `MAT.5`; null when either is not valid. */
export function chapterId(bookNumber, chapter) {
  const code = usfmFor(bookNumber);
  const n = Number(chapter);
  if (!code || !Number.isInteger(n) || n < 1) return null;
  return `${code}.${n}`;
}

/** Splits `WIS.3` back into `{ bookNumber, code, chapter }`, or null (intro chapters such as `WIS.intro` are not readable chapters). */
export function parseChapterId(id) {
  const match = /^([1-3]?[A-Z]{2,3}|[1-3][A-Z0-9]{2})\.(\d+)$/.exec(String(id ?? ''));
  if (!match) return null;
  const book = CATHOLIC_CANON.find((b) => b.code === match[1]);
  return book ? { bookNumber: book.number, code: book.code, chapter: Number(match[2]) } : null;
}

const ENC = encodeURIComponent;

/** The Bibles request. Full details bring each Bible's copyright and language up front, so Settings needs no per-Bible call. */
export const biblesUrl = () => `${API_BIBLE_BASE}/bibles?include-full-details=true`;

/** The chapter request, with the options the reader needs: verse numbers on, notes, titles and chapter numbers off. */
export function chapterUrl(apiBibleId, chapterIdText) {
  const query = 'content-type=json&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true';
  return `${API_BIBLE_BASE}/bibles/${ENC(apiBibleId)}/chapters/${ENC(chapterIdText)}?${query}`;
}

/** The request that lists a book's chapters, used by the full-Bible download to know each book's real length. */
export const bookChaptersUrl = (apiBibleId, code) => `${API_BIBLE_BASE}/bibles/${ENC(apiBibleId)}/books/${ENC(code)}/chapters`;

/** The request that lists the books a Bible really contains. A partial Bible (New Testament only, say) answers with fewer than 73. */
export const booksUrl = (apiBibleId) => `${API_BIBLE_BASE}/bibles/${ENC(apiBibleId)}/books`;

/** The USFM codes in a `bibles/{id}/books` reply. */
export function parseBookCodes(body) {
  const rows = Array.isArray(body?.data) ? body.data : [];
  return rows.map((r) => String(r?.id ?? '').toUpperCase()).filter(Boolean);
}

/** The chapter numbers in a `books/{id}/chapters` reply, in order. The `intro` entry is dropped. */
export function parseChapterList(body) {
  const rows = Array.isArray(body?.data) ? body.data : [];
  return rows.map((r) => parseChapterId(r?.id)?.chapter).filter((n) => Number.isInteger(n)).sort((a, b) => a - b);
}

// Paragraph styles that are headings or running heads, never verse text.
const HEADING_STYLE = /^(s\d?|ms\d?|mr|r|sr|cl|cd|h|toc\d|mt\d?|imt\d?|is\d?)$/;
// Stray note callers that survive in the text: [a], and the symbols * † ‡ § ¶.
const NOTE_MARK = /\[[a-z]{1,2}\]|[*†‡§¶]/g;

/** Collapses whitespace and removes footnote markers. */
export function cleanVerseText(text) {
  return String(text ?? '')
    .replace(NOTE_MARK, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

const verseNumberOf = (value) => {
  const match = /(\d+)(?:\s*[-–,]\s*\d+)*\s*[a-z]?$/i.exec(String(value ?? ''));
  return match ? Number(match[1]) : null;
};

/**
 * Reads the structured `content` of a chapter (`?content-type=json`) into `[{ verse, text }]`, in verse order. Verse markers
 * (`name: 'verse'`) start a verse; text nodes also carry `attrs.verseId` (e.g. `WIS.3.1`), which wins when present. Notes, headings
 * and footnote markers are dropped. A range marker such as `1-2` is stored under its first verse. Text that comes before the first
 * verse marker (a Psalm's heading line) joins verse 1.
 */
export function parseChapterContent(body) {
  const data = body?.data ?? body;
  const content = Array.isArray(data?.content) ? data.content : [];
  const parts = new Map();
  let current = null;
  let leading = '';

  const add = (verse, text) => {
    if (!text) return;
    parts.set(verse, [...(parts.get(verse) ?? []), text]);
  };

  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'text' || (typeof node.text === 'string' && !node.name)) {
      const fromId = verseNumberOf(String(node.attrs?.verseId ?? '').split('.').pop());
      const verse = fromId ?? current;
      if (verse === null) leading += ` ${node.text}`;
      else add(verse, node.text);
      return;
    }
    const style = String(node.attrs?.style ?? '');
    if (node.name === 'verse') {
      const n = verseNumberOf(node.attrs?.number ?? String(node.attrs?.sid ?? '').split(':').pop());
      if (n !== null) current = n;
      return;
    }
    if (node.name === 'note' || style === 'f' || style === 'x' || style === 'fe') return;
    if (node.name === 'para' && HEADING_STYLE.test(style)) return;
    for (const child of node.items ?? []) walk(child);
  };

  for (const node of content) walk(node);

  const rows = [...parts.entries()]
    .map(([verse, texts]) => ({ verse, text: cleanVerseText(texts.join(' ')) }))
    .filter((r) => r.text)
    .sort((a, b) => a.verse - b.verse);
  const head = cleanVerseText(leading);
  if (head && rows.length) rows[0] = { ...rows[0], text: `${head} ${rows[0].text}` };
  return rows;
}

/** The copyright string of a chapter reply, falling back to the Bible's own. */
export const chapterCopyright = (body, fallback = '') => String(body?.data?.copyright ?? fallback ?? '').trim();

/** Whether a cached chapter fetched at `fetchedAt` (ISO text) is due a background refresh. Open-access Bibles never are. */
export function needsRefresh({ fetchedAt, openAccess = false }, now = new Date()) {
  if (openAccess) return false;
  const when = Date.parse(fetchedAt ?? '');
  if (!Number.isFinite(when)) return true;
  return now.getTime() - when > STALE_AFTER_MS;
}

export { apiBibleFooter };

/** Chapters per book in the Catholic canon, used until a book's real chapter list has been fetched (the download reads the exact list). */
export const DEFAULT_CHAPTER_COUNTS = [
  50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31, 12, 8, 66, 52, 5, 48, 14, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4,
  28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22,
  14, 16, 19, 51, 6, 16, 15,
];

/** The default chapter count for a book number, or 0. */
export const defaultChapterCount = (bookNumber) => DEFAULT_CHAPTER_COUNTS[Number(bookNumber) - 1] ?? 0;
