import type { TextStyle } from './text-style';
import type { ProjectorSettings } from './projector-settings';
import type { WelcomeSettings } from './welcome-settings';
import type { LowerThirdStyle } from './lower-third-style';
import type { SanctuaryAlert, SanctuaryAlertInput } from './sanctuary-alert';
import type { WhiteboardDesign } from './whiteboard';
import type { PwSlide, PwType } from './pw';
import type { MediaEditSettings } from './media-editor';
export type Lang = 'en' | 'tl' | 'ceb';

export type DisplayMode = 'dual' | 'independent';
export interface DisplayTarget {
  live: boolean;
  frame: Frame;
  staged: Frame;
  layout: 'screen-16x9';
}
export interface DisplayState {
  mode: DisplayMode;
  targets: { secondary: DisplayTarget };
}

export type OutputKey = 'projector' | 'lowerThird' | 'preview';

/** How a line is styled on the projector (e.g. congregation responses stand out). */
export type LineRole = 'priest' | 'all' | 'reader' | 'cantor' | 'response' | 'cite' | 'plain';

export interface SlideLine {
  role: LineRole;
  text: string;
}

/** Which verses a scripture slide shows. The Bible deck reads it to badge the verses that are live or staged. */
export interface PassageMark {
  translationId: string;
  bookNumber: number;
  chapter: number;
  verses: number[];
}

/** Who sent the frame now on the projector: a Mass Queue item, or a direct projection from a module deck. */
export type ProjectionSource = 'MASS_QUEUE' | 'DIRECT_DECK' | 'PW_SESSION';

/** The frame an output shows for a live frame: the intro slide is a solid black screen in black mode. */
export function presentedFrame(frame: Frame, introSlideMode: 'title' | 'black'): Frame;

/** True when the projector or the Secondary display is live. The projector prompt asks only when this is false. */
export function isAnyOutputLive(state: LiveState): boolean;

/** True when the welcome screen is up over a Holy Mass slide; the slide it covers is the staged frame. */
export function welcomeOverMass(state: LiveState): boolean;

/** True when Blackout is up over a Holy Mass slide; the queue keeps its place and the slide it covers is the staged frame. */
export function blackoutOverMass(state: LiveState): boolean;

/** True when the welcome screen is up over a Praise & Worship slide; the session stays on air and the slide it covers is the staged frame. */
export function welcomeOverPw(state: LiveState): boolean;

/** True when Blackout is up over a Praise & Worship slide; the session stays on air at its place. */
export function blackoutOverPw(state: LiveState): boolean;

/** The look the audience sees: the look captured at the pause while the projector is paused, else the working look. */
export interface OutputLook {
  slideFont: string | null;
  slideFontScale: number;
  introSlideMode: LiveState['introSlideMode'];
  welcome: LiveState['welcome'];
  /** The advanced text styling. Missing from a look captured before it was part of one. */
  text?: Pick<ProjectorSettings, 'advancedOutput' | 'textColor' | 'textShadow' | 'textOutline'>;
}
export function outputLookOf(state: LiveState): OutputLook;

/** The state with the on-air look in place of the working one. The same object when the two looks are the same. */
export function applyLook(state: LiveState): LiveState;
/** Whether slides show their slot title banner: the loaded plan's own choice when it has one, otherwise the projector setting. */
export function slotTitleShown(state: LiveState): boolean;

/** The picture slides one image belongs to, in order, and which of them is shown (0-based). */
export interface ImageDeck {
  slides: { title: string; src: string; notes?: string }[];
  index: number;
}

/** A command a phone sends for the open panel to carry out: step the slides, jump to a slide, or pick a section. */
export type RemoteCommand = { action: 'step'; delta: 1 | -1 } | { action: 'jump'; index: number } | { action: 'section'; index: number };

/** What the open panel offers a phone: its steps, and its sections. `panel` is the kind of frame it puts on the projector. */
export interface RemotePanel {
  panel: string;
  title: string;
  step: { index: number; count: number };
  sections: { label: string; current: boolean }[];
}

