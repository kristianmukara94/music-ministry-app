export const PROJECTOR_ASPECTS: readonly ['16:9', '4:3'];
export const PROJECTOR_FITS: readonly ['contain', 'fill'];
export const PROJECTOR_IDLE: readonly ['black', 'crest', 'media'];
export const PROJECTOR_STARTUP: readonly ['welcome', 'black', 'last'];
export const TRANSITION_STYLES: readonly ['fade', 'dissolve', 'push', 'slideLeft', 'slideRight', 'slideUp', 'zoomIn'];
export const OVERLAP_TRANSITIONS: readonly ['dissolve', 'push'];
export const FADE_MIN_MS: number;
export const FADE_MAX_MS: number;
export const SLIDE_FONTS: string[];
export const INTRO_SLIDE_MODES: readonly ['title', 'black'];
export const SLIDE_FONT_SCALES: readonly number[];

export interface ProjectorSettings {
  displayId: number | null;
  fullscreen: boolean;
  aspect: '16:9' | '4:3';
  fit: 'contain' | 'fill';
  idle: 'black' | 'crest' | 'media';
  idleMedia: string | null;
  startupScreen: 'welcome' | 'black' | 'last';
  transitionsOn: boolean;
  transitionStyle: 'fade' | 'dissolve' | 'push' | 'slideLeft' | 'slideRight' | 'slideUp' | 'zoomIn';
  fadeMs: number;
  slideFont: string | null;
  defaultIntroSlideMode: 'title' | 'black';
  slideFontScale: number;
  /** Edge-to-edge (MAX): lyrics fill the slide with a thin edge clearance, at the largest size that fits. Off by default. */
  edgeToEdge: boolean;
  /** Long lyric and prayer lines are broken into even lines at phrase breaks. On by default. */
  balanceLines: boolean;
  /** The case slide text is drawn in: as typed, all capitals or all small letters. 'original' by default. */
  textCase: 'original' | 'uppercase' | 'lowercase';
  stageChords: boolean;
  /** Every slide's alignment, or null for each slide's own. */
  slideAlign: 'left' | 'center' | 'right' | null;
  showSlotTitle: boolean;
  backgroundEverywhere: boolean;
  advancedOutput: boolean;
  textColor: string | null;
  textShadow: number;
  textOutline: number;
  autoLegibility: boolean;
  manualShade: number;
}

export const PROJECTOR_SETTINGS_DEFAULTS: ProjectorSettings;
export function sanitizeProjectorSettings(raw: unknown): ProjectorSettings;
export function aspectRatioOf(aspect: ProjectorSettings['aspect']): number;
