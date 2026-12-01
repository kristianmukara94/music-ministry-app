import fs from 'node:fs';
import path from 'node:path';
import { MAX_PACK_BYTES, NABRE_ID, validateBiblePack } from '../shared/bible-translations.js';
import { packFromObject, packFromText } from '../shared/bible-pack-formats.js';

/** Where the imported pack is kept, so a restored database can read it again. */
export const NABRE_PACK_FILE = 'nabre.json';

/** Whether NABRE has verses in this database. */
export function hasNabre(db) {
  return Boolean(db.prepare('SELECT 1 FROM bible_verses WHERE translation_id = ? LIMIT 1').get(NABRE_ID));
}

/**
 * Writes a validated NABRE pack into the Bible tables, replacing any earlier import, in one transaction: either the whole pack lands with
 * its search index, or the database is left as it was. Returns what was imported.
 */
export function importNabrePack(db, data) {
  const pack = validateBiblePack(packFromObject(data));
  const t = pack.translation;
  db.transaction(() => {
    db.prepare('DELETE FROM bible_verses WHERE translation_id = ?').run(NABRE_ID);
    db.prepare('DELETE FROM bible_books WHERE translation_id = ?').run(NABRE_ID);
    db.prepare('DELETE FROM bible_translations WHERE id = ?').run(NABRE_ID);
    db.prepare('INSERT INTO bible_translations (id, name, language, license, attribution) VALUES (?, ?, ?, ?, ?)').run(
      t.id, t.name, t.language, t.license, t.attribution,
    );
    const insertBook = db.prepare('INSERT INTO bible_books (translation_id, book_number, code, name, testament) VALUES (?, ?, ?, ?, ?)');
    for (const b of pack.books) insertBook.run(NABRE_ID, b.number, b.code, b.name, b.testament);
    const insertVerse = db.prepare('INSERT INTO bible_verses (translation_id, book_number, chapter, verse, text) VALUES (?, ?, ?, ?, ?)');
    for (const [book, chapter, verse, text] of pack.verses) insertVerse.run(NABRE_ID, book, chapter, verse, text);
    // The index is external-content: rebuilt after the text changes, as the seed does.
    db.exec("INSERT INTO bible_verses_fts (bible_verses_fts) VALUES ('rebuild')");
  })();
  return { verses: pack.verses.length, books: pack.bookCount };
}

/** Reads a pack file and imports it. Throws a plain message the operator can act on. */
export function importNabrePackFile(db, filePath) {
  let size;
  try {
    size = fs.statSync(filePath).size;
  } catch {
    throw new Error('That file could not be read.');
  }
  if (size > MAX_PACK_BYTES) throw new Error('That file is too large to be a Bible pack.');
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch {
    throw new Error('That file could not be read.');
  }
  // JSON (rows or books/chapters), Zefania or OSIS XML: packFromText says plainly when it is none of them.
  return importNabrePack(db, packFromText(text));
}

/** Keeps a copy of an imported pack in `dir` (the app data folder). A failed copy never undoes the import. */
export function keepPackCopy(dir, filePath) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(filePath, path.join(dir, NABRE_PACK_FILE));
  } catch (err) {
    console.error('Could not keep a copy of the NABRE pack:', err);
  }
}

/**
 * At start-up: when NABRE has no verses (a restored or rebuilt database) but a kept copy of the pack exists, imports it again. Never
 * throws, and never replaces an existing import.
 */
export function restoreKeptPack(db, dir) {
  try {
    const file = path.join(dir, NABRE_PACK_FILE);
    if (hasNabre(db) || !fs.existsSync(file)) return false;
    importNabrePackFile(db, file);
    return true;
  } catch (err) {
    console.error('Could not restore the kept NABRE pack:', err);
    return false;
  }
}

/** Removes NABRE's text from the database (the translation stays listed, with its import banner). `dir` also drops the kept copy, so a restart does not bring it back. */
export function removeNabre(db, dir = null) {
  if (dir) {
    try {
      fs.rmSync(path.join(dir, NABRE_PACK_FILE), { force: true });
    } catch (err) {
      console.error('Could not delete the kept NABRE pack:', err);
    }
  }
  db.transaction(() => {
    db.prepare('DELETE FROM bible_verses WHERE translation_id = ?').run(NABRE_ID);
    db.prepare('DELETE FROM bible_books WHERE translation_id = ?').run(NABRE_ID);
    db.prepare('DELETE FROM bible_translations WHERE id = ?').run(NABRE_ID);
    db.exec("INSERT INTO bible_verses_fts (bible_verses_fts) VALUES ('rebuild')");
  })();
}
