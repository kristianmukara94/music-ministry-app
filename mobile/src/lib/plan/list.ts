// The Plans and Sessions lists: which plans show, in what order, under which season chip, and how dates read.
import { seasonOf, type Season } from '@apccmma/web/liturgical-season.js';
import type { ServerPlan } from '../api/types';
import { stampOf } from '../time';

export type SeasonChip = 'all' | 'advent' | 'christmas' | 'ordinary' | 'lent' | 'easter';

/** Season chips in the order of the liturgical year. Holy Week sits under Lent and Pentecost under Easter, so the row stays short. */
export const SEASON_CHIPS: readonly { id: SeasonChip; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'advent', label: 'Advent' },
  { id: 'christmas', label: 'Christmas' },
  { id: 'ordinary', label: 'Ordinary' },
  { id: 'lent', label: 'Lent' },
  { id: 'easter', label: 'Easter' },
];

const CHIP_OF_SEASON: Record<Season, SeasonChip> = {
  advent: 'advent',
  christmas: 'christmas',
  'ordinary-time': 'ordinary',
  lent: 'lent',
  'holy-week': 'lent',
  easter: 'easter',
  pentecost: 'easter',
};

/** A plan date (YYYY-MM-DD) as a local Date at noon, so no time zone moves it to another day. */
export function dateOfIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12);
}

/** The season chip a plan's date falls under (web/js/liturgical-season.js seasonOf). */
export const seasonChipOf = (isoDate: string): SeasonChip => CHIP_OF_SEASON[seasonOf(dateOfIso(isoDate))];

/** The season chips to show, with how many plans each holds: All, then only the seasons some plan falls in. */
export function seasonChipsFor(plans: readonly Pick<ServerPlan, 'date'>[]): { id: SeasonChip; label: string; count: number }[] {
  const counts = new Map<SeasonChip, number>([['all', plans.length]]);
  for (const plan of plans) {
    const chip = seasonChipOf(plan.date);
    counts.set(chip, (counts.get(chip) ?? 0) + 1);
  }
  return SEASON_CHIPS.map((chip) => ({ ...chip, count: counts.get(chip.id) ?? 0 })).filter((chip) => chip.id === 'all' || chip.count > 0);
}

/** Holy Mass plans (and plans with no kind, which open as Holy Mass) for Plans; Praise & Worship ones for Sessions. */
export const isMassPlan = (plan: Pick<ServerPlan, 'kind'>): boolean => plan.kind !== 'pw';

/** Upcoming first (soonest first), then past ones (most recent first), so the next service is always at the top. */
export function orderPlans<T extends Pick<ServerPlan, 'date' | 'name' | 'id'>>(plans: readonly T[], today: string): T[] {
  const upcoming = plans.filter((p) => p.date >= today).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const past = plans.filter((p) => p.date < today).sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  return [...upcoming, ...past];
}

export interface PlanSection<T> {
  id: 'upcoming' | 'past';
  title: string;
  data: T[];
}

/** The Plans list under its two headers, in orderPlans' order: Upcoming (today or later) and Past. An empty group has no header. */
export function planSections<T extends Pick<ServerPlan, 'date' | 'name' | 'id'>>(plans: readonly T[], today: string): PlanSection<T>[] {
  const ordered = orderPlans(plans, today);
  const sections: PlanSection<T>[] = [
    { id: 'upcoming', title: 'Upcoming', data: ordered.filter((p) => p.date >= today) },
    { id: 'past', title: 'Past', data: ordered.filter((p) => p.date < today) },
  ];
  return sections.filter((s) => s.data.length > 0);
}

export function filterBySeason<T extends Pick<ServerPlan, 'date'>>(plans: readonly T[], chip: SeasonChip): T[] {
  return chip === 'all' ? [...plans] : plans.filter((p) => seasonChipOf(p.date) === chip);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "25 Dec": the card's date. Fixed English month names, as the web planner uses. */
export function shortDate(isoDate: string): string {
  const [, m, d] = isoDate.split('-').map(Number);
  return `${String(d ?? 1).padStart(2, '0')} ${MONTHS[(m ?? 1) - 1] ?? ''}`;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const weekdayOf = (isoDate: string): string => WEEKDAYS[dateOfIso(isoDate).getDay()] ?? '';

/** "Fri · 25 Dec": the Plans card's date. */
export const weekdayDate = (isoDate: string): string => `${weekdayOf(isoDate).slice(0, 3)} · ${shortDate(isoDate)}`;

/** "Friday, 25 December 2026": the date as VoiceOver and TalkBack say it. */
export function spokenDate(isoDate: string): string {
  const date = dateOfIso(isoDate);
  return `${weekdayOf(isoDate)}, ${date.getDate()} ${FULL_MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/** "Today", "Tomorrow" or "In 3 days" for a date from today on; '' for one that has passed. */
export function relativeDay(isoDate: string, today: string): string {
  // Whole days between two noons: rounding takes out the hour a clock change adds or removes.
  const days = Math.round((dateOfIso(isoDate).getTime() - dateOfIso(today).getTime()) / 86_400_000);
  if (days < 0) return '';
  return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
}

/** "12/03": the session card's numeric date (month/day). */
export function numericDate(isoDate: string): string {
  const [, m, d] = isoDate.split('-');
  return `${m}/${d}`;
}

/**
 * The builder's version line: when the server last saved the plan ("Saved 10:42" today, "Saved 06 Dec" before), or that it has never reached
 * the server. The server keeps a save time, not a version number, so this stands in for the design's "v12" pill.
 */
export function savedAtLabel(updatedAt: string, now: Date = new Date()): string {
  if (!updatedAt) return 'Not on the website yet';
  return `Saved ${stampOf(updatedAt, now)}`.trim();
}

/** "25 Dec · Nativity": the builder's title. */
export const builderTitle = (plan: Pick<ServerPlan, 'date' | 'name'>): string => `${shortDate(plan.date)} · ${plan.name}`;