export type Frame =
  | { kind: 'idle' }
  | { kind: 'blackout' }
  /** A solid black screen: an intro slide shown as black. Nothing is drawn on it. */
  | { kind: 'black' }
  | {
      kind: 'welcome';
      lang: Lang;
      /** Epoch ms the welcome screen went up: a countdown duration counts from here. Absent on older frames; each screen then uses when it drew it. */
      shownAt?: number;
      /** The carousel slide the operator last stepped to (0 when the screen went up). */
      slide?: number;
      /** Epoch ms of that step: timed slides advance from here. */
      slideAt?: number;
    }
  | { kind: 'announcements'; lang: Lang }
  /** The Media Library's pre-Mass countdown (shared/countdown.js), over the live background. `endsAt` is when it reads zero, epoch ms. */
  | { kind: 'countdown'; title: string; durationSec: number; endsAt: number }
  /** `labels`, when set, is the title each slide shows in place of `title`: a slide cut into parts shows its place, "Sanctus (1/2)". */
  /** `key` names what the slides came from (a Lectionary reading's is readingKey's), so its module can tell it is on screen. */
  | { kind: 'deck'; title: string; slides: SlideLine[][]; index: number; passage?: PassageMark; style?: TextStyle | null; labels?: string[]; key?: string; /** A Holy Mass reading's backdrop per slide (shared/card-background.js), drawn over the plan's background. */ cardBackdrops?: (import('./card-background.js').ResolvedCardBackdrop | null)[] }
  /** `notes` are the presenter's cues (for a PDF page, the page's text). Only the operator's windows show them. */
  /** `deck` lists the slides this picture belongs to (a PowerPoint's slides), so Next, Previous and Jump can move through them. */
  | { kind: 'image'; title: string; src: string; notes?: string; deck?: ImageDeck }
  /** `notes` are the presenter's cues. Only the operator's windows show them. The projector never renders them. */
  /** `headline` is the large title above the body. Absent for manual text slides, which show `text` alone. */
  | { kind: 'text'; title: string; headline?: string; text: string; bg: string | null; notes?: string; style?: TextStyle | null; page?: { index: number; total: number }; key?: string; top?: number; centred?: boolean; /** A Holy Mass reading card's own backdrop (shared/card-background.js). */ cardBackdrop?: import('./card-background.js').ResolvedCardBackdrop | null }
  | { kind: 'lyrics'; title: string; label: string; text: string; /** A slide's own formatting from the song's default arrangement. */ look?: import('./slide-look.js').SlideLook; style?: TextStyle | null; /** The song's own font size (0.75 to 1.5), times the theme's. */ fontScale?: number; key?: string; song?: { hymnId: number; position: number; count: number }; setlist?: { id: number; index: number; count: number } }
  /** Responsorial psalm: the congregation response stays pinned while the verses change. */
  | { kind: 'psalm'; title: string; response: string; pages: string[]; index: number; style?: TextStyle | null; key?: string; cardBackdrops?: (import('./card-background.js').ResolvedCardBackdrop | null)[] }
  /**
   * One step of the Rosary Guide. `text` is the meditation on an announcement step and the prayer
   * on a prayer step. `bead` lights the Hail Mary indicator (1 to 10) and is null otherwise.
   */
  | {
      kind: 'rosary';
      section: string;
      decade: string;
      mystery: string;
      scripture: string;
      prayer: string;
      text: string;
      bead: number | null;
      stage: 'announce' | 'prayer';
      /** Which slide of a long prayer this is, 1-based. Absent when the text fits on one slide. */
      part?: { index: number; total: number };
      style?: TextStyle | null;
      /** The bead tracker line ("2nd Joyful Mystery · Hail Mary 4 of 10"), when Settings turns the overlay on. Absent otherwise. */
      tracker?: string;
    }
  /** A whiteboard slide, drawn from its design. */
  | { kind: 'whiteboard'; slide: { title: string; content: string; design: WhiteboardDesign } }
  /** One Praise & Worship slide, drawn by PwSlideFace. `index` and `total` count the segment's slides. */
  | {
      kind: 'pw';
      slide: PwSlide;
      segmentName: string;
      type: PwType;
      index: number;
      total: number;
      footer?: string;
      /** Set on a Holy Mass song's title card (see songTitleFrame): the song it opens. Such a card is the Holy Mass's, not a Praise & Worship lineup's. */
      massSong?: { hymnId: number };
      /** The slide's key for its own look (slideLooks), stamped by the Praise & Worship lineup (frameFor): its card and step. */
      lookKey?: string;
    };

