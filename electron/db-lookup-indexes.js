// Lookup indexes the main database gets after its migrations, on every open.
//
// They are not migrations: an index changes no table and no stored value, a database without them reads exactly the same, and an older
// version of the app opens a database that has them. So they need no schema version, and `CREATE INDEX IF NOT EXISTS` makes each one a no-op
// once it exists. A table or column that is not there (an older or trimmed database) skips that index instead of failing the open.
//
// Only lookups the app actually runs, and that SQLite would use an index for, are indexed. The plan lists sort by date, and the planner looks
// plans up by date. The song library's one list query filters with `(@language IS NULL OR h.language = @language)` and the like, which SQLite
// cannot answer from a language or category index (checked with EXPLAIN QUERY PLAN: it keeps scanning idx_hymns_title, which already gives
// the title order), so such an index would only slow every save. The Lectionary's date is already indexed by its
// UNIQUE (liturgical_date, reading_type) constraint.

/** In order. `columns` must all exist on `table` for the index to be made. */
export const LOOKUP_INDEXES = Object.freeze([
  // The Holy Mass plan list (ORDER BY liturgical_date DESC, id DESC) and the same-day lookup (WHERE liturgical_date = ?).
  { name: 'idx_mass_plans_date', table: 'mass_plans', columns: ['liturgical_date', 'id'] },
  // The Praise & Worship list, sorted the same way.
  { name: 'idx_pw_sessions_date', table: 'pw_sessions', columns: ['liturgical_date', 'id'] },
]);

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

/** The column names of `table`, or an empty set when there is no such table. `db` is better-sqlite3 in the app, node:sqlite in the tests. */
function columnsOf(db, table) {
  return new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
}

/**
 * Makes each index in `indexes` that is missing. Returns the names it made or found. A failure (a read-only or busy file) is logged and
 * skipped: the indexes only speed lookups up, so they never stop the database from opening.
 */
export function ensureLookupIndexes(db, indexes = LOOKUP_INDEXES, log = console) {
  const ready = [];
  for (const { name, table, columns } of indexes) {
    if (![name, table, ...columns].every((id) => IDENTIFIER.test(id))) continue;
    try {
      const have = columnsOf(db, table);
      if (!columns.every((c) => have.has(c))) continue;
      db.exec(`CREATE INDEX IF NOT EXISTS ${name} ON ${table} (${columns.join(', ')})`);
      ready.push(name);
    } catch (err) {
      log.warn?.(`[db] The lookup index ${name} was not made: ${err?.message ?? err}`);
    }
  }
  return ready;
}
