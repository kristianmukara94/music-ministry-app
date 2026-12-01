// Reads the file formats a parish's own NABRE copy may come in and turns each into the pack shape validateBiblePack takes:
// `{ translation?, books?, verses: [[book, chapter, verse, text], ...] }`. Accepted:
//   - that shape itself (the same rows as resources/bible/*.json);
//   - `{ translation, books: [{ name, chapters: [[verse text, ...], ...] }] }`, where chapters[0] is chapter 1 and verses[0] is verse 1;
//   - Zefania XML (<XMLBIBLE><BIBLEBOOK bname><CHAPTER cnumber><VERS vnumber>);
//   - OSIS XML (<verse osisID="Wis.3.1">text</verse>, or milestone <verse sID/eID> pairs).
// Pure, so it can be tested. Books are matched to the 73-book canon by name, so a pack may say Wisdom or "Wisdom of Solomon" alike.

import { CATHOLIC_CANON } from './bible-translations.js';

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

const ALIASES = {
  22: ['songofsolomon', 'canticleofcanticles', 'songofsongs', 'sng', 'song'],
  21: ['qoheleth', 'ecclesiastes', 'eccl'],
  19: ['psalm', 'psalms', 'ps'],
  67: ['tobit', 'tob'],
  68: ['judith', 'jdt'],
  69: ['wisdom', 'wisdomofsolomon', 'wis'],
  70: ['sirach', 'ecclesiasticus', 'wisdomofsirach', 'sir'],
  71: ['baruch', 'bar'],
  72: ['1maccabees', '1macc', '1ma'],
  73: ['2maccabees', '2macc', '2ma'],
  44: ['acts', 'actsoftheapostles'],
  26: ['ezekiel', 'ezek', 'ezk'],
  66: ['revelation', 'revelations', 'apocalypse', 'rev'],
};
const OSIS = {
  Gen: 1, Exod: 2, Lev: 3, Num: 4, Deut: 5, Josh: 6, Judg: 7, Ruth: 8, '1Sam': 9, '2Sam': 10, '1Kgs': 11, '2Kgs': 12, '1Chr': 13, '2Chr': 14,
  Ezra: 15, Neh: 16, Esth: 17, Job: 18, Ps: 19, Prov: 20, Eccl: 21, Song: 22, Isa: 23, Jer: 24, Lam: 25, Ezek: 26, Dan: 27, Hos: 28,
  Joel: 29, Amos: 30, Obad: 31, Jonah: 32, Mic: 33, Nah: 34, Hab: 35, Zeph: 36, Hag: 37, Zech: 38, Mal: 39, Matt: 40, Mark: 41, Luke: 42,
  John: 43, Acts: 44, Rom: 45, '1Cor': 46, '2Cor': 47, Gal: 48, Eph: 49, Phil: 50, '1Thess': 52, Col: 51, '2Thess': 53, '1Tim': 54,
  '2Tim': 55, Titus: 56, Phlm: 57, Heb: 58, Jas: 59, '1Pet': 60, '2Pet': 61, '1John': 62, '2John': 63, '3John': 64, Jude: 65, Rev: 66,
  Tob: 67, Jdt: 68, Wis: 69, Sir: 70, Bar: 71, '1Macc': 72, '2Macc': 73,
};

const byName = new Map();
for (const b of CATHOLIC_CANON) {
  byName.set(norm(b.name), b.number);
  byName.set(norm(b.code), b.number);
}
for (const [num, names] of Object.entries(ALIASES)) for (const n of names) byName.set(norm(n), Number(num));

/** The canon book number for a name or code ("Wisdom", "Wis", "Wisdom of Solomon", "1 Macc"), or null. */
export function bookNumberByName(name) {
  return byName.get(norm(name)) ?? null;
}

const fail = (message) => {
  throw new Error(message);
};
const notCanon = (label) => fail(`The pack lists a book that is not in the 73-book Catholic canon: ${JSON.stringify(label)}`);

