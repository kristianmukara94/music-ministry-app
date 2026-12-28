import type { SongImportMode } from '../../shared/song-bundle';
import type { SourceLine } from '../../shared/song-batch.js';
import type { TextStyle } from '../../shared/text-style';
import type { CleanupSong } from '../../shared/hymnal-cleanup.js';
import type { SongSlide, SongSlides } from '../../shared/song-slides.js';
import type { SlideLook } from '../../shared/slide-look.js';
import type { CategoryTargetMode, PrimaryCategory } from '../../shared/song-taxonomy.js';
export type { CategoryTargetMode, PrimaryCategory };
export type HymnCategory = 'Entrance' | 'Offertory' | 'Communion' | 'Recessional' | 'General';
export type HymnLanguage = 'EN' | 'TL' | 'CEB';

/** A hymn in the recycle bin: deleted, and kept for undo until the 30 days are up. */
export interface DeletedHymn {
  id: number;
  title: string;
  deletedAt: string;
}

export interface HymnSummary {
  id: number;
  title: string;
  composer: string;
  /** The musical key as written, such as C, Bb or F#m. Empty when not set. */
  musicalKey: string;
  /** The parish's songbook number ("195"), shown as a badge beside the title. Empty or missing when not set. */
  hymnalCode?: string;
  /** The song category for the Mass, from the operator's list. Empty when none is set. */
  songCategory: string;
  /** Where the song is used: General (everywhere), Mass, or Praise & Worship. */
  primaryCategory: PrimaryCategory;
  /** Every song category the song is filed under, the primary one (songCategory) first. Empty when none is set. */
  categories: string[];
  /** The song's projector font size, as a multiple of the theme's lyric size (0.75 to 1.5; 1 is the theme's own). */
  fontScale: number;
  category: HymnCategory;
  language: HymnLanguage;
  stanzaCount: number;
}

export interface Stanza {
  id: number;
  stanzaType: string;
  lyricsText: string;
  order: number;
  /**
   * The stanza's slides exactly as the operator left them on air (Go Live's editors; this run of the app only, never stored): each page is
   * one slide, never paged again for its length or the text size. Missing for a stanza nobody edited on air, which is paged as usual.
   */
  pages?: string[];
  /** The slide's own formatting, from the song's default arrangement (shared/song-slides.js). */
  look?: SlideLook;
  /** The operator's booth notes for the slide, from the song's default arrangement. */
  notes?: string;
}

export interface Hymn {
  id: number;
  title: string;
  composer: string;
  category: HymnCategory;
  language: HymnLanguage;
  musicalKey: string;
  /** The parish's hymnal number or code. Empty when not set. */
  hymnalCode?: string;
  /** The song category for the Mass, from the operator's list. Empty when none is set. */
  songCategory: string;
  primaryCategory: PrimaryCategory;
  /** Every song category the song is filed under, the primary one (songCategory) first. */
  categories: string[];
  /** The song's projector font size, as a multiple of the theme's lyric size (0.75 to 1.5; 1 is the theme's own). */
  fontScale: number;
  /** How the song is set on the projector. Null keeps the default look. */
  style: TextStyle | null;
  stanzas: Stanza[];
  /**
   * The slides an operator last left this song in on air, saved as its default (shared/song-slides.js). Used only while its lyricsHash
   * matches the words in `stanzas`. Null or missing: the song is paged automatically.
   */
  defaultSlides?: SongSlides | null;
  /** Set on a song as Go Live reads it (liveLyrics): 'default' when its stanzas are the saved arrangement's slides, else 'auto'. */
  slideLayout?: 'default' | 'auto';
  /** Set while the song is in Recently deleted. Null or missing for a song in the library. */
  deletedAt?: string | null;
}

export interface HymnFilter {
  /** Only songs for this scope and the General ones. General, or nothing, shows every song. */
  primaryCategory?: PrimaryCategory;
  /** Only songs in this song category (as the list spells it). */
  songCategory?: string;
  search?: string;
  category?: HymnCategory | '';
  language?: HymnLanguage | '';
}

