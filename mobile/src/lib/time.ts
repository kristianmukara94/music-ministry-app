// How the Sync hub and its log say when something happened: "Just now", "5 min ago", "Today 10:42", "06 Dec 10:42".
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');
const isSameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "12:41 PM" today, "06 Dec" before: the Sync hub's last-sync time (screen 07). */
export function lastSyncLabel(iso: string | null | undefined, now: Date = new Date()): string {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return 'Never';
  if (!isSameDay(at, now)) return `${pad(at.getDate())} ${MONTHS[at.getMonth()]}`;
  return `${at.getHours() % 12 || 12}:${pad(at.getMinutes())} ${at.getHours() < 12 ? 'AM' : 'PM'}`;
}

/** "12:41" today, "06 Dec" before: the time column of the sync log, and the version of a plan (its save time; the server keeps no number). */
export function stampOf(iso: string | null | undefined, now: Date = new Date()): string {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return '';
  return isSameDay(at, now) ? `${pad(at.getHours())}:${pad(at.getMinutes())}` : `${pad(at.getDate())} ${MONTHS[at.getMonth()]}`;
}

export function whenLabel(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return 'Never';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return 'Never';
  const seconds = Math.round((now.getTime() - at.getTime()) / 1000);
  if (seconds < 60 && seconds > -60) return 'Just now';
  if (seconds > 0 && seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  const clock = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  return isSameDay(at, now) ? `Today ${clock}` : `${pad(at.getDate())} ${MONTHS[at.getMonth()]} ${clock}`;
}
