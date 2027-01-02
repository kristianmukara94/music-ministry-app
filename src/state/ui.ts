import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Lang } from '../../shared/live.js';
import { ACTION_IDS, DEFAULT_SHORTCUTS, sanitizeShortcuts, shortcutsFromKeymap, type Shortcut, sanitizeLaunchItems } from '../../shared/shortcuts.js';
import { DEFAULT_DISPLAY_NAMES } from './shortcut-labels';
import { DEFAULT_REGION_SETTINGS, type RegionSettings } from './region';
import { sanitizeMassTimes, type MassTime } from '../../shared/service-schedule.js';
import type { PreviewMode } from '../../shared/preview-mode.js';
import type { PlannerTarget } from '../../shared/planner-target.js';
import type { PrimaryCategory } from '../../shared/song-taxonomy.js';

/**
 * The operator window's lighting. Standard Dark is the theme as it is. Red-Shift Booth washes the console in a dim red-amber that keeps
 * the operator's night vision in a dark booth. High Contrast Day lifts contrast and brightness for a sunlit booth. The projector and
 * every other output are never touched.
 */
export type BoothPreset = 'standard' | 'redShift' | 'highContrast';
export const BOOTH_PRESETS: BoothPreset[] = ['standard', 'redShift', 'highContrast'];

export type ViewKey =
  | 'dashboard'
  | 'announcements'
  | 'lectionary'
  | 'bible'
  | 'rosary'
  | 'media'
  | 'notes'
  | 'lyrics'
  | 'whiteboard'
  | 'planner'
  | 'praiseWorship'
  | 'goLive'
  | 'settings';

/** The four actions the top bar and the original hotkeys drive. Shortcuts can run more: see src/operator/shortcuts.ts. */
export type HotkeyAction = 'announcements' | 'welcome' | 'blackout' | 'clear';

export interface LaunchItem {
  id: string;
  label: string;
  kind: 'open' | 'massPart';
  /** URL / file path for `open`, mass part id for `massPart`. */
  target: string;
}

/**
 * A request from the Service Queue to open a module on a specific item. The module
 * consumes it on mount and clears it, so it fires once.
 */
export type PendingFocus =
  | { kind: 'hymn'; id: number }
  | { kind: 'slide'; id: number }
  | { kind: 'media'; id: number }
  /** Opens the Media Library with its Lower Third drawer open. */
  | { kind: 'lowerThird' }
  | { kind: 'reading'; date: string; readingType: string }
  /** Opens the Rosary at one of its sections: 'intro', 'decade-1' to 'decade-5', or 'closing'. */
  | { kind: 'rosary'; section: string };

