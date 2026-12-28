import { SONG_KEYS } from '../../../shared/song-form.js';

/** The song's key. A key the list does not have (typed long ago, or from a file) stays on it. */
export function KeySelect({ value, onChange, none, label, title, className }: { value: string; onChange: (key: string) => void; none: string; label: string; title?: string; className: string }) {
  const keys = value && !SONG_KEYS.includes(value) ? [value, ...SONG_KEYS] : SONG_KEYS;
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} title={title} className={className}>
      <option value="">{none}</option>
      {keys.map((key) => (
        <option key={key} value={key}>
          {key}
        </option>
      ))}
    </select>
  );
}