/** A background layer item: an image or a looping video. */
export interface MediaFrame {
  kind: 'media';
  mediaType: 'image' | 'video';
  src: string;
  title: string;
  /**
   * The operator's look for this showing, set in the Media Library inspector. It lives only on the staged/live frame, never on the library
   * record. `tint` is an extra dark overlay behind the text, 0 to 0.8; `rate` is the video speed; `playback` is what a video does at its end:
   * loop, play once and clear, or hold the last frame. Absent fields mean no tint, 1x and loop, which is how backgrounds always played.
   */
  tint?: number;
  rate?: number;
  playback?: 'loop' | 'once' | 'hold';
  /**
   * Set on a "play once" video each time the operator stages it, so taking the same clip again is a new showing that plays from the start,
   * even after an earlier showing has ended. Frames arrive as fresh copies with every state update, so this, not the object, tells them apart.
   */
  cue?: number;
  /**
   * The library item's saved Media Studio edits (framing, grade, trim), copied onto the frame so every screen draws them the same way.
   * Absent when the item is unedited, which is how backgrounds always looked. A Studio save updates it in place (background/restyle).
   */
  edit?: MediaEditSettings;
}

/** The lower-third layouts. An absent template means the nameplate, which is what older lower thirds used. */
export type LowerThirdTemplate = 'nameplate' | 'intention' | 'response' | 'segment';

export interface LowerThird {
  template?: LowerThirdTemplate;
  line1: string;
  line2?: string;
  /** The small tag above the bar on the `segment` template: the Praise & Worship segment's name. */
  tag?: string;
}

/** The Praise & Worship session loaded for live use. */
export interface PwLive {
  sessionId: number;
  /** The live segment's key. Null at the start of the lineup. Held by key so reordering the lineup does not move it. */
  segmentKey: string | null;
  slide: number;
  /** When the current segment went on air (ms since epoch), for the segment timer. Null before it has. */
  startedAt: number | null;
  /** When the session first went on air, for the session clock. */
  liveSince: number | null;
  /** True while the projector shows this session. Anything else taking the projector clears it. */
  onAir: boolean;
}

/** One entry in the Service Queue: a Mass plan item, routed back to its module when opened. */
export interface QueueItem {
  id: string;
  label: string;
  block: 'introductory' | 'word' | 'eucharist' | 'communion' | 'concluding';
  module: 'lyrics' | 'lectionary' | 'announcements' | 'media' | 'mass_order' | 'bible' | 'custom' | 'notes';
  sourceId: string;
  /** The Holy Mass slot (see shared/mass-slots.js) the row fills, or none for an additional item. */
  slot?: string | null;
  /** The source was deleted after the plan was saved. Shown flagged; cannot be opened. */
  stale?: boolean;
  /** A reading row's display choice (shared/reading-display.js). Absent is the reference only. */
  display?: import('./reading-display.js').ReadingDisplay;
}

/** A short note sent to the projector from the Bible module. The colours are the chosen text and accent colours. */
export interface NoteOverlay {
  text: string;
  prefix: string | null;
  textColor: string;
  accent: string;
  /** The verse the note is for, for example "2 Kings 1:2". Shown beneath the note. */
  citation?: string | null;
}

/** Slide position in the Announcements deck. `show` says whether the projector draws it. */
export interface SlideCounter {
  show: boolean;
  index: number;
  total: number;
}

