// Find Lyrics: a song read from a web page or a pasted sheet, as the app keeps songs. The page itself is read by a small script in the
// browser (electron/web-lyrics.js), which only copies text out; everything that decides what is the title, a section, a chord or a line to
// sing is here, so the tests run it without a browser. Pure: no Electron or DOM imports.
//
// What comes out is tagged lyrics ("[Verse 1]", "[Chorus]", a blank line between slides) with the chords inline ("[G]Amazing [C]grace"). The
// operator always sees and corrects it in the Import drawer before anything is saved.
import { CHORD, hasChords, hasSungWords, isBandLine, isBandOnly, isChordLine, isDirective, labelledChords, stripChords } from './chords.js';
import { chordSheetToChordPro, chordsIn, detectKey, keyFit, placeChords, withBandCue } from './chordpro.js';
import { detectLanguage } from './hymnal-cleanup.js';
import { isMetadataLine } from './lyrics-import.js';
import { sectionHeader } from './lyrics-parser.js';
import { firstLyricLine } from './song-form.js';
import { parseKey, transposeKey } from './setlist-tools.js';
import { splitSongbookNumber, tidyTitle, titleProblem } from './song-title.js';
import { siteOf } from './web-address.js';

/** The most text one page may give. A song is a few thousand characters; anything past this is not one. */
export const MAX_PAGE_TEXT = 60_000;
const MAX_TITLE = 120;
const MAX_ARTIST = 80;

const str = (value, max = MAX_PAGE_TEXT) => (typeof value === 'string' ? value.slice(0, max) : '');

// ── Text ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', eacute: 'é', ntilde: 'ñ', Ntilde: 'Ñ', aacute: 'á', iacute: 'í', oacute: 'ó', uacute: 'ú' };
const decodeEntities = (text) =>
  text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z][a-z0-9]{1,30}));/gi, (whole, dec, hex, name) => {
    if (name) return ENTITIES[name] ?? ENTITIES[name.toLowerCase()] ?? whole;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
  });

const CYRILLIC = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i' };

/**
 * Page text made plain, one character for one character, so a chord stays over its syllable: curly quotes straight, every kind of space a
 * space, and the look-alike Cyrillic letters some sites hide in English words made Latin. Characters that take no room are dropped.
 */
export function plainText(value) {
  return str(value)
    .normalize('NFC')
    .replace(/\r\n?|[\u2028\u2029\v\f]/g, '\n')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff\u00ad\0]/g, '')
    .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
    .replace(/[\u2018\u2019\u02bc\u00b4]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/(?<=[A-Za-z])[аеорсухі]|[аеорсухі](?=[A-Za-z])/g, (ch) => CYRILLIC[ch]);
}

const tidyBlock = (text) =>
  text
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '');

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'wbr', 'source']);
const BLOCK_TAGS = new Set(['p', 'div', 'li', 'ul', 'ol', 'section', 'article', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'blockquote', 'pre']);

