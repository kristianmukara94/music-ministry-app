// Planner shortcuts: which days still need a Holy Mass, Simbang Gabi and vigil days, a calendar badge's label, and duplicate plans.
// Pure. Run with: node --test shared/planner-prep.test.js
import { calendarDayOf, isoOfDate, monthGrid, requiredSlotsFor } from './liturgical-calendar.js';
import { canonicalMassTime, normalizeMassLanguage, normalizeMassTime, parseMassTime, planLanguageForSchedule, scheduleLanguageCode } from './mass-schedule.js';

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

const PRESETS = {
  weekday: ['6:00 AM', '7:30 AM', '12:15 PM', '6:00 PM'],
  saturday: ['6:00 AM', '8:00 AM', '5:00 PM', '6:00 PM'],
  sunday: ['6:00 AM', '8:00 AM', '9:30 AM', '5:00 PM', '6:30 PM'],
  simbang: ['4:30 AM', '5:00 AM', '5:30 AM', '6:00 PM', '8:00 PM'],
};

/** Whether a date is in Simbang Gabi's planning window: December 15 (the first anticipated evening) to 24. */
export function isSimbangGabiWindow(iso) {
  const md = String(iso).slice(5);
  return md >= '12-15' && md <= '12-24';
}

const EVENING = 17 * 60;

/**
 * The novena day a Holy Mass in the window is planned as: December 15 is Day 1, anticipated; December 16 to 24 are Days 1 to 9. From
 * 5:00 PM on December 16 to 23 it is the next day's, anticipated (December 24's evening is Christmas). Else null.
 */
export function simbangNovenaOf(iso, massTime = '') {
  if (!isSimbangGabiWindow(iso)) return null;
  const day = simbangGabiDay(iso);
  if (day === null) return { day: 1, anticipated: true };
  const evening = day < 9 && (parseMassTime(massTime) ?? 0) >= EVENING;
  return evening ? { day: day + 1, anticipated: true } : { day, anticipated: false };
}

/**
 * Whether a Misa de Gallo at this time takes the next day's readings: from 5:00 PM on December 15 to 23. December 24's evening is
 * Christmas, which + Vigil Holy Mass makes.
 */
export function simbangTakesNextDay(iso, massTime = '') {
  return isSimbangGabiWindow(iso) && String(iso).slice(5) !== '12-24' && (parseMassTime(massTime) ?? 0) >= EVENING;
}

const kindOfDay = (iso) => {
  if (isSimbangGabiWindow(iso)) return 'simbang';
  const day = new Date(`${iso}T12:00:00`).getDay();
  return day === 0 ? 'sunday' : day === 6 ? 'saturday' : 'weekday';
};

/** The one-tap Holy Mass times offered for a date. Simbang Gabi's window comes ahead of the weekday. */
export const timePresetsFor = (iso) => PRESETS[kindOfDay(iso)];

// The Holy Mass time field's example, picked from each day's one-tap times.
const EXAMPLES = {
  weekday: '6:00 AM, 12:15 PM, 6:00 PM',
  saturday: '6:00 AM, 8:00 AM, 5:00 PM',
  sunday: '6:00 AM, 8:00 AM, 9:30 AM',
  simbang: '4:30 AM, 5:30 AM, 6:00 PM',
};
export const timeExampleFor = (iso) => EXAMPLES[kindOfDay(iso)];

const MAX_PLAN_NAME = 120;
const SEPARATOR = ' · ';

/** Whether a plan name carries the tag ("Simbang Gabi · Day 3"). */
export const hasPlanTag = (name, tag) => String(name).includes(tag);

/** Adds the tag after the plan's name, or takes it off. The name is shortened so the tag always fits. */
export function togglePlanTag(name, tag) {
  const text = String(name);
  if (hasPlanTag(text, tag)) return text.replace(text.includes(SEPARATOR + tag) ? SEPARATOR + tag : tag, '').replace(/^ · /, '').trim();
  const base = text.trim().slice(0, MAX_PLAN_NAME - tag.length - SEPARATOR.length).trim();
  return base ? `${base}${SEPARATOR}${tag}` : tag;
}

/**
 * The untimed Holy Mass of the day with the same title and schedule language as the untimed one being made, or null. Timed ones are
 * findTimeConflict's (shared/mass-schedule.js), which refuses them.
 */
