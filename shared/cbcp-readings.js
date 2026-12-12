// Reads the day's Mass readings from the CBCP's public Daily Readings pages (https://cbcp.ph/daily-readings/), which print the Philippine
// Lectionary (NABRE) text. Pure parsing and mapping, so it can be tested without the network; electron/cbcp-readings.js does the fetching and
// the caching. The texts are the CBCP's: they are fetched on the operator's request and kept on this computer, never shipped.

export const CBCP_DAILY_READINGS_URL = 'https://cbcp.ph/daily-readings/';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function daySlug(date) {
  const m = DATE.exec(String(date ?? ''));
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const real = new Date(Date.UTC(year, month - 1, day));
  if (real.getUTCFullYear() !== year || real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day) return null;
  return `${MONTHS[month - 1]}-${day}-${year}`;
}

/** The page for a date, `https://cbcp.ph/readings/december-31-2026/`, or null for anything that is not a real YYYY-MM-DD date. */
export function cbcpDayUrl(date) {
  const slug = daySlug(date);
  return slug && `https://cbcp.ph/readings/${slug}/`;
}

/** The same page by WordPress query, `https://cbcp.ph/?daily_reading=december-31-2026`: cbcp.ph's /readings/ permalinks can answer 404 for posted days. */
export function cbcpFallbackDayUrl(date) {
  const slug = daySlug(date);
  return slug && `https://cbcp.ph/?daily_reading=${slug}`;
}

/** The Lectionary reading each CBCP heading is, matched on the heading's wording. Headings with no slot here (the saint, a sequence) are skipped. */
const HEADINGS = [
  [/^(first reading|reading\s*(i|1))$/i, 'First Reading'],
  [/^(second reading|reading\s*(ii|2))$/i, 'Second Reading'],
  [/^responsorial psalm$/i, 'Responsorial Psalm'],
  [/^(alleluia|gospel acclamation|verse before the gospel|lenten gospel acclamation|gospel acclamation .*)$/i, 'Gospel Acclamation'],
  [/^gospel$/i, 'Gospel'],
];

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', aacute: 'á', agrave: 'à', auml: 'ä', iacute: 'í', oacute: 'ó', ouml: 'ö', uacute: 'ú', uuml: 'ü', ntilde: 'ñ', ccedil: 'ç', middot: '·', sbquo: '‚', bdquo: '„' };

const decode = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] === '#') {
      const code = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });

const stripTags = (html) => decode(html.replace(/<[^>]*>/g, ''));

/** One `<p>` as plain lines: line breaks kept, tags and entities removed, each line trimmed. */
const paragraphText = (html) =>
  decode(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''))
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');

/** The refrain of a response paragraph ("R. (11a) Let the heavens be glad!"), without the mark and the verse letter, or null. */
function refrainOf(paragraphHtml) {
  const strong = /^\s*<strong>([\s\S]*?)<\/strong>\s*$/i.exec(paragraphHtml);
  if (!strong) return null;
  const text = paragraphText(strong[1]);
  const m = /^R\.\s*(?:\([^)]*\)\s*)?([\s\S]+)$/i.exec(text);
  return m ? m[1].replace(/\s+/g, ' ').trim() : null;
}

/** The heading block `<h3>Reading I<br /><span>1 John 2:18-21</span></h3>` as its title and its citation. */
function headingOf(h3Inner) {
  const span = /<span[^>]*>([\s\S]*?)<\/span>/i.exec(h3Inner);
  const citation = span ? stripTags(span[1]).replace(/\s+/g, ' ').trim() : '';
  const title = stripTags(h3Inner.replace(/<span[\s\S]*?<\/span>/gi, '')).replace(/\s+/g, ' ').trim();
  return { title, citation };
}

/**
 * Reads one CBCP reading page. Returns `{ seasonInfo, readings }`, `readings` being `{ readingType, citation, congregationResponse, rawText }`
 * in page order, using the Lectionary's reading types (the Alleluia is a Gospel Acclamation). Throws when the page has no readings, so a page
 * that changed shape is reported instead of saving nothing quietly.
 */