export interface NewHymn {
  title: string;
  composer: string;
  /** The Mass slot the Praise & Worship lineup matches. Left out, it follows the scope and song category. */
  category?: HymnCategory;
  language: HymnLanguage;
  musicalKey: string;
  /** The parish's hymnal number or code. Left out, an edit keeps it. */
  hymnalCode?: string;
  /** Must be on the song category list, or empty. The primary category: put first in `categories`. */
  songCategory?: string;
  /** Every category to file the song under, each on the song category list. Left out, an edit keeps the song's other categories. */
  categories?: string[];
  /** The projector font size (0.75 to 1.5). Left out: 1 for a new song, unchanged on an edit. */
  fontScale?: number;
  /** Left out, the song is saved as General. */
  primaryCategory?: PrimaryCategory;
  raw: string;
}

export interface Setlist {
  id: number;
  date: string;
  name: string;
}

export interface SetlistEntry {
  position: number;
  hymnId: number;
  /** The hymn was deleted but can still be undone. The setlist keeps it, marked. */
  deleted?: boolean;
  title: string;
  composer: string;
  category: HymnCategory;
  language: HymnLanguage;
  /** The musical key as written. Empty when not set. */
  musicalKey?: string;
  /** How many stanzas the song has, for the setlist's rough running time. */
  stanzaCount?: number;
}

/** A lyrics file read in the main process. Nothing is saved until the operator saves the hymn. */
/** A file of many songs, read as lines for the batch import. */
export interface BatchFile {
  fileName: string;
  size: number;
  lines: SourceLine[];
}

/** One song's result from a batch save. */
export type BatchSaveResult = { id: number; title: string; error?: undefined } | { error: string; id?: undefined; title?: undefined };

export interface LyricsImport {
  fileName: string;
  title: string;
  raw: string;
}

/** One song category, as the operator named it, with where it is offered: Holy Mass, Praise & Worship or All. */
export interface SongCategory {
  id: number;
  name: string;
  position: number;
  targetMode: CategoryTargetMode;
}

/** What importing a song file would do, shown before anything is written. */
export interface SongImportPreview {
  token: string;
  file: string;
  added: number;
  updated: number;
  unchanged: number;
  /** Of the added songs, how many were deleted here and come back. */
  restored: number;
  /** Entries in the file with no title. */
  invalid: number;
  /** Titles of entries that repeat another song and are not added twice. */
  duplicates: string[];
  /** Songs to be updated that were changed here after the file's copy. */
  newerHere: string[];
  newCategories: string[];
}

export interface SongImportResult {
  added: number;
  updated: number;
  unchanged: number;
  /** Existing songs left as they were because only new songs were asked for. */
  kept: number;
}

/** A song already in the library with the same title, or the same hymnal number, as one being imported. */
export interface SongMatch {
  id: number;
  title: string;
  composer: string;
  language: HymnLanguage;
  songCategory: string;
  hymnalCode: string;
  by: 'title' | 'code';
}

