// What the Musicians View reads from the laptop's database: songs, the loaded plan and lineup, and the setlists of the coming days. It only reads,
// through the services the app already has. A song that is gone, or a read that fails, comes back as null, so the live screen is never held up.

/** How long a plan, a lineup or the setlists are kept before they are read again. Songs are kept until one is saved. */
const KEEP_MS = 3000;
/** Setlists dated up to this many days ahead are offered, so a practice during the week can open Sunday's. */
const DAYS_AHEAD = 7;
const MAX_SETLISTS = 5;

const isoDay = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function createMusicianLibrary({ lyrics, plans, praise, now = Date.now }) {
  const songs = new Map();
  const reads = new Map();
  let revision = 0;

  const safely = (read) => {
    try {
      return read() ?? null;
    } catch {
      return null;
    }
  };
  /** The answer to `read`, asked again once it is KEEP_MS old. */
  const kept = (key, read) => {
    const had = reads.get(key);
    if (had && now() - had.at < KEEP_MS) return had.value;
    const value = safely(read);
    reads.set(key, { at: now(), value });
    return value;
  };

  return {
    /** A song with its stanzas as Song Lyrics holds them, or null. */
    song(id) {
      if (songs.has(id)) return songs.get(id);
      const found = safely(() => lyrics.getHymn(id));
      // Only a song that was found is kept: one that is missing now may be back on the next look.
      if (found) songs.set(id, found);
      return found;
    },
    plan: (id) => kept(`plan:${id}`, () => plans.getPlan(id)),
    session: (id) => kept(`session:${id}`, () => praise.getSession(id)),
    /** The setlists dated today to a week ahead, soonest first, with the one on air (`onAirId`) in front whatever its date. */
    setlists(onAirId = null) {
      const from = isoDay(now());
      const to = isoDay(now() + DAYS_AHEAD * 86_400_000);
      const all = kept('setlists', () => lyrics.listSetlists()) ?? [];
      const coming = all.filter((s) => s.id !== onAirId && s.date >= from && s.date <= to).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
      return [...all.filter((s) => s.id === onAirId), ...coming]
        .slice(0, MAX_SETLISTS)
        .map((s) => ({ id: s.id, name: s.name, date: s.date, entries: kept(`setlist:${s.id}`, () => lyrics.getSetlist(s.id)) ?? [] }));
    },
    /** A song was saved, deleted or brought back: every song is read again when it is next asked for. */
    changed() {
      songs.clear();
      reads.clear();
      revision += 1;
    },
    rev: () => revision,
  };
}
