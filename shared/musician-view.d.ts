/** One section of a song with its chords in the words, as `[G]Amazing`. */
export interface MusicianPart {
  label: string;
  text: string;
}

export interface MusicianSection extends MusicianPart {
  /** The place the live slide names, or null for an intro the congregation's slides leave out. */
  position: number | null;
}

/** A song as one row. `key` is blank when none is saved and the chords do not say. */
export interface MusicianSongRow {
  id: number;
  title: string;
  key: string;
  chords: boolean;
}

export interface MusicianListSong extends MusicianSongRow {
  /** Where it is sung: a Holy Mass part or a lineup card. Blank in a setlist. */
  part: string;
}

export interface MusicianList {
  id: string;
  kind: 'mass' | 'pw' | 'setlist';
  name: string;
  songs: MusicianListSong[];
}

/** The whole song, from `/api/musician/song/<id>`. */
export interface MusicianSong extends MusicianSongRow {
  composer: string;
  sections: MusicianSection[];
}

/** What the laptop sends the Musicians View at every change. */
export interface MusicianSnapshot {
  status: 'song' | 'other' | 'idle';
  /** The congregation's screen is blacked out. The band keeps its place. */
  dark: boolean;
  /** False while the projector is off, as at a practice. */
  onAir: boolean;
  song: (Omit<MusicianSongRow, 'id'> & { id: number | null }) | null;
  now: (MusicianPart & { position: number | null; part: number; parts: number }) | null;
  /** What the band plays just before the live slide, which the projector skips. */
  lead: MusicianPart[];
  /** What follows, up to and with the next section that is sung. */
  ahead: MusicianPart[];
  nextSong: MusicianSongRow | null;
  lists: MusicianList[];
  /** Goes up when a song is saved on the laptop. */
  rev: number;
}

export interface MusicianViewSettings {
  enabled: boolean;
  port: number;
  token: string | null;
}

export const MUSICIAN_PORT: number;
export const MUSICIAN_DEVICE_LIMIT: number;
export const MUSICIAN_VIEW_DEFAULTS: Readonly<MusicianViewSettings>;
export const CODE_LENGTH: number;
export function newMusicianCode(randomInt: (max: number) => number): string;
export function musicianCode(value: unknown): string | null;
export function sanitizeMusicianView(raw: unknown): MusicianViewSettings;
