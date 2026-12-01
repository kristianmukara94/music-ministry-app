// What the Bible screen decides before it draws: where the reader opens, which books the filter keeps, and how the Plan list is ordered.
// Pure, so it runs in the renderer and under node:test. Run with: node --test shared/bible-screen.test.js
import { resolveBookCode } from './bible-ref.js';
import { sortMassSchedules } from './mass-schedule.js';

/** The first open: Genesis 1. */
export const FIRST_PLACE = Object.freeze({ bookNumber: 1, chapter: 1 });

/** The chips that jump to often-read passages. `book` is a name resolveBookCode knows. */
export const QUICK_PASSAGES = Object.freeze([
  { label: 'Psalm 23', book: 'Psalm', chapter: 23 },
  { label: 'Matthew 5', book: 'Matthew', chapter: 5 },
  { label: 'John 3', book: 'John', chapter: 3 },
  { label: '1 Corinthians 13', book: '1 Corinthians', chapter: 13 },
]);

/** The last-viewed place as saved text, or Genesis 1 when nothing usable was saved. */
export function parsePlace(saved) {
  try {
    const { bookNumber, chapter } = JSON.parse(saved) ?? {};
    if (Number.isInteger(bookNumber) && bookNumber > 0 && Number.isInteger(chapter) && chapter > 0) return { bookNumber, chapter };
  } catch {
    /* not a saved place */
  }
  return { ...FIRST_PLACE };
}

const squash = (text) => String(text ?? '').normalize('NFD').replace(/[\p{M}.\s]/gu, '').toLowerCase();

/** The books whose name or abbreviation matches `query`. A blank query keeps every book. */
export function filterBooks(books, query) {
  const wanted = squash(query);
  if (!wanted) return books;
  const code = resolveBookCode(query);
  return books.filter((b) => b.code === code || squash(b.name).includes(wanted) || squash(b.code).startsWith(wanted));
}

/** The book list: a typed filter searches both Testaments, and without one the open Testament tab chooses. */
export const listedBooks = (books, query, testament) =>
  squash(query) ? filterBooks(books, query) : books.filter((b) => b.testament === testament);

/** The Plan list by date, earliest first, the day's Holy Masses in the order they are celebrated. */
export const plansByDate = (plans) => sortMassSchedules(plans, 'asc');

/**
 * The plan to add to until one is picked: the plan loaded in the queue when its date is today or later, else the nearest upcoming plan,
 * else the most recent past one. `sorted` is from plansByDate. Null with no plan.
 */
export function defaultPlanId(sorted, today, activeId = null) {
  const upcoming = sorted.filter((p) => p.liturgicalDate >= today);
  return (upcoming.find((p) => p.id === activeId) ?? upcoming[0] ?? sorted[sorted.length - 1])?.id ?? null;
}