export interface LiveState {
  rev: number;
  /** Projector output settings: aspect, fit, idle screen, fade speed. Saved in config.json. */
  settings: ProjectorSettings;
  /** Welcome screen content and style. Saved in config.json, and shown when the welcome screen is live. */
  welcome: WelcomeSettings;
  /** The calibration grid is shown on the projector. */
  calibration: boolean;
  /** The operator's choice for the intro slide: its Title Card, or a solid black screen. */
  introSlideMode: 'title' | 'black';
  /** The Announcements deck's counter while it is open; null when no deck is. */
  counter: SlideCounter | null;
  /** A note overlay sent from the Bible module, or null. */
  noteOverlay: NoteOverlay | null;
  /** The Sanctuary Alert banner over the projector, or null. Absent in states saved before it existed. */
  sanctuaryAlert?: SanctuaryAlert | null;
  /** The lower third's look. */
  lowerStyle: LowerThirdStyle;
  outputs: Record<OutputKey, boolean>;
  projector: {
    live: Frame;
    staged: Frame;
    paused: boolean;
    beforeBlackout: Frame | null;
    background: { live: MediaFrame | null; staged: MediaFrame | null };
    /** Where the frame on the projector came from. Null when nothing is live. */
    source: ProjectionSource | null;
    /** Hide Text: the slide's words are off the screen while its background stays. A new slide on air lifts it. Absent in older states. */
    textHidden?: boolean;
  };
  /** The operator's last choice for the Lower 3rd: 'on' or 'off' once pressed, null before. Slide cues do not change it. */
  lowerThird: { live: LowerThird | null; staged: LowerThird | null; paused: boolean; choice: 'on' | 'off' | null };
  /** The secondary display (the TV). `mode` dual mirrors the projector; independent shows the secondary's own frame. */
  display: DisplayState;
  /** True while one or more TVs are casting (Nearby TV Cast). Set by the main process. Absent in older saved states. */
  tvCasting?: boolean;
  queue: QueueItem[];
  /** The Mass plan the queue was loaded from; persisted so the queue survives a restart. */
  queuePlanId: number | null;
  /** The loaded plan's own choice for slot titles: true, false, or null to follow the projector setting. Absent in older saved states. */
  queueSlotTitle?: boolean | null;
  /** Index of the item last opened from the queue, or -1 before the first. */
  queueCursor: number;
  /**
   * The Holy Mass place taken off the screen by something else (an ad-hoc LIVE song, prayer or reading, Clear, Stop): its row, its plan and the
   * slide it showed. Back to Main Live puts it back. Null or absent when no Mass is parked.
   */
  queueParked?: { index: number; planId: number | null; frame: Frame | null } | null;
  pw: PwLive | null;
  /** The latest phone request to step Praise & Worship. `seq` changes on every request, so the operator window can tell a new one. */
  pwStep?: { delta?: 1 | -1; index?: number; segment?: number; seq: number };
  /** The Praise & Worship lineup's segments, in order, so a phone can offer them. Set by the operator window while a session is loaded. */
  /** The latest command from a phone. `seq` changes on every command, so the operator window can tell a new one. */
  remoteCmd?: RemoteCommand & { seq: number };
  /** The last request to split a stanza that is cut off on the slide. `seq` counts requests, so asking twice opens it twice. */
  splitRequest?: { hymnId: number; position: number; text?: string; origin?: 'lyrics'; seq: number };
  /** What the open panel offers a phone. Set by the panel while it is open. */
  remotePanel?: RemotePanel;
  pwLineup?: { key: string; name: string; minutes: number }[];
  /** The Output Preview Editor's per-slide looks, by slide key (shared/slide-look.js). Absent in older states. */
  slideLooks?: Record<string, import('./slide-look.js').SlideLook>;
  /** The Plan Appearance of the loaded Holy Mass plan and Praise & Worship plan (shared/plan-appearance.js). Absent in older states. */
  planLooks?: { mass: import('./plan-appearance.js').PlanLookEntry | null; pw: import('./plan-appearance.js').PlanLookEntry | null };
}

