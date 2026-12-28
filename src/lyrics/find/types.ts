import type { ImportedSong } from '../../../shared/lyrics-extract.js';

/** The web page open in Find Lyrics, as the main process tells it (electron/web-lyrics.js). */
export interface WebLyricsState {
  open: boolean;
  /** Empty until a page is open. */
  url: string;
  title: string;
  site: 'genius' | 'ultimate-guitar' | 'page';
  /** The page is a list of search results, not a song. */
  search: boolean;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  error: null | 'offline' | 'blocked' | 'failed' | 'crashed';
  /** The page asked for an address that is not a public web page. Sent once. */
  blocked?: boolean;
  /** Ctrl+L was pressed in the web page. Sent once. */
  focusAddress?: boolean;
}

export type ReadError = 'nopage' | 'busy' | 'search' | 'empty' | 'unread';

export interface WebLyricsApi {
  onState(callback: (state: WebLyricsState) => void): () => void;
  open(): Promise<WebLyricsState>;
  close(): Promise<void>;
  go(text: string, source: string): Promise<{ url: string; error?: undefined } | { url?: undefined; error: 'blocked' | 'empty' }>;
  run(action: 'back' | 'forward' | 'reload' | 'stop'): Promise<void>;
  place(rect: { x: number; y: number; width: number; height: number } | null, visible: boolean): Promise<void>;
  focus(where: 'page' | 'app'): Promise<void>;
  read(): Promise<{ song: ImportedSong; url: string; error?: undefined } | { error: ReadError; song?: undefined }>;
  copy(): Promise<{ copied: number; error?: undefined } | { error: ReadError; copied?: undefined }>;
}
