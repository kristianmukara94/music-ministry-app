// Create a plan for Praise & Worship: a session's optional time and language, its name presets, and which earlier session a new one may
// copy its lineup from. Pure. Run with: node --test shared/pw-session.test.js
import { normalizeMassLanguage, normalizeMassTime, planLanguageForSchedule } from './mass-schedule.js';

/** One-tap afternoon and evening times. Any other time can still be typed. */
export const PW_TIME_PRESETS = Object.freeze(['3:00 PM', '6:00 PM', '7:00 PM', '7:30 PM']);

/** The language pills, in the order shown. Stored by these names, as Holy Mass schedules are. */
export const PW_LANGUAGES = Object.freeze(['English', 'Tagalog', 'Cebuano']);

/** The name presets under Plan name. Their words are `pwPreset_<id>` in planner-i18n.js; the first is the default. */
export const PW_NAME_PRESETS = Object.freeze(['praise', 'prayer', 'youth', 'holyHour']);

/** A session's time and language in the shape the schedule helpers take (scheduleLabel, compareMassSchedules). */
export const sessionSchedule = (session) => ({
  id: session?.id,
  massTime: normalizeMassTime(session?.sessionTime),
  massLanguage: normalizeMassLanguage(session?.sessionLanguage),
});

/** The song-library language (EN, TL, CEB) a session's Library opens filtered to, or '' for every language. */
export const songLanguageOfSession = (session) => planLanguageForSchedule(session?.sessionLanguage) ?? '';

/**
 * The sessions a new one on `iso` may copy its lineup from: those dated on or before that day that have any cards, latest first, the newest
 * made first when two share a date. Sessions planned for later days are not "previous".
 */
export function previousPwSessions(sessions, iso) {
  return (sessions ?? [])
    .filter((s) => s.liturgicalDate <= iso && s.segmentCount > 0)
    .sort((a, b) => String(b.liturgicalDate).localeCompare(String(a.liturgicalDate)) || b.id - a.id);
}

/** The one offered first, or null. */
export const previousPwSession = (sessions, iso) => previousPwSessions(sessions, iso)[0] ?? null;

/** A session's name as shown where its lineup is copied from: without the " (Copy)" tags Duplicate adds. The saved name is unchanged. */
export const withoutCopySuffix = (name) => String(name ?? '').replace(/(\s*\(copy\))+\s*$/i, '').trim() || String(name ?? '');

/** Whether the plan name is the preset's name, whatever its capitals and outer spaces. */
export const matchesPresetName = (name, preset) => String(name ?? '').trim().toLowerCase() === String(preset).trim().toLowerCase();