export function findUntimedTwin(dayPlans, { name, massTime, massLanguage }) {
  if (normalizeMassTime(massTime) || !squashed(name)) return null;
  const language = normalizeMassLanguage(massLanguage).toLowerCase();
  return (
    (dayPlans ?? []).find(
      (p) => !normalizeMassTime(p.massTime) && squashed(p.name) === squashed(name) && normalizeMassLanguage(p.massLanguage).toLowerCase() === language,
    ) ?? null
  );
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
 * The date whose Lectionary readings a plan takes. A plan made with the next day's readings (a vigil, or an evening Misa de Gallo) is
 * recognised by its own items: on a vigil day or from December 15 to 23, one that points at the next day's Lectionary makes every refill
 * use the next day. Any other plan takes its own date.
 */
export function readingsDateOf(liturgicalDate, items) {
  if (vigilOf(liturgicalDate) === null && !isSimbangGabiWindow(liturgicalDate)) return liturgicalDate;
  const next = nextDayOf(liturgicalDate);
  const anticipated = (items ?? []).some((i) => i.module === 'lectionary' && String(i.sourceId).startsWith(`${next}|`));
  return anticipated ? next : liturgicalDate;
}

/**
 * The date whose required parts a plan is counted against. A plan list has no items, so a vigil day's plan with a Second Reading is taken
 * to be the anticipated Holy Mass and needs the next day's parts (Gloria, Creed). A Sunday evening Misa de Gallo is the reverse: it holds
 * Monday's readings, so a tagged one (`plan`: its name and time) with a Gospel and no Second Reading is counted against Monday.
 */
export function requiredDateOf(liturgicalDate, filledSlots, plan) {
  const filled = filledSlots ?? [];
  const second = filled.includes('second-reading');
  if (vigilOf(liturgicalDate) !== null && second) return nextDayOf(liturgicalDate);
  const weekdayAhead =
    isSunday(liturgicalDate) && !second && filled.includes('gospel') && simbangTakesNextDay(liturgicalDate, plan?.massTime) && hasPlanTag(plan?.name, 'Simbang Gabi · ');
  return weekdayAhead ? nextDayOf(liturgicalDate) : liturgicalDate;
}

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

// The sung parts of the Ordinary of the Holy Mass. Readings, the psalm, the acclamation and the processional hymns belong to their own day.
const ORDINARY_SLOTS = ['kyrie', 'gloria', 'sanctus', 'memorial-acclamation', 'great-amen', 'lords-prayer', 'agnus-dei'];

/**
 * The slots a new Holy Mass may take from last Sunday's. `readingsDate` is the day it celebrates: the Gloria is left out when that day has
 * none (Advent, Lent), unless `gloria` says it is sung anyway (Simbang Gabi).
 */
export function reusableSlots(readingsDate, gloria = false) {
  const sung = gloria || requiredSlotsFor(readingsDate).includes('gloria');
  return ORDINARY_SLOTS.filter((slot) => slot !== 'gloria' || sung);
}

/**
 * The Holy Mass of the Sunday seven days before `iso` whose responses a new one may reuse, or null: same schedule language (by plan language
 * when either has none; `fallback` is the new plan's then) with at least one of `slots` filled. The same time wins, then the fullest, then
 * the newest. Only a Sunday has one.
 */
export function lastSundayPlan(plans, iso, { massTime, massLanguage } = {}, fallback = 'EN', slots = ORDINARY_SLOTS) {
  if (!isSunday(iso)) return null;
  const before = new Date(`${iso}T12:00:00`);
  before.setDate(before.getDate() - 7);
  const date = isoOfDate(before);
  const name = normalizeMassLanguage(massLanguage).toLowerCase();
  const code = name ? planLanguageForSchedule(massLanguage) : fallback;
  const speaks = (plan) => {
    const own = normalizeMassLanguage(plan.massLanguage).toLowerCase();
    if (name && own) return name === own;
    return code != null && code === (own ? planLanguageForSchedule(plan.massLanguage) : plan.language);
  };
  const time = canonicalMassTime(massTime);
  const filled = (plan) => slots.filter((slot) => (plan.filledSlots ?? []).includes(slot)).length;
  const sameTime = (plan) => Number(time !== '' && canonicalMassTime(plan.massTime) === time);
  return (
    (plans ?? [])
      .filter((plan) => plan.liturgicalDate === date && filled(plan) > 0 && speaks(plan))
      .sort((a, b) => sameTime(b) - sameTime(a) || filled(b) - filled(a) || b.id - a.id)[0] ?? null
  );
}