interface UiState {
  lang: Lang;
  /** How times and dates are displayed. Saved with the other operator preferences. */
  region: RegionSettings;
  view: ViewKey;
  collapsed: boolean;
  /**
   * On a window too narrow for the full sidebar (see src/operator/narrow.ts) it is the icon rail whatever `collapsed` says; true while the
   * operator has opened it there. Not persisted, and `collapsed` keeps the choice made on a wide window.
   */
  railOpen: boolean;
  /** The docked live mini screen on the liturgy pages is folded into its small bar. Kept across page changes, not across launches. */
  liveDockHidden: boolean;
  paletteOpen: boolean;
  /** The right-side Remote Control drawer is open. */
  remoteOpen: boolean;
  /** Set with `remoteOpen` to open the drawer on its Musicians View. The drawer takes it and clears it, so it fires once. Not persisted. */
  remoteTab: 'musician' | null;
  /** The floating live preview is on screen. Toggled by the Preview button in the top bar. */
  previewOpen: boolean;
  /** A row was just staged from the planner: the operator's preview shows the staged frame until something else goes live. */
  stagePeek: boolean;
  /** Which view the floating PREVIEW panel was asked for: 'auto' follows what a module staged, 'staged' and 'live' are the toggle's choices. Not persisted. */
  previewMode: PreviewMode;
  capturingHotkey: boolean;
  /** The keyboard shortcuts. One per action, each with the key combo that runs it. */
  shortcuts: Shortcut[];
  launchpad: LaunchItem[];
  /** The parish's Mass times, for the dashboard's countdown. Saved with the other operator preferences. */
  massTimes: MassTime[];
  /** The operator window's lighting preset, chosen on the booth clock. Saved with the other operator preferences. */
  boothPreset: BoothPreset;
  pendingFocus: PendingFocus | null;
  /** A Settings section to open next time Settings shows, e.g. 'profile' from the Lower Third drawer. Cleared once opened. Not persisted. */
  settingsSection: string | null;
  /** Shown when a queue item is played while the projector is off. Not persisted. */
  projectorPrompt: ProjectorPrompt | null;
  /** The choice made for the projector prompt in this session. Reset to 'ask' when the projector turns on, or a new queue or session loads. */
  projectorPromptChoice: ProjectorPromptChoice;
  /** The plan or session last picked in the Go Live console. Transient: not persisted. */
  goLiveChoice: GoLiveChoice | null;
  /** A Go Live console tab the top bar's Go Live shortcut asked for. The console switches to it and clears it, so it fires once. Not persisted. */
  goLiveTabRequest: 'mass' | 'pw' | null;
  /**
   * Go Live Fullscreen Mode: the console fills the window (no sidebar, no edge tabs) and the window goes fullscreen. A layout switch only:
   * nothing on air changes. Applies while the Go Live view is open. Not persisted, so a restart opens the normal layout.
   */
  goLiveFullscreen: boolean;
  /**
   * A plan the Go Live console's Planner tab asked the Planner to open: its kind, its id (null opens that kind's calendar) and its date, so the
   * calendar sits on its month. The Planner takes it and clears it, so it fires once. Not persisted.
   */
  plannerRequest: PlannerTarget | null;
  /**
   * Find Lyrics, the web browser over the page it was opened on. It stays with that page: on another one it steps aside, and it is back when
   * the operator returns. Null when closed. Not persisted.
   */
  findLyrics: FindLyricsRequest | null;
  /** The song open in the Chord Editor, or null. Over whatever page is open. Not persisted. */
  chordEditor: number | null;
  /** The song open in the Edit Hymn form from Find Lyrics, or null. Not persisted. */
  songForm: number | null;
  /** The Text Slide editor's style panel is open. Kept for the session only: it is not persisted, so a restart closes it. */
  slideStyleOpen: boolean;
  /** The Song Lyrics verse list shows every verse, not just the live and next one. Kept for the session only, not persisted. */
  showAllVerses: boolean;
  /**
   * Song Lyrics Go Live: while on, a stanza click or key sends that stanza straight to the projector; while off it is only staged, and
   * Play (Enter) takes it. Kept for the session only, not persisted, so a restart never opens with the projector armed.
   */
  lyricsGoLive: boolean;
  /**
   * Song Lyrics key stepper: semitones each setlist song is moved by, keyed by setlist and song (see transposeId). Kept for the session
   * only, not persisted: the song's own key in the library never changes.
   */
  transpose: Record<string, number>;
  /**
   * The date the Lectionary shows. The Mass planner sets it to the date of the plan it opens, so switching to the Lectionary shows that
   * plan's readings. Null until either sets it; transient, so a restart opens the Lectionary on the coming Sunday.
   */
  lectionaryDate: string | null;
  /** Bumped whenever a reading is saved or cleared, so the Mass planner picks up the change without being reopened. Not persisted. */
  lectionaryRevision: number;
}

/** Find Lyrics as it was opened: on which page, for what kind of song, and with what to look for. */
export interface FindLyricsRequest {
  view: ViewKey;
  /** The scope a song imported from here starts with. */
  scope: PrimaryCategory;
  query: string;
  /** Goes up each time it is asked for, so asking again with other words searches again. */
  serial: number;
}

/** The entry picked in the Go Live console: a Mass plan, or a Praise & Worship session, by its id in its own module. */
export interface GoLiveChoice {
  kind: 'mass' | 'pw';
  id: number;
}

/**
 * What the operator chose when a live launch found the projector off. 'ask' shows the prompt, 'skip' goes live in the app
 * only, and 'projector' asks again. Held in memory for the session: it is not persisted.
 */