function fromBooksJson(data) {
  const verses = [];
  for (const [i, b] of data.books.entries()) {
    const number = Number.isInteger(b?.number) ? b.number : bookNumberByName(b?.name ?? b?.code);
    if (!number) notCanon(b?.name ?? b?.code ?? `#${i + 1}`);
    (b.chapters ?? []).forEach((chapter, ci) => {
      if (!Array.isArray(chapter)) return;
      chapter.forEach((text, vi) => {
        if (typeof text === 'string' && text.trim()) verses.push([number, ci + 1, vi + 1, text]);
      });
    });
  }
  return { translation: data.translation, verses };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
const plain = (s) => decode(s.replace(/<(note|title|rdg)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const attr = (tag, name) => new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1];

function fromZefania(xml) {
  const verses = [];
  const bookRe = /<BIBLEBOOK\b([^>]*)>([\s\S]*?)<\/BIBLEBOOK>/gi;
  let bm;
  while ((bm = bookRe.exec(xml))) {
    const label = attr(bm[1], 'bname') ?? attr(bm[1], 'bsname');
    const number = bookNumberByName(label);
    if (!number) notCanon(label ?? attr(bm[1], 'bnumber'));
    const chapRe = /<CHAPTER\b([^>]*)>([\s\S]*?)<\/CHAPTER>/gi;
    let cm;
    while ((cm = chapRe.exec(bm[2]))) {
      const chapter = Number(attr(cm[1], 'cnumber'));
      const versRe = /<VERS\b([^>]*)>([\s\S]*?)<\/VERS>/gi;
      let vm;
      while ((vm = versRe.exec(cm[2]))) {
        const text = plain(vm[2]);
        if (text) verses.push([number, chapter, Number(attr(vm[1], 'vnumber')), text]);
      }
    }
  }
  return { verses };
}

function fromOsis(xml) {
  const verses = [];
  const add = (osisId, raw) => {
    const [book, chapter, verse] = String(osisId).split(/[.!]/);
    const number = OSIS[book] ?? bookNumberByName(book);
    if (!number) notCanon(book);
    const text = plain(raw);
    if (text) verses.push([number, Number(chapter), Number(verse), text]);
  };
  let m;
  // Containers: <verse osisID="Wis.3.1">text</verse>.
  const wrapped = /<verse\b([^>]*?)(?<!\/)>([\s\S]*?)<\/verse>/gi;
  while ((m = wrapped.exec(xml))) {
    const id = attr(m[1], 'osisID');
    if (id) add(id.split(/\s+/)[0], m[2]);
  }
  if (verses.length) return { verses };
  // Milestones: <verse sID="Wis.3.1"/> text <verse eID="Wis.3.1"/>.
  const mile = /<verse\b[^>]*\bsID\s*=\s*["']([^"']+)["'][^>]*\/>([\s\S]*?)<verse\b[^>]*\beID\s*=\s*["'][^"']+["'][^>]*\/>/gi;
  while ((m = mile.exec(xml))) add(m[1].split(/\s+/)[0], m[2]);
  return { verses };
}

/** Either JSON shape: rows (`verses`) pass through, `books[].chapters` is turned into rows. */
export function packFromObject(data) {
  if (data && typeof data === 'object' && !Array.isArray(data) && !Array.isArray(data.verses) && Array.isArray(data.books)) return fromBooksJson(data);
  return data;
}

/** The pack for a file's text: JSON (either shape) or Zefania/OSIS XML, ready for validateBiblePack. Anything else gets a plain message. */
export function packFromText(text) {
  const body = String(text ?? '').replace(/^﻿/, '').trim();
  if (body.startsWith('<')) {
    if (/<XMLBIBLE\b/i.test(body)) return fromZefania(body);
    if (/<osis(Text)?\b/i.test(body)) return fromOsis(body);
    fail('This XML file is not a Zefania or OSIS Bible. Choose a NABRE pack in JSON, Zefania or OSIS form.');
  }
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    fail('This file is not a Bible pack. Choose the nabre.json file.');
  }
  return packFromObject(data);
}