/** The text of a piece of HTML: a line per <br> and block, without scripts and without what the site itself marks as not lyrics. */
export function htmlToText(html) {
  const source = str(html, 1_000_000);
  let out = '';
  let from = 0;
  // While inside a left-out element, the tags still open in it.
  let skip = 0;
  let skipTag = '';
  const newLine = () => {
    if (out && !out.endsWith('\n')) out += '\n';
  };
  for (const m of source.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/gi)) {
    if (!skip) out += decodeEntities(source.slice(from, m.index).replace(/\s+/g, ' ').replace(/^ (?=\S)/, (sp) => (out === '' || out.endsWith('\n') ? '' : sp)));
    from = m.index + m[0].length;
    const tag = m[2]?.toLowerCase();
    if (!tag) continue;
    const closing = m[1] === '/';
    const alone = VOID_TAGS.has(tag) || /\/\s*$/.test(m[3]);
    if (skip) {
      if (tag === skipTag && !alone) skip += closing ? -1 : 1;
      continue;
    }
    if (!closing && !alone && (['script', 'style', 'svg', 'button', 'noscript'].includes(tag) || /\bdata-exclude-from-selection\s*=\s*["']?true/i.test(m[3]) || /\baria-hidden\s*=\s*["']?true/i.test(m[3]))) {
      skip = 1;
      skipTag = tag;
      continue;
    }
    if (tag === 'br') out += '\n';
    else if (BLOCK_TAGS.has(tag)) newLine();
  }
  if (!skip) out += decodeEntities(source.slice(from).replace(/\s+/g, ' '));
  return tidyBlock(plainText(out));
}

// ── Sections ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const SECTION_WORDS = {
  verse: 'Verse', berso: 'Verse', bersikulo: 'Verse', stanza: 'Verse', strophe: 'Verse', estrofa: 'Verse',
  chorus: 'Chorus', koro: 'Chorus', coro: 'Chorus', hook: 'Chorus',
  refrain: 'Refrain', response: 'Response', tugon: 'Response',
  prechorus: 'Pre-Chorus', liftin: 'Pre-Chorus', postchorus: 'Tag',
  bridge: 'Bridge', tulay: 'Bridge', tag: 'Tag', vamp: 'Tag',
  intro: 'Intro', introduction: 'Intro', prelude: 'Intro',
  interlude: 'Interlude', turnaround: 'Interlude',
  instrumental: 'Instrumental', instrumentalbreak: 'Instrumental', solo: 'Instrumental', guitarsolo: 'Instrumental', pianosolo: 'Instrumental', break: 'Instrumental', instr: 'Instrumental',
  outro: 'Outro', ending: 'Outro', coda: 'Outro', finale: 'Outro',
};
const NAME = 'pre[-\\s]?chorus|post[-\\s]?chorus|lift[-\\s]?in|instrumental\\s+break|guitar\\s+solo|piano\\s+solo|[a-z]+';
const HEADER = new RegExp(`^(${NAME})\\.?\\s*(?:#|no\\.?\\s*)?(\\d{1,2})?[a-d]?\\s*(?:\\(?(?:[x×]\\s*(\\d{1,2})|(\\d{1,2})\\s*[x×])\\)?)?\\s*(?:[:.\\-–,/&].*)?$`, 'i');
const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6 };

/** { type, number, times } for the inside of a section mark ("Verse 1: Choir", "Chorus x2"), or null for anything else. */
function sectionOf(inside) {
  const text = inside.trim().replace(/\b(verse|stanza)\s+(i{1,3}|iv|vi?)\b/i, (_, word, roman) => `${word} ${ROMAN[roman.toLowerCase()]}`);
  const m = HEADER.exec(text);
  const type = m && SECTION_WORDS[m[1].toLowerCase().replace(/[-\s]/g, '')];
  return type ? { type, number: m[2] ? Number(m[2]) : 0, times: Number(m[3] ?? m[4] ?? 0) } : null;
}

/**
 * The section mark on a line of a web page or a song sheet, or null. Knows brackets ("[Verse 1: Choir]", "(Koro)"), a word alone ("CHORUS:",
 * "Verse 2") and ChordPro ("{soc}", "{comment: Bridge}"). A bracket with something else in it ("[Produced by …]") is `{ type: null }`: it is
 * not sung, and what follows it is a new part.
 */
