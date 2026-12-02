import { toTaggedLyrics } from '../../shared/lyrics-parser.js';
import { bridge } from '../live/bridge';
import type { Hymn } from './types';

/**
 * The cut-off badge pressed while working in Song Lyrics: the song itself is saved with the split stanzas. Only for the Song Lyrics page;
 * the live consoles never write a song's words (they save its slide arrangement, see live/liveSongEdits). Resolves to the saved song.
 */
export async function saveSplitSong(hymnId: number, stanzas: { stanzaType: string; lyricsText: string }[]): Promise<Hymn | null> {
  await bridge.lyrics.editLyrics(hymnId, toTaggedLyrics(stanzas));
  return bridge.lyrics.getHymn(hymnId);
}
