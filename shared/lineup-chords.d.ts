/** The song's key as it prints, or null when none was set (null, "", "None", "-", "N/A" …). */
export function songKeyLabel(key: unknown): string | null;

/** The most chords an intro prints before it ends in "…". */
export const MAX_INTRO_CHORDS: number;

/** What the helper reads of a song. */
export interface ChordSong {
  musicalKey?: string | null;
  key?: string | null;
  stanzas?: readonly { stanzaType?: string; lyricsText?: string }[];
}

/** The song's key and intro chords ("G – D – Em – C"), moved by `semitones`. Null when it has neither. */
export function extractLineupChordInfo(song: ChordSong | null | undefined, options?: { semitones?: number }): { key: string | null; intro: string | null } | null;
