// The Bible translations the app knows beyond the three it ships, and the 73-book Catholic canon every translation shares.
//
// NABRE (the New American Bible, Revised Edition, used in the Philippine Lectionary) is copyrighted, so its verses are never in this
// repository or the installer. The operator imports their own pack (a `nabre.json` in the same shape as resources/bible/*.json) and it is
// kept in the local database. Until then NABRE is listed, but the reader shows how to import it. Pure data and rules, so they can be tested.

export const NABRE_ID = 'NABRE';

/** What the translation lists show for NABRE. `attribution` is the footer line shown while it is active. */
export const NABRE_FOOTER =
  'Scripture texts: New American Bible, Revised Edition (NABRE) © Confraternity of Christian Doctrine (CCD). Local parish copy.';

export const NABRE_TRANSLATION = {
  id: NABRE_ID,
  name: 'NABRE — New American Bible (CBCP / PH Lectionary)',
  language: 'en',
  license: 'Used for liturgical preparation',
  attribution: NABRE_FOOTER,
};

/** The largest pack file accepted: the whole NABRE is about 6 MB of JSON. */
export const MAX_PACK_BYTES = 64 * 1024 * 1024;

/** Book number, code and English name, in Catholic order (the deuterocanonical books sit among the Old Testament). Numbers are fixed. */
export const CATHOLIC_CANON = [
  [1, 'GEN', 'Genesis'], [2, 'EXO', 'Exodus'], [3, 'LEV', 'Leviticus'], [4, 'NUM', 'Numbers'], [5, 'DEU', 'Deuteronomy'],
  [6, 'JOS', 'Joshua'], [7, 'JDG', 'Judges'], [8, 'RUT', 'Ruth'], [9, '1SA', '1 Samuel'], [10, '2SA', '2 Samuel'],
  [11, '1KI', '1 Kings'], [12, '2KI', '2 Kings'], [13, '1CH', '1 Chronicles'], [14, '2CH', '2 Chronicles'], [15, 'EZR', 'Ezra'],
  [16, 'NEH', 'Nehemiah'], [17, 'EST', 'Esther'], [18, 'JOB', 'Job'], [19, 'PSA', 'Psalms'], [20, 'PRO', 'Proverbs'],
  [21, 'ECC', 'Ecclesiastes'], [22, 'SNG', 'Song of Songs'], [23, 'ISA', 'Isaiah'], [24, 'JER', 'Jeremiah'], [25, 'LAM', 'Lamentations'],
  [26, 'EZK', 'Ezekiel'], [27, 'DAN', 'Daniel'], [28, 'HOS', 'Hosea'], [29, 'JOL', 'Joel'], [30, 'AMO', 'Amos'],
  [31, 'OBA', 'Obadiah'], [32, 'JON', 'Jonah'], [33, 'MIC', 'Micah'], [34, 'NAM', 'Nahum'], [35, 'HAB', 'Habakkuk'],
  [36, 'ZEP', 'Zephaniah'], [37, 'HAG', 'Haggai'], [38, 'ZEC', 'Zechariah'], [39, 'MAL', 'Malachi'],
  [40, 'MAT', 'Matthew'], [41, 'MRK', 'Mark'], [42, 'LUK', 'Luke'], [43, 'JHN', 'John'], [44, 'ACT', 'Acts'],
  [45, 'ROM', 'Romans'], [46, '1CO', '1 Corinthians'], [47, '2CO', '2 Corinthians'], [48, 'GAL', 'Galatians'], [49, 'EPH', 'Ephesians'],
  [50, 'PHP', 'Philippians'], [51, 'COL', 'Colossians'], [52, '1TH', '1 Thessalonians'], [53, '2TH', '2 Thessalonians'], [54, '1TI', '1 Timothy'],
  [55, '2TI', '2 Timothy'], [56, 'TIT', 'Titus'], [57, 'PHM', 'Philemon'], [58, 'HEB', 'Hebrews'], [59, 'JAS', 'James'],
  [60, '1PE', '1 Peter'], [61, '2PE', '2 Peter'], [62, '1JN', '1 John'], [63, '2JN', '2 John'], [64, '3JN', '3 John'],
  [65, 'JUD', 'Jude'], [66, 'REV', 'Revelation'],
  [67, 'TOB', 'Tobit'], [68, 'JDT', 'Judith'], [69, 'WIS', 'Wisdom'], [70, 'SIR', 'Sirach'], [71, 'BAR', 'Baruch'],
  [72, '1MA', '1 Maccabees'], [73, '2MA', '2 Maccabees'],
].map(([number, code, name]) => ({ number, code, name, testament: number <= 39 || number >= 67 ? 'OT' : 'NT' }));

