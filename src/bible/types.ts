export type Testament = 'OT' | 'NT';

export interface Translation {
  /** WEB, TGL, CEB, NABRE, or the uppercase id of an API.Bible edition (NLTCE, GNTD, ENGDRA, CEVDCI, …). */
  id: string;
  name: string;
  language: 'en' | 'tl' | 'ceb';
  license: string;
  attribution: string;
  /** False only for NABRE before the operator imports their pack: it is listed, but has no text yet. */
  installed?: boolean;
  /** 'api-bible' for an edition fetched from API.Bible and cached on this computer. */
  source?: 'api-bible';
  /** The copyright string API.Bible returned for this edition. */
  copyright?: string;
  openAccess?: boolean;
  cachedChapters?: number;
}

export interface ApiBibleInfo {
  id: string;
  apiId: string;
  name: string;
  language: 'en' | 'tl' | 'ceb';
  languageName: string;
  license: string;
  copyright: string;
  openAccess: boolean;
  cachedChapters: number;
}

/** One Bible the key can see, with whether the user shows it in the reader's dropdowns. */
export interface ApiBibleCatalogEntry extends ApiBibleInfo {
  dblId: string;
  languageId: string;
  /** One of the four Catholic Imprimatur editions the app knows by id. */
  known: boolean;
  catholic: boolean;
  /** Shown in the Bible TRANSLATION and COMPARE WITH dropdowns. */
  enabled: boolean;
}

export interface ApiBibleStatus {
  hasKey: boolean;
  /** Last four characters only; the key itself never reaches the renderer. */
  keyMask: string;
  /** True when the key comes from API_BIBLE_KEY in the environment rather than from Settings. */
  fromServerEnv: boolean;
  bibles: ApiBibleInfo[];
  catalog: ApiBibleCatalogEntry[];
  lastSync: string | null;
}

export interface ApiBibleSyncResult {
  kind: 'empty' | 'ok';
  message: string;
  bibles: ApiBibleInfo[];
  catalog: ApiBibleCatalogEntry[];
  syncedAt: string;
}

export interface ApiBibleProgress {
  translationId: string;
  state: 'running' | 'paused' | 'cancelled' | 'done' | 'error';
  booksDone: number;
  booksTotal: number;
  chaptersDone: number;
  failed: number;
  message: string;
}

export interface ApiBibleApi {
  status(): Promise<ApiBibleStatus>;
  saveKey(key: string): Promise<ApiBibleStatus>;
  clearKey(): Promise<ApiBibleStatus>;
  sync(): Promise<ApiBibleSyncResult>;
  setEnabled(translationId: string, enabled: boolean): Promise<ApiBibleCatalogEntry[]>;
  /** Catholic Imprimatur editions and explicitly licensed Bibles on, the rest off. */
  resetDefaults(): Promise<ApiBibleCatalogEntry[]>;
  info(translationId: string): Promise<{ copyright: string; cachedChapters: number; download: ApiBibleProgress | null } | null>;
  copyright(translationId: string, bookNumber: number, chapter: number): Promise<string>;
  startDownload(translationId: string): Promise<ApiBibleProgress>;
  pauseDownload(translationId: string): Promise<ApiBibleProgress | null>;
  resumeDownload(translationId: string): Promise<ApiBibleProgress | null>;
  cancelDownload(translationId: string): Promise<ApiBibleProgress | null>;
  clearCache(translationId: string): Promise<{ cleared: boolean }>;
  onProgress(callback: (progress: ApiBibleProgress) => void): () => void;
}

export interface BibleBook {
  number: number;
  code: string;
  name: string;
  testament: Testament;
  /** Null only when the translation has no verses for the book. */
  chapters: number | null;
  /** False when the selected translation does not contain the book (a New Testament only edition has no Genesis). Absent counts as true. */
  available?: boolean;
}

/** What reading a chapter answers: the verses, or why there are none. */
export type VersesResult =
  | { ok: true; verses: Verse[] }
  | { ok: false; reason: 'NOT_IN_TRANSLATION' | 'NOT_CACHED' | 'FAILED'; message: string };

export interface ChapterInfo {
  chapter: number;
  verses: number;
}

export interface Verse {
  verse: number;
  text: string;
}

export interface SearchHit {
  bookNumber: number;
  bookName: string;
  chapter: number;
  verse: number;
  /** Matched words are wrapped in « and » by the service. */
  snippet: string;
}

export type SearchScope = 'all' | 'ot' | 'nt' | string;

export interface BibleApi {
  getTranslations(): Promise<Translation[]>;
  getBooks(translationId: string): Promise<BibleBook[]>;
  getChapters(translationId: string, bookNumber: number): Promise<ChapterInfo[]>;
  getVerses(translationId: string, bookNumber: number, chapter: number): Promise<Verse[]>;
  /** Like getVerses, but a missing book or chapter comes back as `{ ok: false, reason, message }` instead of a rejection. */
  getVersesResult(translationId: string, bookNumber: number, chapter: number): Promise<VersesResult>;
  search(input: { query: string; translationId: string; scope: SearchScope }): Promise<SearchHit[]>;
  /** Opens a file picker for the operator's own nabre.json pack (JSON, Zefania or OSIS XML) and imports it. */
  importPack(): Promise<{ canceled: boolean; verses?: number; books?: number }>;
  /** Deletes the imported NABRE text (and its kept copy) from this computer. */
  removePack(): Promise<{ removed: boolean }>;
  apiBible: ApiBibleApi;
}