export function songHeader(line) {
  const text = String(line ?? '').trim();
  const directive = /^\{\s*(?:start_of_|so)(chorus|verse|bridge|c|v|b)\s*(?::\s*(.*?))?\s*\}$/i.exec(text);
  if (directive) return sectionOf(directive[2] ?? '') ?? { type: { c: 'Chorus', v: 'Verse', b: 'Bridge' }[directive[1][0].toLowerCase()], number: 0, times: 0 };
  const comment = /^\{\s*(?:c|ci|cb|comment(?:_italic|_box)?)\s*:\s*(.*?)\s*\}$/i.exec(text);
  if (comment) return sectionOf(comment[1]);
  const bracket = /^\[\s*([^\][]+?)\s*\]\s*:?$/.exec(text) ?? /^\(\s*([^()]+?)\s*\)\s*:?$/.exec(text);
  if (bracket) {
    const known = sectionOf(bracket[1]);
    if (known) return known;
    // The app's own short tags ([V1], [C]) stay as typed. A chord alone in brackets is a chord.
    const own = text[0] === '[' ? sectionHeader(text) : null;
    if (own?.kind) return { type: own.kind, number: Number(own.number) || 0, times: 0 };
    if (text[0] !== '[' || isChordLine(bracket[1])) return null;
    return { type: null, number: 0, times: /^(?:x\s*\d+|\d+\s*x)$/i.test(bracket[1]) ? Number(/\d+/.exec(bracket[1])[0]) : 0 };
  }
  // A word alone is a mark only when nothing but a number and a colon follow it.
  const word = /^((?:pre|post)[-\s]?chorus|[a-z]+)\s*(\d{1,2})?\s*(?:\(?(?:[x×]\s*(\d{1,2})|(\d{1,2})\s*[x×])\)?)?\s*[:.]?$/i.exec(text);
  if (!word || word[1].toLowerCase() === 'break' || word[1].toLowerCase() === 'solo') return null;
  return sectionOf(text.replace(/[:.]$/, ''));
}