/** The books the Catholic canon adds to the Protestant 66. */
export const DEUTEROCANONICAL_CODES = ['TOB', 'JDT', 'WIS', 'SIR', 'BAR', '1MA', '2MA'];

const byCode = new Map(CATHOLIC_CANON.map((b) => [b.code, b]));

/** The canon entry for a book code (any case), or null. */
export const canonBookByCode = (code) => byCode.get(String(code ?? '').toUpperCase()) ?? null;

/** The canon entry for a book number, or null. */
export const canonBookByNumber = (number) => CATHOLIC_CANON[Number(number) - 1] ?? null;

/** The line under the reader for an API.Bible translation: the copyright string exactly as API.Bible returned it. */
export function apiBibleFooter(copyright, translationName = '') {
  const text = String(copyright ?? '').trim();
  return text || `${translationName} — via API.Bible.`.trim();
}

/** The line shown at the foot of the reader for a translation: NABRE's required notice, an API.Bible edition's own copyright, else the license and attribution. */
export function translationFooter(translation, licenseLabel = 'License') {
  if (!translation) return '';
  if (translation.id === NABRE_ID) return NABRE_FOOTER;
  if (translation.source === 'api-bible') return apiBibleFooter(translation.copyright || translation.attribution, translation.name);
  return `${licenseLabel}: ${translation.license}. ${translation.attribution}`;
}

/** Whether a translation row can be read: NABRE with no pack imported is listed but has no text. */
export const isInstalled = (translation) => translation?.installed !== false;

const fail = (message) => {
  throw new Error(message);
};

/**
 * Checks an imported NABRE pack before anything is written, and returns it in the shape the database takes:
 * `{ translation, books, verses }`. The pack is `{ translation?, books?, verses }` where each verse is `[book, chapter, verse, text]`
 * (the same rows as resources/bible/*.json). Books are optional: the Catholic canon supplies them, so a pack with only verses works.
 * A verse in a book outside the 73-book canon is refused, so Lectionary references always resolve.
 */
export function validateBiblePack(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('This file is not a Bible pack. Choose the nabre.json file.');
  const id = data.translation?.id;
  if (id !== undefined && String(id).toUpperCase() !== NABRE_ID) fail(`This pack is for ${id}, not NABRE.`);
  if (!Array.isArray(data.verses) || data.verses.length === 0) fail('This Bible pack has no verses.');

  const names = new Map();
  for (const b of data.books ?? []) {
    const canon = canonBookByNumber(b?.number);
    if (!canon || (b.code && String(b.code).toUpperCase() !== canon.code)) {
      fail(`The pack lists a book that is not in the 73-book Catholic canon: ${JSON.stringify(b)}`);
    }
    if (typeof b.name === 'string' && b.name.trim()) names.set(canon.number, b.name.trim());
  }

  const used = new Set();
  const verses = data.verses.map((row, i) => {
    if (!Array.isArray(row) || row.length < 4) fail(`Verse ${i + 1} of the pack is not [book, chapter, verse, text].`);
    const [book, chapter, verse, text] = row;
    if (!canonBookByNumber(book) || !Number.isInteger(book)) fail(`Verse ${i + 1} is in book ${book}, which is not in the 73-book Catholic canon.`);
    if (!Number.isInteger(chapter) || chapter < 1 || !Number.isInteger(verse) || verse < 1) fail(`Verse ${i + 1} has a bad chapter or verse number.`);
    if (typeof text !== 'string' || !text.trim()) fail(`Verse ${book}:${chapter}:${verse} has no text.`);
    used.add(book);
    return [book, chapter, verse, text.trim()];
  });

  const books = CATHOLIC_CANON.map((b) => ({ ...b, name: names.get(b.number) ?? b.name }));
  return { translation: { ...NABRE_TRANSLATION }, books, verses, bookCount: used.size };
}
