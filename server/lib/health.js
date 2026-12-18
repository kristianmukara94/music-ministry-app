// GET /api/health: tells the sign-in page that the planner's API answers, and which desktop app release it is built for, so the page
// never shows a version number typed into its HTML. It needs no session and never touches the database: it runs on every visit to the
// sign-in page, and a database hiccup should not paint the page as broken before anyone has typed anything.
//
// The version is, first match wins:
//   1. DESKTOP_LATEST_VERSION in the environment, for when the published GitHub release is behind package.json (a release is left
//      as a draft until it is published by hand);
//   2. the version in the repository's package.json, which the release workflow bumps with every desktop release;
//   3. none: the page then says only that sync is ready.
import { readFileSync } from 'node:fs';

const VERSION = /^\d+\.\d+\.\d+$/;

/** The version in package.json, or null. The URL form keeps the file in Vercel's function bundle. */
function packageVersion() {
  try {
    const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    return typeof version === 'string' && VERSION.test(version) ? version : null;
  } catch {
    return null;
  }
}

export function createHealthApi({ env = process.env, readVersion = packageVersion } = {}) {
  const health = async (event) => {
    if (event.httpMethod !== 'GET' && event.httpMethod !== 'HEAD') {
      return { statusCode: 405, headers: { 'Content-Type': 'application/json', Allow: 'GET, HEAD' }, body: JSON.stringify({ error: 'Use GET.' }) };
    }
    const override = typeof env.DESKTOP_LATEST_VERSION === 'string' ? env.DESKTOP_LATEST_VERSION.trim().replace(/^v/i, '') : '';
    const pinned = VERSION.test(override) ? override : null;
    const version = pinned ?? readVersion();
    // publishedVersion is set only when the environment pins it, because only then is it known to be the published GitHub release that
    // the page's "Download" link (releases/latest) delivers. package.json can be ahead of it while a release waits as a draft.
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: JSON.stringify({ ok: true, desktopVersion: version ?? null, publishedVersion: pinned }),
    };
  };
  return { health };
}