// Lines about the song, not of it, that a chart has above its first section.
const CHART_NOTE = /^\s*(?:capo|key|tuning|tempo|bpm|time(?:\s+signature)?|strumming|difficulty|tabbed by|transcribed by|chords? by|author|artist|title|song|album|ccli|standard tuning|\d+\s+contributors?)\b\s*(?:[:#=].*|\d.*|$)/i;
const CHORD_WORDS = /^\s*(?:chords?(?: used)?|strumming(?: pattern)?)\s*:?\s*$/i;
/** A line of a guitar tab's staff: "e|---0---2---|". */
const isTabLine = (line) => /^\s*[A-Ga-g][#b]?\s*[|:\]].*-{2,}/.test(line) && !/[a-z]{3,}/i.test(line.replace(/^\s*[A-Ga-g][#b]?/, ''));

/** The number at the start of a hymn's verse ("1. Amazing grace"), or 0. */
const verseNumber = (line) => Number(/^\s*(\d{1,2})[.)]\s*\S/.exec(line)?.[1] ?? 0);
/** The same with no dot ("1 Amazing grace"), as hymn sites print it. Only a run of 1, 2, 3 … is taken for verse numbers. */
const bareNumber = (line) => Number(/^\s*(\d{1,2})[ \t]+['"‘’“”(]?\p{L}/u.exec(line)?.[1] ?? 0);

/**
 * A page's text as tagged lyrics, chords still above or among the words. Marks become the app's own tags, unmarked parts are named by what they
 * are (an intro of chords, a numbered verse), and a repeated "[Chorus]" with nothing under it gets the chorus's words, as it is sung again.
 * Text with no marks at all, no numbers and no chord-only part stays untagged: each paragraph is then a verse.
 */
export function toTaggedSong(text) {
  const parts = [];
  let part = null;
  let marked = false;
  const open = (type, number = 0, times = 0) => {
    part = { type, number, times, lines: [] };
    parts.push(part);
  };
  for (const line of String(text ?? '').split('\n')) {
    const header = songHeader(line);
    if (header) {
      if (header.type) marked = true;
      // "[x2]" on its own line says the part above is sung twice. Any other unknown bracket only ends the part above.
      if (!header.type && header.times && part) part.times = header.times;
      else open(header.type, header.number, header.times);
      continue;
    }
    // {eoc} closes a ChordPro part: what follows is its own.
    if (/^\s*\{\s*(?:end_of_|eo[cvb]\b)/i.test(line)) {
      open(null);
      continue;
    }
    if (isTabLine(line) || CHORD_WORDS.test(line) || (isDirective(line) && !/^\s*\{\s*(?:c|comment)/i.test(line))) continue;
    const chords = labelledChords(line);
    if (chords !== null) {
      const label = songHeader(line.replace(/[:\-–](?!\s*chorus).*$/i, ''));
      open(label?.type ?? 'Instrumental', label?.number ?? 0);
      part.lines.push(chords);
      open(null);
      marked = true;
      continue;
    }
    // "Chorus: Praise the Lord" starts a chorus and sings its first line.
    const led = /^\s*(verse\s*\d*|chorus|koro|refrain|bridge)\s*:\s+(\S.*)$/i.exec(line);
    if (led) {
      const { type, number } = sectionOf(led[1]);
      open(type, number);
      part.lines.push(led[2]);
      marked = true;
      continue;
    }
    if (!part) open(null);
    part.lines.push(line);
  }

  // Unmarked text is taken apart at its blank lines, each paragraph named by what is in it.
  const sections = [];
  for (const p of parts) {
    if (p.type) {
      sections.push(p);
      continue;
    }
    for (const block of p.lines.join('\n').split(/\n[ \t]*\n+/)) {
      if (block.trim()) sections.push({ type: null, number: 0, times: p.times, lines: block.split('\n') });
    }
  }
  const sung = sections.map((s) => hasSungWords(s.lines.join('\n')));
  const numbersBy = (read) => sections.map((s) => (s.type ? 0 : read(s.lines.find((l) => l.trim() && !isBandLine(l)) ?? '')));
  const bare = numbersBy(bareNumber);
  const inOrder = bare.filter(Boolean);
  const numberOf = inOrder.length >= 2 && inOrder.every((n, i) => n === i + 1) ? bareNumber : verseNumber;
  const numbers = numberOf === bareNumber ? bare : numbersBy(verseNumber);
  const numbered = numbers.filter(Boolean).length >= 2 && numbers.filter(Boolean).every((n, i, all) => i === 0 || n > all[i - 1]);
  const bandParts = sections.some((s, i) => !s.type && !sung[i] && s.lines.some((l) => l.trim()));
  if (!marked && !numbered && !bandParts) return tidyBlock(sections.map((s) => s.lines.join('\n')).join('\n\n'));

  let verses = 0;
  const bodies = new Map();
  const out = [];
  sections.forEach((s, i) => {
    let lines = [...s.lines];
    let { type, number } = s;
    if (!type) {
      if (!sung[i]) type = !sung.slice(0, i).some(Boolean) ? 'Intro' : !sung.slice(i + 1).some(Boolean) ? 'Outro' : 'Instrumental';
      else type = 'Verse';
      if (numbered && numbers[i]) {
        number = numbers[i];
        const at = lines.findIndex((l) => numberOf(l));
        lines[at] = lines[at].replace(/^(\s*\d{1,2}(?:[.)]\s*|[ \t]+))/, (m) => (at > 0 && isChordLine(lines[at - 1]) ? ' '.repeat(m.length) : ''));
      }
    }
    if (type === 'Verse') {
      verses = number || verses + 1;
      number = verses;
    }
    let body = tidyBlock(lines.join('\n'));
    const key = `${type} ${number}`;
    if (!body) body = bodies.get(key) ?? '';
    else if (!bodies.has(key)) bodies.set(key, body);
    if (!body) return;
    if (s.times > 1) body = withBandCue(body, `x${s.times}`);
    out.push(`[${type}${number ? ` ${number}` : ''}]\n${body}`);
  });
  return out.join('\n\n');
}

/** Lines above the first section that are about the chart ("Capo: 2", "Key: G"), taken out and read. */
function withoutChartNotes(text) {
  const lines = text.split('\n');
  const firstHeader = lines.findIndex((l) => songHeader(l)?.type);
  const limit = firstHeader < 0 ? Math.min(lines.length, 12) : firstHeader;
  let capo = 0;
  let key = '';
  const kept = lines.filter((line, i) => {
    if (isMetadataLine(line)) return false;
    if (i >= limit || !CHART_NOTE.test(line) || !/[:#=\d]/.test(line)) return true;
    const fret = /capo\D*(\d{1,2})/i.exec(line);
    if (fret) capo = Number(fret[1]);
    const named = /^\s*key(?:\s+of)?\s*[:=]?\s*([A-G][#b]?m?)\b/i.exec(line);
    if (named) key = named[1];
    return false;
  });
  return { text: kept.join('\n'), capo, key };
}

// ── Titles ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const CUE_TITLE = /^\s*(?:ref|refrain|intro|koro|coro|end|ending|verse|coda|bridge|interlude|instrumental|outro|(?:pre-?)?chorus)\b\.?\s*\d*\s*(?:[:.].*)?$/i;

/**
 * Why a title cannot be saved for an imported song: 'empty', 'number', 'chord' or 'cue', or null when it can. As titleProblem, except that a
 * name which only starts with a cue word ("Bridge Over Troubled Water") is a name.
 */
export function importTitleProblem(title) {
  const problem = titleProblem(title);
  if (problem !== 'cue') return problem;
  return CUE_TITLE.test(title) || labelledChords(title) !== null ? 'cue' : null;
}

/** A title as it is saved: tidied, with a song book number typed after it (a tab or several spaces apart) as the song's code. */
export function cleanSongTitle(raw) {
  const { title, code } = splitSongbookNumber(plainText(raw).replace(/\n/g, ' ').trimEnd());
  return { title: tidyTitle(title).slice(0, MAX_TITLE).trim(), code };
}

const DECORATION = /\s*(?:[([]\s*)?(?:official\s+)?(?:lyrics?(?:\s*(?:and|&|\+|with)\s*chords?)?|chords?(?:\s*(?:and|&|\+)\s*(?:lyrics?|tabs?))?|guitar\s+chords?|ukulele\s+chords?|tabs?|letra)(?:\s*[)\]])?\s*$/i;

/** A page's heading as { title, artist }: "John Newton – Amazing Grace Lyrics | Genius Lyrics" and "Amazing Grace Lyrics by John Newton". */
export function readPageTitle(heading, { artistFirst = false } = {}) {
  let text = plainText(heading).replace(/\n/g, ' ').trim();
  // The site's name, after a bar, an @, or a dash.
  text = text.replace(/\s+[|·•»@]\s+.*$/, '').replace(/\s+[-–—]\s+\S+\.(?:com|org|net|info|ph|co)$/i, '');
  const by = /^(.+?)\s+(?:official\s+)?(?:lyrics?|chords?)(?:\s*(?:and|&)\s*(?:lyrics?|chords?))?\s+by\s+(.+)$/i.exec(text) ?? /^(.+?)\s+(?:official\s+)?lyrics?\s*[-–—]\s*(.+)$/i.exec(text);
  if (by) return { title: by[1].trim(), artist: by[2].replace(DECORATION, '').trim() };
  const bare = text.replace(DECORATION, '').trim();
  const decorated = bare !== '' && bare !== text;
  if (decorated) text = bare;
  const dash = /^(.+?)\s+[-–—]\s+(.+)$/.exec(text);
  if (dash && (artistFirst || decorated)) return artistFirst ? { title: dash[2].replace(DECORATION, '').trim(), artist: dash[1].trim() } : { title: dash[2].trim(), artist: dash[1].trim() };
  return { title: text, artist: '' };
}

// ── The sites ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Genius: the lyrics are in `data-lyrics-container` blocks, with contributor counts and adverts marked as not lyrics. */
export function parseGenius({ containers, heading, artist }) {
  let text = (Array.isArray(containers) ? containers : []).map(htmlToText).filter(Boolean).join('\n');
  // Older pages leave these in the text itself.
  text = text
    .split('\n')
    .filter((line, i) => !(i < 3 && /^\d+\s+contributors?/i.test(line)) && !/^you might also like$/i.test(line.trim()) && !/^see .+ live(?:get tickets.*)?$/i.test(line.trim()))
    .join('\n')
    .replace(/\d*Embed\s*$/, '');
  const page = readPageTitle(heading, { artistFirst: true });
  return { title: page.title, artist: str(artist, 200).trim() || page.artist, text: tidyBlock(text) };
}

/** A chord as a site writes it, as one the app knows: "G*" is G, the German H is B. Null when it is no chord at all. */
function knownChord(name) {
  const text = name.trim().replace(/\*+$/, '');
  if (CHORD.test(text)) return text;
  const german = text.replace(/^H(?=$|[^a-z]|m|sus|maj|dim|add)/, 'B').replace(/\/H$/, '/B');
  return CHORD.test(german) ? german : null;
}

/**
 * Ultimate Guitar's own chart text, where every chord is marked "[ch]G[/ch]" and stands over the words, as inline ChordPro. The marks are
 * trusted: a chord the app does not know becomes a note to the band, never a word on the projector.
 */
export function ugToChordPro(content) {
  const rows = plainText(content)
    .replace(/\[\/?tab\]/gi, '')
    .split('\n')
    .map((source) => {
      const chords = [];
      let words = '';
      let from = 0;
      for (const m of source.matchAll(/\[ch\](.*?)\[\/ch\]/gi)) {
        words += source.slice(from, m.index);
        const chord = knownChord(m[1]) ?? (/^N\.?C\.?$/i.test(m[1].trim()) ? 'N.C.' : `*${m[1].replace(/[[\]{}]/g, '').trim()}`);
        chords.push({ at: words.length, chord, width: m[1].length });
        words += ' '.repeat(m[1].length);
        from = m.index + m[0].length;
      }
      words += source.slice(from);
      return { chords, words };
    });
  const out = [];
  for (let i = 0; i < rows.length; i += 1) {
    const { chords, words } = rows[i];
    if (chords.length === 0) {
      out.push(words);
      continue;
    }
    const between = words.replace(/[\s|,/\-–.%:]+/g, '');
    const repeat = /^\(?(?:x(\d+)|(\d+)x)\)?$/i.exec(between);
    if (between && !repeat) {
      // Words on the same line: "Intro: G C", or a line that is already sung with its chords among the words.
      const label = /^\s*([a-z-]+\s*\d*)\s*[:\-–]?\s*$/i.exec(words.trimEnd());
      if (label && songHeader(label[1])?.type) out.push(`${label[1].trim()}: ${chords.filter((c) => !c.chord.startsWith('*')).map((c) => c.chord).join('  ')}`);
      else out.push(inlineChords(chords, words));
      continue;
    }
    if (repeat) chords.push({ at: words.search(/\S/), chord: `*x${repeat[1] ?? repeat[2]}` });
    const next = rows[i + 1];
    if (next && next.chords.length === 0 && next.words.trim() && !songHeader(next.words) && !isBandLine(next.words) && !isTabLine(next.words)) {
      out.push(placeChords(chords.sort((a, b) => a.at - b.at), next.words));
      i += 1;
    } else {
      // For the band alone: plain chords, and a repeat as a cue under them.
      const names = chords.filter((c) => !c.chord.startsWith('*')).map((c) => c.chord);
      if (names.length) out.push(names.join('  '));
      if (repeat) out.push(`{c: x${repeat[1] ?? repeat[2]}}`);
    }
  }
  return out.join('\n');
}

/** Chords that stand among the words of their own line: each takes the place its name had. */
function inlineChords(chords, words) {
  let out = '';
  let from = 0;
  for (const { at, chord, width } of chords) {
    out += `${words.slice(from, at)}[${chord}]`;
    from = at + width;
  }
  return (out + words.slice(from)).replace(/[ \t]{2,}/g, ' ').trim();
}

/** Ultimate Guitar files songs by no known artist under names such as "Misc Praise Songs", which are not anyone's. */
const ugArtist = (name) => str(name, 200).split('/').map((n) => n.trim()).filter((n) => n && !/^misc\b/i.test(n)).join(', ');

/**
 * Ultimate Guitar. While the page loads the chart is JSON in its `.js-store` element. Once loaded that is gone: the chart is in a <pre> (with
 * the X of a pop-up in it), the artist in the page's title, and the key and the capo in a line of facts ("Tuning: E A D G B E Key: G Capo: 2").
 */
export function parseUltimateGuitar({ store, pre, heading, headings = [], facts }) {
  let data = null;
  try {
    data = JSON.parse(str(store, 3_000_000))?.store?.page?.data ?? null;
  } catch {
    data = null;
  }
  const content = str(data?.tab_view?.wiki_tab?.content);
  const page = readPageTitle(heading);
  const chart = content || (Array.isArray(pre) ? pre : []).map((p) => str(p)).sort((a, b) => b.length - a.length)[0] || '';
  const meta = data?.tab_view?.meta;
  const by = headings.map((h) => /\bby\s+(.+?)\s*@\s*Ultimate-Guitar/i.exec(h)?.[1]).find(Boolean) ?? '';
  return {
    title: str(data?.tab?.song_name, 200).trim() || page.title,
    artist: ugArtist(data?.tab?.artist_name || by || page.artist),
    text: /\[ch\]/i.test(chart) ? ugToChordPro(chart) : plainText(chart).replace(/^[ \t]*[X×✕][ \t]*(?:\n|$)/gm, ''),
    key: str(data?.tab?.tonality_name || meta?.tonality || /Key:\s*([A-G][#b]?m?)(?![a-z])/.exec(str(facts, 200))?.[1], 12),
    capo: Number(meta?.capo) || Number(/Capo:\s*(\d+)/.exec(str(facts, 200))?.[1]) || 0,
  };
}

/** How much a block of page text looks like a song: many short lines, few of them links or full sentences. */
function lyricScore({ text, links = 0, hint = false }) {
  const lines = plainText(text).split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length < 4) return 0;
  const short = lines.filter((l) => l.length <= 70).length / lines.length;
  const average = lines.reduce((sum, l) => sum + l.length, 0) / lines.length;
  const linkShare = Math.min(1, links / lines.length);
  const marks = lines.filter((l) => songHeader(l)?.type || isChordLine(l)).length;
  return Math.min(lines.length, 80) * short * (1 - linkShare) * (average > 90 ? 0.2 : average < 9 && !marks ? 0.5 : 1) * (hint ? 1.8 : 1) + Math.min(marks, 20);
}

/** Any other page: the block that reads most like lyrics. The candidates are the page's text blocks, each with its number of links. */
export function parsePage({ blocks, headings }) {
  const list = (Array.isArray(blocks) ? blocks : []).filter((b) => b && typeof b.text === 'string');
  let best = null;
  for (const block of list) {
    const score = lyricScore(block);
    // A wrapper scores a little more than the lyrics inside it, by the few extra lines it adds. The tighter block is the better one.
    if (score > 0 && (!best || score > best.score * 1.25 || (score >= best.score * 0.8 && block.text.length < best.block.text.length))) best = { score: Math.max(score, best?.score ?? 0), block };
  }
  const page = (Array.isArray(headings) ? headings : []).map((h) => readPageTitle(h)).find((h) => h.title && importTitleProblem(h.title) === null) ?? { title: '', artist: '' };
  // "Ancient & Modern, 2013" under the last verse is the book the words are from.
  const text = best ? plainText(best.block.text).replace(/\n[ \t]*\n[^\n]{3,80},\s*(?:1[5-9]|20)\d{2}\.?\s*$/, '') : '';
  return { ...page, text };
}

/** The title and artist a ChordPro file names itself ({title: …}, {artist: …}, {key: …}). */
function chordProMeta(text) {
  const read = (names) => new RegExp(`^\\s*\\{\\s*(?:${names})\\s*:\\s*(.*?)\\s*\\}\\s*$`, 'im').exec(text)?.[1] ?? '';
  return { title: read('t|title'), artist: read('artist|composer|st|subtitle'), key: read('key'), capo: Number(read('capo')) || 0 };
}

// ── One song ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** How many of a chart's chords must belong to the key its page names. Visitors fill that in, and it is often another version's. */
const NAMED_KEY_FIT = 0.6;

/** The key to offer: the page's own when the chords agree with it, else the one the chords are in. Always spelled as the Key box spells it. */
function keyFor(named, capo, chords) {
  const found = detectKey(chords);
  // With a capo, a site names the key that sounds while the chart shows the shapes that are played.
  if (parseKey(named) && !(capo > 0 && found) && (!found || keyFit(chords, named) >= NAMED_KEY_FIT)) return transposeKey(named, 12);
  return found;
}

/**
 * What the Import drawer opens with, from the parts a site or a paste gave: `{ title, artist, text, key?, capo? }`. Null when there is
 * nothing to sing in it.
 */
export function songFromParts({ title, artist = '', text, key = '', capo = 0 }, source) {
  const notes = withoutChartNotes(text);
  let raw = tidyBlock(chordSheetToChordPro(toTaggedSong(notes.text)));
  if (!hasSungWords(raw.split('\n').filter((l) => !sectionHeader(l)?.kind).join('\n'))) return null;
  const cleaned = cleanSongTitle(title);
  // A heading that is a number, a chord or a cue is no title; the song's first line is the usual name of a hymn without one.
  const named = importTitleProblem(cleaned.title) === null ? cleaned.title : tidyTitle(firstLyricLine(raw)).slice(0, MAX_TITLE);
  const chords = chordsIn(raw, { tagged: true });
  const fret = capo || notes.capo;
  if (fret && chords.length) raw = sectionHeader(raw.split('\n')[0])?.kind ? raw.replace('\n', `\n{c: Capo ${fret}}\n`) : `{c: Capo ${fret}}\n${raw}`;
  const words = raw.split('\n').filter((l) => !sectionHeader(l)?.kind).join('\n');
  return {
    source,
    title: importTitleProblem(named) === null ? named : '',
    artist: tidyTitle(plainText(artist).replace(/\n/g, ' ')).slice(0, MAX_ARTIST).trim(),
    code: cleaned.code,
    raw,
    hasChords: hasChords(words),
    key: chords.length ? keyFor(key || notes.key, fret, chords) : '',
    capo: fret,
    language: detectLanguage(`${named}\n${stripChords(words)}`),
  };
}

/**
 * The song on a page, from what the browser script copied out of it (see PAGE_READER in electron/web-lyrics.js). Text the operator selected
 * on the page is used before anything else. Null when no lyrics were found.
 */
export function songFromPage(page) {
  if (!page || typeof page !== 'object') return null;
  const headings = (Array.isArray(page.headings) ? page.headings : []).map((h) => str(h, 300)).filter(Boolean).slice(0, 6);
  const site = siteOf(page.url);
  const fromSite = site === 'genius' ? parseGenius({ containers: page.containers, heading: headings[0] ?? '', artist: page.artist }) : site === 'ultimate-guitar' ? parseUltimateGuitar({ store: page.store, pre: page.pre, heading: headings[0] ?? '', headings, facts: page.facts }) : null;
  const selection = plainText(page.selection);
  if (selection.split('\n').filter((l) => l.trim()).length >= 2) {
    const names = fromSite ?? parsePage({ blocks: [], headings });
    const song = songFromParts({ ...names, text: selection }, 'selection');
    if (song) return song;
  }
  if (fromSite?.text.trim()) return songFromParts(fromSite, site);
  const generic = parsePage({ blocks: page.blocks, headings });
  return songFromParts(fromSite ? { ...generic, title: fromSite.title || generic.title, artist: fromSite.artist || generic.artist } : generic, 'page');
}

/** The song in pasted text: a chart, tagged lyrics, ChordPro, or plain words. A single line above the first section or paragraph is its title. */
export function songFromPaste(value) {
  const text = tidyBlock(/\[ch\]/i.test(str(value)) ? ugToChordPro(value) : plainText(value));
  if (!text.trim()) return null;
  const meta = chordProMeta(text);
  const lines = text.split('\n');
  const firstLine = lines.findIndex((l) => l.trim());
  let title = meta.title;
  let body = text;
  if (!title) {
    const head = lines[firstLine];
    const after = lines[firstLine + 1];
    const alone = after !== undefined && (!after.trim() || songHeader(after)?.type);
    if (alone && !songHeader(head) && !isBandLine(head) && !CHART_NOTE.test(head) && !isMetadataLine(head) && head.trim().length <= 80 && !verseNumber(head)) {
      title = head;
      body = lines.slice(firstLine + 1).join('\n');
    }
  }
  return songFromParts({ title, artist: meta.artist, text: body, key: meta.key, capo: meta.capo }, 'paste');
}

/** True when a song has at least one slide for the congregation: what Save asks before anything is written. */
export const isSingable = (slides) => (slides ?? []).some((s) => !isBandOnly(s.lyricsText) && String(s.lyricsText ?? '').trim() !== '');