export type ProjectorPromptChoice = 'ask' | 'skip' | 'projector';

export interface ProjectorPrompt {
  /** The queue item that was played. */
  label: string;
  /** Turns the projector on, then puts the item on the screen. */
  turnOnAndGo: () => void;
  /**
   * Puts the item live without opening the projector: the in-app preview shows it, and no projector window opens.
   * Only offered where the item can go live that way (a Mass Queue item).
   */
  skip?: () => void;
}

export const useUi = create<UiState>()(
  persist(
    (): UiState => ({
      lang: 'en',
      region: DEFAULT_REGION_SETTINGS,
      view: 'dashboard',
      collapsed: false,
      railOpen: false,
      liveDockHidden: false,
      paletteOpen: false,
      remoteOpen: false,
      remoteTab: null,
      previewOpen: false,
      stagePeek: false,
      previewMode: 'auto',
      capturingHotkey: false,
      shortcuts: DEFAULT_SHORTCUTS,
      launchpad: [],
      massTimes: [],
      boothPreset: 'standard',
      pendingFocus: null,
      settingsSection: null,
      projectorPrompt: null,
      projectorPromptChoice: 'ask',
      slideStyleOpen: false,
      goLiveChoice: null,
      goLiveTabRequest: null,
      goLiveFullscreen: false,
      plannerRequest: null,
      findLyrics: null,
      chordEditor: null,
      songForm: null,
      showAllVerses: false,
      lyricsGoLive: false,
      transpose: {},
      lectionaryDate: null,
      lectionaryRevision: 0,
    }),
    {
      name: 'apccmma.ui',
      // Only operator preferences survive restarts; transient UI does not.
      partialize: ({ lang, region, collapsed, shortcuts, launchpad, massTimes, boothPreset }) => ({ lang, region, collapsed, shortcuts, launchpad, massTimes, boothPreset }),
      // Version 0 kept one key per action under `keymap`. Version 1 keeps a list of shortcuts that can be added to and removed.
      version: 1,
      migrate: (persisted, version) => {
        const old = (persisted ?? {}) as Record<string, unknown>;
        if (version >= 1) return old as unknown as UiState;
        const { keymap, ...rest } = old;
        return { ...rest, shortcuts: shortcutsFromKeymap(keymap, DEFAULT_DISPLAY_NAMES) } as unknown as UiState;
      },
      // A damaged saved list must not leave the operator without shortcuts, or with two on one key.
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<UiState>;
        const shortcuts = Array.isArray(saved.shortcuts) ? sanitizeShortcuts(saved.shortcuts, [...ACTION_IDS]) : current.shortcuts;
        const massTimes = sanitizeMassTimes(saved.massTimes);
        const boothPreset = BOOTH_PRESETS.includes(saved.boothPreset as BoothPreset) ? (saved.boothPreset as BoothPreset) : current.boothPreset;
        return { ...current, ...saved, shortcuts, massTimes, boothPreset };
      },
    },
  ),
);

export const setUi = useUi.setState;

export function exportSettings() {
  const { lang, shortcuts, launchpad } = useUi.getState();
  const blob = new Blob([JSON.stringify({ app: 'apccmma', version: 2, lang, shortcuts, launchpad }, null, 2)], {
    type: 'application/json',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `apccmma-settings-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export async function importSettings(file: File) {
  const data = JSON.parse(await file.text());
  if (data?.app !== 'apccmma') throw new Error('Not an APCCMMA settings file');
  setUi({
    lang: ['en', 'tl', 'ceb'].includes(data.lang) ? data.lang : useUi.getState().lang,
    // A file from before shortcuts could be added carries a one-key-per-action `keymap`.
    shortcuts: Array.isArray(data.shortcuts)
      ? sanitizeShortcuts(data.shortcuts, [...ACTION_IDS])
      : data.keymap
        ? shortcutsFromKeymap(data.keymap, DEFAULT_DISPLAY_NAMES)
        : useUi.getState().shortcuts,
    launchpad: sanitizeLaunchItems(data.launchpad),
  });
}