export type LiveAction =
  | { type: 'slideLook/set'; key: string; look: import('./slide-look.js').SlideLook | null }
  | { type: 'slideLook/clear' }
  /** Drops the on-air looks of one loaded plan's slides (Plan Appearance's Overwrite All Slide Overrides). */
  | { type: 'slideLook/clearPlan'; kind: import('./plan-appearance.js').PlanKind; planId: number }
  /** A loaded plan's appearance. Ignored unless `planId` is the plan loaded for that kind. */
  | { type: 'planLook/set'; kind: import('./plan-appearance.js').PlanKind; planId: number; appearance: import('./plan-appearance.js').PlanAppearance }
  | { type: 'output/toggle'; output: OutputKey }
  | { type: 'output/set'; output: OutputKey; on: boolean }
  /** A direct show ends the Mass Queue's selection. Overlays from the operator's buttons pass DIRECT_DECK. */
  /**
   * `lift`: Praise & Worship only. The operator's own step, which takes the welcome screen down; a slide the session sends on its own waits
   * staged under the welcome screen instead.
   */
  | { type: 'projector/show'; frame: Frame; source?: ProjectionSource; lift?: boolean }
  /** The Welcome Screen switch, on or off (never a toggle), so a repeated or late action changes nothing. `frame` is the welcome frame for on. */
  | { type: 'projector/welcome'; on: boolean; frame?: Extract<Frame, { kind: 'welcome' }> }
  /** Replaces the live (and staged) slide whose `key` matches, when its song or prayer was edited. Nothing else changes. */
  | { type: 'projector/refresh'; key: string; frame: Frame }
  | { type: 'projector/stage'; frame: Frame }
  | { type: 'projector/take'; source?: ProjectionSource }
  | { type: 'background/stage'; media: MediaFrame }
  | { type: 'background/take' }
  | { type: 'background/clear' }
  | { type: 'background/restyle'; src: string; edit: MediaEditSettings | null }
  | { type: 'projector/clear' }
  | { type: 'projector/blackout' }
  | { type: 'projector/pause'; paused?: boolean }
  /** Hide Text on (true), off (false) or toggled (absent). */
  | { type: 'projector/hideText'; hidden?: boolean }
  | { type: 'projector/step'; delta: number }
  | { type: 'display/mode'; value: DisplayState['mode'] }
  | { type: 'display/live'; value: boolean }
  | { type: 'display/cast'; value: boolean }
  | { type: 'display/show'; frame: Frame }
  /**
   * Without `manual` (Go Live, Take Live, a slide's cue) it never turns the lower third on: it stages `value`, or replaces a band already on air.
   * `manual` is the operator's own Show: it takes `value` live and sets the choice to On.
   */
  | { type: 'lowerThird/show'; value: LowerThird; manual?: boolean }
  | { type: 'lowerThird/clear' }
  | { type: 'lowerThird/toggle' }
  /** Stages `value` without showing it: the Lower 3rd toggle takes it live. */
  | { type: 'lowerThird/stage'; value: LowerThird }
  | { type: 'settings/projector'; value: Partial<ProjectorSettings> }
  | { type: 'settings/welcome'; value: Partial<WelcomeSettings> }
  | { type: 'calibration/toggle' }
  | { type: 'introSlide/set'; value: 'title' | 'black' }
  | { type: 'counter/set'; counter: SlideCounter | null }
  | { type: 'noteOverlay/show'; value: NoteOverlay }
  | { type: 'noteOverlay/clear' }
  /** `now` is when it goes live (ms); the alert's expiry is counted from it. */
  | { type: 'sanctuaryAlert/show'; value: SanctuaryAlertInput; now: number }
  /** With `id`, clears only that alert. */
  | { type: 'sanctuaryAlert/clear'; id?: string | null }
  | { type: 'lowerStyle/set'; value: Partial<LowerThirdStyle> }
  | { type: 'lowerThird/pause'; paused?: boolean }
  | { type: 'stop' }
  /** `cursor`: the on-air row's position after the change, for the same plan. Absent keeps the position as it was. */
  | { type: 'queue/set'; items: QueueItem[]; planId?: number | null; cursor?: number }
  | { type: 'queue/cursor'; index: number }
  /** The loaded plan's slot-title choice (null follows the projector setting). Ignored unless `planId` is the loaded plan. */
  | { type: 'queue/slotTitle'; planId: number; show: boolean | null }
  | { type: 'pw/load'; sessionId: number }
  | { type: 'pw/cursor'; segmentKey: string; slide: number; now: number }
  | { type: 'pw/end' }
  | { type: 'operator/splitStanza'; hymnId: number; position: number; text?: string; origin?: 'lyrics' }
  /** A phone asked to step the Praise & Worship lineup (`delta`), or jump to a slide of the segment on air (`index`, 0-based). The operator window carries it out, since only it holds the lineup's slides. */
  | { type: 'remote/pwstep'; delta?: 1 | -1; index?: number; segment?: number }
  | { type: 'remote/command'; command: RemoteCommand }
  | { type: 'remote/panel'; panel: RemotePanel | null }
  | { type: 'pw/lineup'; items: { key: string; name: string; minutes: number }[] };

export const OUTPUTS: OutputKey[];
export function initialLiveState(): LiveState;
export function liveReducer(state: LiveState, action: LiveAction): LiveState;