export function parseCbcpDay(html) {
  const page = String(html ?? '').replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');

  // The day's name sits in the paragraph after the printed date.
  const named = /<p>\s*(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s*\d{4}\s*<\/p>\s*(?:<\/div>\s*)*(?:<div[^>]*>\s*)*(?:<div[^>]*>\s*)*<p>([\s\S]*?)<\/p>/i.exec(page);
  const seasonInfo = named ? stripTags(named[1]).replace(/\s+/g, ' ').trim() : '';

  const readings = [];
  const parts = page.split(/<h3[^>]*>/i).slice(1);
  for (const part of parts) {
    const close = part.search(/<\/h3>/i);
    if (close < 0) continue;
    const { title, citation } = headingOf(part.slice(0, close));
    const readingType = HEADINGS.find(([pattern]) => pattern.test(title))?.[1];
    if (!readingType) continue;
    // The body runs to the end of the column's text block.
    let body = part.slice(close + 5);
    const end = body.search(/<\/div>/i);
    if (end >= 0) body = body.slice(0, end);

    const paragraphs = [...body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => m[1]);
    let response = '';
    const blocks = [];
    for (const p of paragraphs) {
      const refrain = refrainOf(p);
      if (refrain !== null) {
        if (!response) response = refrain;
        // The psalm keeps its refrains between the stanzas, as it is sung. The Alleluia keeps its own too.
        blocks.push(`R. ${refrain}`);
      } else {
        const text = paragraphText(p);
        if (text) blocks.push(text);
      }
    }
    if (blocks.length === 0) continue;
    readings.push({
      readingType,
      citation,
      congregationResponse: readingType === 'Responsorial Psalm' ? response : '',
      rawText: blocks.join('\n\n'),
    });
  }
  if (readings.length === 0) throw new Error('No readings were found on the CBCP page for that date.');
  return { seasonInfo, readings };
}

/**
 * Which of the day's parsed readings to save, given the Lectionary's `day` (as the lectionary service's getDay returns it). Slots that
 * already have text are kept unless `overwrite`; a psalm with only a reference or a response counts as empty. Returns the readings to save.
 */
export function readingsToSave(parsed, day, { overwrite = false } = {}) {
  if (overwrite) return parsed.readings;
  const filled = new Set(
    (day?.readings ?? []).filter((r) => String(r.rawText ?? '').trim()).map((r) => r.readingType),
  );
  return parsed.readings.filter((r) => !filled.has(r.readingType));
}

/** The dates "Sync CBCP" fetches: `from` and the `days - 1` days after it, as YYYY-MM-DD. Empty for a bad date. */
export function cbcpSyncDates(from, days = 7) {
  if (!cbcpDayUrl(from)) return [];
  const [y, m, d] = from.split('-').map(Number);
  const count = Math.max(1, Math.min(31, Math.floor(Number(days) || 1)));
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10));
}

/**
 * What an automatic sync (`ensureCbcp`) means for the screen: `changed` when any day saved a reading (so the Lectionary and the planner read
 * again), and `badge` for the first day (the one on screen): live, cached, or fallback when it could not be had.
 */
export function cbcpAutoOutcome(results) {
  const list = Array.isArray(results) ? results : [];
  const first = list[0];
  return {
    changed: list.some((r) => r?.ok && r.saved?.length > 0),
    badge: first?.ok ? cbcpSourceBadge({ fromCache: first.fromCache }) : cbcpSourceBadge({ failed: true }),
  };
}

/** The badge beside Sync CBCP: where the readings on screen came from. `outcome` is a fetch result, or `{ failed: true }` for no network and no cache. */
export function cbcpSourceBadge(outcome) {
  if (!outcome) return null;
  if (outcome.failed) return 'fallback';
  return outcome.fromCache ? 'cached' : 'live';
}
