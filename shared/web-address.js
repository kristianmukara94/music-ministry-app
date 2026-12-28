// Addresses in the Find Lyrics browser: what the operator types becomes a search or a web page, and only a public http or https page is ever
// opened. Pure: the main process checks every navigation with these rules (electron/web-lyrics.js), and the search bar uses them too.

/** The places Find Lyrics can search. `{q}` is where the words go. */
export const LYRIC_SOURCES = [
  { id: 'google', label: 'Google', home: 'https://www.google.com/', search: 'https://www.google.com/search?q={q}', extra: ' lyrics chords' },
  { id: 'genius', label: 'Genius', home: 'https://genius.com/', search: 'https://genius.com/search?q={q}', extra: '' },
  { id: 'ultimate-guitar', label: 'Ultimate Guitar', home: 'https://www.ultimate-guitar.com/', search: 'https://www.ultimate-guitar.com/search.php?search_type=title&value={q}', extra: '' },
];
export const DEFAULT_SOURCE = 'google';
export const MAX_ADDRESS = 2000;

const sourceOf = (id) => LYRIC_SOURCES.find((s) => s.id === id) ?? LYRIC_SOURCES[0];

/** The search page of a source for some words. Google is asked for lyrics and chords, unless the words already say so. */
export function searchUrl(query, sourceId = DEFAULT_SOURCE) {
  const source = sourceOf(sourceId);
  const words = String(query ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!words) return source.home;
  const extra = source.extra && !/\b(?:lyrics?|chords?|letra)\b/i.test(words) ? source.extra : '';
  return source.search.replace('{q}', encodeURIComponent(words + extra));
}

/** True for this computer or the church's own network, where the app's remote-control server and the router live. */
export function isLocalHost(hostname) {
  const host = String(hostname ?? '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || host === 'localhost' || /\.(?:localhost|local|lan|internal|home|home\.arpa)$/.test(host)) return true;
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || a >= 224;
  }
  if (host.includes(':')) return host === '::' || host === '::1' || /^(?:fc|fd|fe[89ab]|ff|::ffff:)/.test(host);
  // One word is a name on the local network, not a web address.
  return !host.includes('.');
}

/** True for an address Find Lyrics may open: http or https, on the public web, with no user name or password in it. */
export function isWebUrl(value) {
  let url;
  try {
    url = new URL(String(value ?? ''));
  } catch {
    return false;
  }
  return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password && !isLocalHost(url.hostname);
}

// Something that names a protocol: "file:///C:/", "javascript:alert(1)". "Psalm 23: The Lord" is not one, so it is searched for.
const PROTOCOL = /^\s*(?:[a-z][a-z0-9+.-]*:\/\/|(?:javascript|data|file|blob|about|vbscript|view-source|mailto|tel|chrome|devtools|filesystem|intent):)/i;
const BARE_DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}(?::\d{1,5})?(?:[/?#]\S*)?$/i;

/**
 * What the search bar's text opens: `{ url }` for a web address or a search, `{ error: 'blocked' }` for any other kind of address (a file on
 * this computer, a script), or `{ error: 'empty' }`.
 */
export function addressToUrl(input, sourceId = DEFAULT_SOURCE) {
  const text = String(input ?? '').trim().slice(0, MAX_ADDRESS);
  if (!text) return { error: 'empty' };
  if (/^https?:\/\//i.test(text)) return isWebUrl(text) ? { url: new URL(text).href } : { error: 'blocked' };
  if (PROTOCOL.test(text)) return { error: 'blocked' };
  if (BARE_DOMAIN.test(text)) {
    const url = `https://${text}`;
    return isWebUrl(url) ? { url: new URL(url).href } : { error: 'blocked' };
  }
  return { url: searchUrl(text, sourceId) };
}

/** Which source a page belongs to, for its extractor: 'genius', 'ultimate-guitar', or 'page' for any other. */
export function siteOf(value) {
  let host;
  try {
    host = new URL(String(value ?? '')).hostname.toLowerCase();
  } catch {
    return 'page';
  }
  if (host === 'genius.com' || host.endsWith('.genius.com')) return 'genius';
  if (host === 'ultimate-guitar.com' || host.endsWith('.ultimate-guitar.com')) return 'ultimate-guitar';
  return 'page';
}

/** True for a page of search results (or a site's front page), where there is no song to import yet. */
export function isSearchPage(value) {
  let url;
  try {
    url = new URL(String(value ?? ''));
  } catch {
    return true;
  }
  if (/(?:^|\.)google\.[a-z.]+$/.test(url.hostname) || /(?:^|\.)(?:bing|duckduckgo)\.com$/.test(url.hostname)) return true;
  return url.pathname === '/' || /^\/search(?:\.php)?\/?$/.test(url.pathname);
}
