// Planner shortcuts: which days still need a Holy Mass, Simbang Gabi and vigil days, a calendar badge's label, and duplicate plans.
// Pure. Run with: node --test shared/planner-prep.test.js
import { calendarDayOf, monthGrid } from './liturgical-calendar.js';
import { canonicalMassTime, normalizeMassLanguage, normalizeMassTime, scheduleLanguageCode } from './mass-schedule.js';

const isSunday = (iso) => new Date(`${iso}T12:00:00`).getDay() === 0;

/** Whether a day is a Sunday or a solemnity, so a parish is expected to plan it. */
export const needsHolyMass = (iso) => isSunday(iso) || calendarDayOf(iso).rank === 'solemnity';

/** The month's Sundays and solemnities with no Holy Mass plan, earliest first. Days before `today` are left out. `month` is 0 for January. */
export function unplannedHolyDays(year, month, massPlans, today = '') {
  const planned = new Set(massPlans.map((p) => p.liturgicalDate));
  const prefix = `${year}-${String(month + 1).padStart(2, '0')}-`;
  return monthGrid(year, month)
    .flat()
    .filter((iso) => iso.startsWith(prefix) && iso >= today && !planned.has(iso) && needsHolyMass(iso));
}

/** Simbang Gabi's day, 1 (December 16) to 9 (December 24), or null. */
export function simbangGabiDay(iso) {
  const md = String(iso).slice(5);
  return md >= '12-16' && md <= '12-24' ? Number(md.slice(3)) - 15 : null;
}

/** The evening Holy Mass a day can also hold: 'christmas' on December 24, 'saturday' for Sunday's anticipated Holy Mass, else null. */
export function vigilOf(iso) {
  if (String(iso).slice(5) === '12-24') return 'christmas';
  // Holy Saturday's own plan already is the Easter Vigil.
  return new Date(`${iso}T12:00:00`).getDay() === 6 && calendarDayOf(iso).code !== 'vigil' ? 'saturday' : null;
}

/** The day after `iso`, as "YYYY-MM-DD". */
export function nextDayOf(iso) {
  const day = new Date(`${iso}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

/**
 * The date whose Lectionary readings a plan takes. A vigil plan made with the anticipated readings is recognised by its own items: on a
 * vigil day, one that points at the next day's Lectionary makes every refill use the next day. Any other plan takes its own date.
 */
export function readingsDateOf(liturgicalDate, items) {
  if (vigilOf(liturgicalDate) === null) return liturgicalDate;
  const next = nextDayOf(liturgicalDate);
  const anticipated = (items ?? []).some((i) => i.module === 'lectionary' && String(i.sourceId).startsWith(`${next}|`));
  return anticipated ? next : liturgicalDate;
}

/**
 * The date whose required parts a plan is counted against. A plan list has no items, so a vigil day's plan with a Second Reading is taken
 * to be the anticipated Holy Mass and needs the next day's parts (Gloria, Creed).
 */
export const requiredDateOf = (liturgicalDate, filledSlots) =>
  vigilOf(liturgicalDate) !== null && (filledSlots ?? []).includes('second-reading') ? nextDayOf(liturgicalDate) : liturgicalDate;

/**
 * A Holy Mass badge's label on a day cell; `dayPlans` are all the day's Holy Masses in the order they are celebrated. With a time:
 * "6:00 AM · CEB". Without one: `holyMass(code)` ("Holy Mass (EN)"), numbered by `holyMass(code, n)` when other untimed plans of the day
 * share its title. A day holding several differently titled plans with neither time nor schedule language names each by its title.
 */
export function massBadgeLabel(plan, dayPlans, holyMass) {
  const time = normalizeMassTime(plan.massTime);
  const own = scheduleLanguageCode(plan.massLanguage);
  const code = own || String(plan.language ?? '').toUpperCase();
  if (time) return [time, code].filter(Boolean).join(' · ');
  const twins = dayPlans.filter((p) => !normalizeMassTime(p.massTime) && squashed(p.name) === squashed(plan.name));
  if (twins.length > 1) return holyMass(code, twins.findIndex((p) => p.id === plan.id) + 1);
  if (!own && dayPlans.length > 1) return plan.name;
  return holyMass(code);
}

const squashed = (value) => String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
/** What makes two plans the same Holy Mass: date, name, time, schedule language and plan language. */
export const duplicateKey = (p) =>
  JSON.stringify([p.liturgicalDate, squashed(p.name), canonicalMassTime(p.massTime), normalizeMassLanguage(p.massLanguage).toLowerCase(), p.language ?? '']);
const itemsKey = (items) => JSON.stringify(items.map((i) => [i.block, i.slot ?? null, i.module, i.sourceId, i.display ?? null]));

/**
 * The plans that repeat another one: same duplicateKey, and either empty or holding the same items in the same order. `plans` carry their
 * `items`. The fullest plan of a group is kept (a protected one first among equals), and a protected plan (loaded in Go Live) is never listed.
 * Returns [{ plan, keep }].
 */
export function findDuplicatePlans(plans, protectedIds = []) {
  const held = new Set(protectedIds);
  const groups = new Map();
  for (const plan of plans) {
    const key = duplicateKey(plan);
    groups.set(key, [...(groups.get(key) ?? []), plan]);
  }
  const out = [];
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const ordered = [...group].sort((a, b) => b.items.length - a.items.length || Number(held.has(b.id)) - Number(held.has(a.id)) || a.id - b.id);
    const kept = [];
    for (const plan of ordered) {
      const keep = plan.items.length === 0 ? kept[0] : kept.find((k) => itemsKey(k.items) === itemsKey(plan.items));
      if (keep && !held.has(plan.id)) out.push({ plan, keep });
      else kept.push(plan);
    }
  }
  return out;
}
