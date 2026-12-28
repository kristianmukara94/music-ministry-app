export interface ChordSlide {
  /** Names the slide while the editor is open; a new slide has no id yet. */
  key: string;
  id: number | null;
  stanzaType: string;
  /** The words with their chords, without the band cue. */
  text: string;
  /** A note to the band, or ''. */
  cue: string;
  original: { text: string; cue: string; lyricsText: string } | null;
  /** The slide had words to sing when the editor opened. */
  sung: boolean;
}
export interface ChordEditorState {
  musicalKey: string;
  slides: ChordSlide[];
  /** How far the chords have been moved since the last edit. */
  semitones: number;
  base: { musicalKey: string; texts: Record<string, string> };
  added: number;
}
export interface ChordSource {
  musicalKey?: string;
  stanzas: { id: number; stanzaType: string; lyricsText: string }[];
}
export const BAND_PARTS: string[];
export function openChords(hymn: ChordSource | null | undefined): ChordEditorState;
export function transposeSong(state: ChordEditorState, delta: number): ChordEditorState;
export function setSongKey(state: ChordEditorState, musicalKey: string): ChordEditorState;
export function editSlide(state: ChordEditorState, key: string, patch: { text?: string; cue?: string }): ChordEditorState;
export function addBandSlide(state: ChordEditorState, part: string, afterKey?: string | null): { state: ChordEditorState; key: string };
export function canRemoveSlide(slide: ChordSlide): boolean;
export function removeBandSlide(state: ChordEditorState, key: string): ChordEditorState;
export function chordsToSave(state: ChordEditorState): { musicalKey: string; stanzas: { id: number | null; stanzaType: string; lyricsText: string }[] };
export function chordsChanged(state: ChordEditorState, hymn: ChordSource): boolean;
export function capoView(text: string, capo: number, musicalKey: string): string;
export function capoKey(capo: number, musicalKey: string): string;
export interface HighlightPiece {
  text: string;
  kind: 'chord' | 'tag' | 'cue' | null;
}
export function highlightPieces(text: string, options?: { tagged?: boolean }): HighlightPiece[];
