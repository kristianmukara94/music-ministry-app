/** How one device has moved a song: in semitones from its saved key, and the fret of the capo (0 for none). */
export interface SongMove {
  semitones: number;
  capo: number;
}
export interface SavedMove extends SongMove {
  /** The saved key the move was made from. The move no longer counts once the song is saved in another one. */
  key: string;
  at: number;
}
export type SavedMoves = Record<string, SavedMove>;

export const MAX_MOVE: number;
export const MAX_CAPO: number;
/** The steps of A− and A+, as a share of the page's own size. */
export const TEXT_SIZES: number[];
export const DEFAULT_SIZE: number;
export const NOT_MOVED: Readonly<SongMove>;
export function moveOf(moves: SavedMoves | null | undefined, song: { id: number | null; key: string } | null | undefined): SongMove;
export function withMove(moves: SavedMoves | null | undefined, song: { id: number; key: string }, patch: Partial<SongMove> & { at?: number }): SavedMoves;
export function playedText(text: string, key: string, move?: SongMove): string;
export function playedKeys(key: string, move?: SongMove): { sounds: string; shapes: string };