export interface LyricsApi {
  /** Songs with this title (letter case, accents and punctuation aside), then songs with this hymnal number. */
  findSongMatches(input: { title: string; code?: string }): Promise<SongMatch[]>;
  /** Saves a song from Find Lyrics. A number, a chord line or a cue is refused as its title, and it needs words to sing. */
  importHymn(input: NewHymn): Promise<{ id: number; warnings: string[] }>;
  /** The Chord Editor's save. Slides keep their ids; one with `id` null is a new slide for the band. */
  saveChords(id: number, input: { musicalKey: string; stanzas: { id: number | null; stanzaType: string; lyricsText: string }[] }): Promise<{ id: number; stanzaCount: number }>;
  /** Saves the songs in `ids` (null: every song) to a song file. Null when the save dialog is cancelled. */
  exportSongs(ids: number[] | null): Promise<{ count: number; file: string } | null>;
  /** Picks a song file and says what importing it would do. Null when the file dialog is cancelled. */
  importSongsPreview(): Promise<SongImportPreview | null>;
  importSongsApply(token: string, mode: SongImportMode): Promise<SongImportResult>;
  importSongsCancel(token: string): Promise<void>;
  /** Calls the handler with a song's id after that song changes, in any window. Returns a function that stops listening. */
  onChanged(handler: (id: number) => void): () => void;
  listHymns(filter: HymnFilter): Promise<HymnSummary[]>;
  getHymn(id: number): Promise<Hymn | null>;
  createHymn(input: NewHymn): Promise<{ id: number; warnings: string[] }>;
  /** Saves several songs, each on its own: one result per song, in order, with its new id or the reason it was not saved. */
  createHymns(inputs: NewHymn[]): Promise<BatchSaveResult[]>;
  /** Updates the details and replaces the stanzas with a fresh parse of `input.raw`. */
  editHymn(id: number, input: NewHymn): Promise<{ id: number; warnings: string[] }>;
  /** Replaces only the words (tagged lyrics), keeping the song's details and filing as they are, even with no song category. */
  editLyrics(id: number, raw: string): Promise<{ id: number; warnings: string[] }>;
  /**
   * Splits stanza `index` into two that follow each other under its label. The first keeps the stanza's id; saved lineups that sing the song in
   * their own order get the second straight after it.
   */
  splitStanza(id: number, index: number, parts: [string, string]): Promise<{ id: number; warnings: string[]; firstId: number | null; secondId: number | null; lineupsChanged: number }>;
  deleteHymn(id: number): Promise<boolean>;
  /** Hymns deleted in the last 30 days, newest first. */
  listDeletedHymns(): Promise<DeletedHymn[]>;
  /** Puts a deleted hymn back, with the same id. Returns false if it is not in the recycle bin. */
  undoDeleteHymn(id: number): Promise<boolean>;
  /** Every song in the library with its words, for the cleanup tool. */
  hymnalAudit(): Promise<CleanupSong[]>;
  /** Changes the language and primary song category of several songs at once, without touching their words. Resolves to how many changed. */
  updateHymnTags(changes: { id: number; language?: HymnLanguage; songCategory?: string }[]): Promise<number>;
  /** Takes chord lines and bracketed chords out of these songs' stored words. */
  stripSongChords(ids: number[]): Promise<{ changed: number; skipped: number }>;
  listSetlists(): Promise<Setlist[]>;
  createSetlist(input: { name: string; date: string }): Promise<Setlist>;
  deleteSetlist(id: number): Promise<boolean>;
  getSetlist(id: number): Promise<SetlistEntry[]>;
  /** Replaces the setlist's order with these hymn ids, in sequence. */
  saveSetlist(id: number, hymnIds: number[]): Promise<number>;
  /** Saves how this song is set on the projector. Null returns it to the default look. */
  setStyle(id: number, style: TextStyle | null): Promise<TextStyle | null>;
  /** Saves the song's default slide arrangement (Go Live), stamped with its words' hash; null clears it (Reset Default Layout). */
  saveDefaultSlides(id: number, slides: SongSlide[] | null): Promise<SongSlides | null>;
  /** Opens the file dialog in the main process and reads the chosen file. Null when the operator cancels. */
  importFile(): Promise<LyricsImport | null>;
  /** Opens the file picker for a Word or text file of many songs. Resolves to the file's path, or null when the operator cancels. */
  pickBatchFile(): Promise<string | null>;
  /** Reads a Word or text file of many songs, as lines. Refuses a file of the wrong type, too large, empty or damaged, with the reason. */
  readBatchFile(filePath: string): Promise<BatchFile>;
  /** The song categories, in the order the operator set. */
  listSongCategories(): Promise<SongCategory[]>;
  /** Adds a category. Names are 1 to 40 characters and must not repeat (letter case does not count). A missing target mode means All. */
  createSongCategory(input: { name: string; targetMode?: CategoryTargetMode }): Promise<SongCategory>;
  /** Renames a category (and the hymns that use it) and sets its target mode. A missing target mode keeps the one it has. */
  renameSongCategory(id: number, input: { name?: string; targetMode?: CategoryTargetMode }): Promise<SongCategory>;
  /** Removes a category. Hymns that used it keep their text. */
  deleteSongCategory(id: number): Promise<boolean>;
}
