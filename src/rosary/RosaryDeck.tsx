import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, MonitorX, Presentation, RotateCcw } from 'lucide-react';
import { BACKGROUND_COLORS, fontCss, sanitizeTextStyle } from '../../shared/text-style.js';
import type { TextStyle } from '../../shared/text-style';
import { publishRemotePanel, registerRemoteHandler } from '../live/remoteBridge';
import { bridge } from '../live/bridge';
import { dispatch, useLive } from '../live/store';
import { setUi, useUi } from '../state/ui';
import { ColorField, StyleToolbar } from '../announcements/StyleControls';
import type { MediaAsset } from '../media/types';
import {
  advance,
  beadPosition,
  closingPrayers,
  decadeTracker,
  DECADES,
  INTRO_BEADS,
  mysteryTypeFor,
  playableOptions,
  positionOfClosing,
  positionOfDecade,
  positionOfIntro,
  remapPosition,
  stepAt,
  totalPositions,
} from '../../shared/rosary-logic.js';
import type { RosaryPresentation } from '../../shared/rosary-presentation.js';
import { onRosaryChanged } from './refresh';
import { loadChunkOptions, type ChunkOptions } from './rosaryUtils';
import { buildStep, loadDeckStyle, loadPresentation, localized, ROSARY_LANGUAGES as LANGUAGES, saveDeckStyle, savePresentation, tFor, type RosaryLang } from './frames';
import { MYSTERY_TYPES, type Mystery, type MysteryType, type RosaryPrayer } from './types';
import { assetFrame } from '../media/frame';
import { usePreviewSeat } from '../live/previewChannel';

const api = bridge.rosary;

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

// The same surfaces as the dashboard: cards on the panel colour, hairline borders, dark ghost buttons, an accent focus ring.
const CARD = 'rounded-[10px] border border-line bg-panel';
/** A card of the left column: tight enough that all four fit a 900p screen without scrolling. */
const SIDE_CARD_BASE = `${CARD} px-3 py-2.5 short:px-2.5 short:py-1.5`;
const SIDE_CARD = `${SIDE_CARD_BASE} shrink-0`;
const LABEL = 'text-[11px] font-semibold tracking-wider text-muted uppercase';
/** How long a key press keeps its on-screen button lit. */
const FLASH_MS = 220;
type FlashKey = 'prev' | 'next' | 'take';
/** The lit look of a button the operator just pressed from the keyboard. */
const FLASHED = '!border-accent !bg-accent !text-on-accent scale-[0.96] shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-accent)_45%,transparent)]';
const button =
  'flex h-10 items-center gap-2 rounded-md border border-fg/15 bg-panel-2 px-4 text-xs font-semibold tracking-wide text-fg/85 uppercase transition hover:bg-fg/10 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40';

/** Where the operator was, kept while the app runs: the projector stays up when they visit another view, so the deck must not restart. */
let lastPlace: { type: MysteryType; position: number; chunk: number; sequence: RosaryPresentation | null } | null = null;

const pill = (current: boolean, done: boolean) =>
  `grid h-9 min-w-9 place-items-center rounded-full border-2 px-2 font-mono text-xs font-bold tabular-nums transition ${
    current
      ? 'border-accent bg-accent/25 text-accent ring-2 ring-accent/50'
      : done
        ? 'border-accent bg-accent text-on-accent'
        : 'border-fg/25 text-muted hover:border-accent hover:text-accent'
  }`;

export function RosaryDeck() {
  // The deck starts in the app's language and then keeps its own. Changing it here does not change the sidebar.
  const globalLang = useUi((s) => s.lang);
  const [rosaryLanguage, setRosaryLanguage] = useState<RosaryLang>(globalLang as RosaryLang);
  const lang = rosaryLanguage;
  const t = tFor(lang);
  const projectorLive = useLive((s) => s.state.projector.live);
  const background = useLive((s) => s.state.projector.background);
  const paused = useLive((s) => s.state.projector.paused === true);
  const everywhere = useLive((s) => s.state.settings?.backgroundEverywhere === true);
  const [mysteries, setMysteries] = useState<Mystery[] | null>(null);
  const [prayers, setPrayers] = useState<RosaryPrayer[]>([]);
  const [media, setMedia] = useState<MediaAsset[]>([]);
  const [error, setError] = useState<string | null>(null);
  const todaySet = mysteryTypeFor(new Date()) as MysteryType;
  const [type, setType] = useState<MysteryType>(lastPlace?.type ?? todaySet);
  const [position, setPosition] = useState(lastPlace?.position ?? 0);
  const [style, setStyle] = useState<TextStyle>(loadDeckStyle);
  // The slide of a long prayer that is showing (0-based), and how prayers are split. The split settings live in Settings.
  const [chunk, setChunk] = useState(lastPlace?.chunk ?? 0);
  // The Style popover, and the button a key press has just lit (so the operator sees the keyboard land).
  const [styleOpen, setStyleOpen] = useState(false);
  const [flash, setFlash] = useState<FlashKey | null>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  const pulse = (key: FlashKey) => {
    window.clearTimeout(flashTimer.current);
    setFlash(key);
    flashTimer.current = window.setTimeout(() => setFlash(null), FLASH_MS);
  };
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);
  const [options, setOptions] = useState<ChunkOptions>(loadChunkOptions);
  // The optional prayers, the bead tracker and the default background, all set in Settings.
  const [presentation, setPresentation] = useState<RosaryPresentation>(loadPresentation);
  // What is actually prayed: the chosen options, less a Litany that has no text yet. Positions count in this sequence.
  const sequence = playableOptions(presentation, prayers, lang);
  const total = totalPositions(sequence);
  /** The sequence `position` was counted in, so the place survives text or options changing while the deck was away. */
  const placedIn = useRef(lastPlace?.sequence ?? null);

  useEffect(() => {
    if (mysteries) placedIn.current = sequence;
    lastPlace = { type, position, chunk, sequence: placedIn.current };
  });

  // Loads the text on mount, and again after Settings saves or imports it. The staged frame follows the new data.
  const [contentVersion, setContentVersion] = useState(0);
  useEffect(() => onRosaryChanged(() => setContentVersion((v) => v + 1)), []);
  useEffect(() => {
    Promise.all([api.getMysteries(), api.getPrayers()])
      .then(([m, p]) => {
        const nextPresentation = loadPresentation();
        setMysteries(m);
        setPrayers(p);
        setOptions(loadChunkOptions());
        setPresentation(nextPresentation);
        // Prayers switched on or off, or a Litany added or emptied, move the later steps. Stay on the same prayer.
        const from = placedIn.current;
        const to = playableOptions(nextPresentation, p, lang);
        placedIn.current = to;
        if (from) setPosition((at) => remapPosition(at, from, to));
      })
      .catch((err) => setError(errorText(err)));
  }, [contentVersion]);

  // Backgrounds come from the Media Library. Listed once; a file added later shows after the deck is reopened.
  useEffect(() => {
    bridge.media.list().then(setMedia).catch(() => undefined);
  }, []);

  /** The frame for a position in a given language and style. Used when either is changing. */
  const build = (pos: number, l: RosaryLang = lang, s: TextStyle = style, c: number = chunk) =>
    mysteries ? buildStep(pos, type, mysteries, prayers, l, s, options, c, playableOptions(presentation, prayers, l)) : null;
  const frameAt = (pos: number, c: number = chunk) => build(pos, lang, style, c);

  // Keep the staged frame in step with the set, language and split settings, so the preview never shows an old prayer.
  useEffect(() => {
    const built = frameAt(position);
    if (built) dispatch({ type: 'projector/stage', frame: built.frame });
  }, [type, mysteries, prayers, lang, options, presentation]);

  /**
   * The default rosary background from Settings goes up each time the rosary goes live (from the deck's Take, the top bar or a
   * phone), unless that picture is already on the background layer. A rosary that was already live when the deck opened is left as it is.
   */
  const wasLive = useRef<boolean | null>(null);
  useEffect(() => {
    const live = projectorLive.kind === 'rosary';
    const wentLive = wasLive.current === false && live;
    wasLive.current = live;
    if (!wentLive || presentation.backgroundId === null) return;
    const asset = media.find((m) => m.id === presentation.backgroundId);
    const frame = asset && background.live?.src !== asset.src ? assetFrame(asset) : null;
    if (!frame) return;
    dispatch({ type: 'background/stage', media: frame });
    dispatch({ type: 'background/take' });
  }, [projectorLive.kind]);

  /** Re-sends the current step to the projector when it is already live, so a change shows at once. */
  const sendIfLive = (built: ReturnType<typeof build>) => {
    if (!built) return;
    revealStep(built.frame);
    if (projectorLive.kind === 'rosary') dispatch({ type: 'projector/take' });
  };

  /**
   * Picking a language in the deck. While a rosary is on the projector, the current step is re-sent in
   * the new language and taken, so the congregation screen and the mirror change together. Otherwise only
   * the deck changes.
   */
  const changeLanguage = (next: RosaryLang) => {
    if (next === lang) return;
    setRosaryLanguage(next);
    // The Litany may have text in one language and not the other, which changes the steps after it.
    const at = remapPosition(position, sequence, playableOptions(presentation, prayers, next));
    setPosition(at);
    sendIfLive(build(at, next));
  };

  const changeStyle = (patch: TextStyle) => {
    const next = { ...style, ...patch };
    setStyle(next);
    saveDeckStyle(sanitizeTextStyle(next) ?? {});
    sendIfLive(build(position, lang, next));
  };

  /** A new mystery set keeps the step, and follows on the projector when the rosary is up. */
  const changeType = (next: MysteryType) => {
    if (next === type) return;
    setType(next);
    setChunk(0);
    if (mysteries) sendIfLive(buildStep(position, next, mysteries, prayers, lang, style, options, 0, sequence));
  };

  /** Adds or drops an optional prayer. The operator stays on the same prayer, and the step count follows. */
  const changePrayers = (patch: Partial<RosaryPresentation>) => {
    const next = { ...presentation, ...patch };
    const nextSequence = playableOptions(next, prayers, lang);
    const at = remapPosition(position, sequence, nextSequence);
    const part = stepAt(at, nextSequence).kind === stepAt(position, sequence).kind ? chunk : 0;
    setPresentation(next);
    savePresentation(next);
    setPosition(at);
    setChunk(part);
    if (mysteries) sendIfLive(buildStep(at, type, mysteries, prayers, lang, style, options, part, nextSequence));
  };

  /** Empty id clears the background. Picking a file puts it on the background layer straight away. */
  const pickBackground = (id: string) => {
    if (!id) {
      dispatch({ type: 'background/clear' });
      return;
    }
    const asset = media.find((m) => String(m.id) === id);
    // Audio plays in the Media Library, so it cannot be a background.
    const frame = asset ? assetFrame(asset) : null;
    if (!frame) return;
    dispatch({ type: 'background/stage', media: frame });
    dispatch({ type: 'background/take' });
  };

  /** Stages a step at a slide and, once the rosary is on screen, takes it straight away. */
  const show = (pos: number, c: number) => {
    const built = frameAt(pos, c);
    if (!built) return;
    revealStep(built.frame);
    // Each step goes straight to the screen once the rosary is on it. The operator does not press Enter every time.
    if (projectorLive.kind === 'rosary') dispatch({ type: 'projector/take' });
  };

  /** Moves to a step, starting at its first slide unless `c` names another. */
  const goTo = (pos: number, c = 0) => {
    const next = Math.min(Math.max(0, pos), total - 1);
    setPosition(next);
    setChunk(c);
    show(next, c);
  };

  /** Slides in the prayer at a step. A step with one slide, or no prayer, has one. */
  const slidesAt = (pos: number) => frameAt(pos, 0)?.frame.part?.total ?? 1;

  /** Where Next or Previous would go: through the parts of a long prayer, then step by step. Null at either end. */
  const neighbour = (delta: 1 | -1) => advance({ position, chunk: (frameAt(position)?.frame.part?.index ?? 1) - 1 }, delta, total, slidesAt);

  /** Next and Previous, from the buttons, the keyboard and a phone alike. */
  const stepSlide = (delta: 1 | -1) => {
    const to = neighbour(delta);
    if (to) goTo(to.position, to.chunk);
  };

  const take = () => {
    const built = frameAt(position);
    if (!built) return;
    dispatch({ type: 'projector/stage', frame: built.frame });
    dispatch({ type: 'projector/take' });
  };

  // Every step the operator makes shows in the floating PREVIEW panel, whose Prev / Next step this deck and whose Send Live takes it.
  const reveal = usePreviewSeat('rosary', {
    step: stepSlide,
    sendLive: take,
    owns: (f) => f.kind === 'rosary',
    style: () => <StyleToolbar style={style} onChange={changeStyle} />,
  });
  /** Stages a step in the PREVIEW panel. Before the rosary is up, the default background it will go up with is staged too, so the panel draws it. */
  const revealStep = (frame: Parameters<typeof reveal>[0]) => {
    reveal(frame);
    const asset = projectorLive.kind === 'rosary' ? undefined : media.find((m) => m.id === presentation.backgroundId);
    const staged = asset ? assetFrame(asset) : null;
    // With the background shown everywhere, staging one would put it on air, so it is left alone.
    if (staged && !everywhere && background.staged?.src !== staged.src) dispatch({ type: 'background/stage', media: staged });
  };

  // Hotkeys: Space and Right advance, Left goes back, Enter takes live. Left and Right step through the slides of a long prayer
  // first. Re-bound each render so they see the current position.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (useUi.getState().paletteOpen) return;
      if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')) return;
      // Buttons and sliders inside the Style popover keep Space and the arrows for themselves.
      if ((e.target as HTMLElement).closest('[data-rosary-style]')) return;
      if (e.key === ' ' || e.key === 'ArrowRight') {
        e.preventDefault();
        pulse('next');
        stepSlide(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        pulse('prev');
        stepSlide(-1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        pulse('take');
        take();
      } else {
        return;
      }
      // A focused button would also activate on Space or Enter, so focus is released after a hotkey.
      if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Quick Jump (Ctrl+K) can open the deck at a section: the introduction, a decade, or the closing prayers. Taken once the text has loaded.
  const pendingJump = useUi((s) => s.pendingFocus);
  useEffect(() => {
    if (pendingJump?.kind !== 'rosary' || !mysteries) return;
    setUi({ pendingFocus: null });
    const decade = /^decade-([1-5])$/.exec(pendingJump.section)?.[1];
    const closing = closingPrayers(sequence)[0];
    const start =
      pendingJump.section === 'intro' ? positionOfIntro()
      : decade ? positionOfDecade(Number(decade), sequence)
      : pendingJump.section === 'closing' && closing ? positionOfClosing(closing, sequence)
      : null;
    if (start !== null) goTo(start);
  }, [pendingJump, mysteries]);

  // The Style popover closes on Escape and on a click anywhere outside it.
  useEffect(() => {
    if (!styleOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('[data-rosary-style], [data-rosary-style-toggle]')) setStyleOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStyleOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [styleOpen]);

  /** The sections a phone can pick: the introduction, each decade, then the closing prayers, with the step each starts at. */
  const remoteSections = () => {
    if (!mysteries) return [];
    const at = stepAt(position, sequence);
    return [
      { label: t('section_intro'), start: positionOfIntro(), current: at.section === 'intro' },
      ...Array.from({ length: DECADES }, (_, i) => i + 1).map((d) => {
        const m = mysteries.find((x) => x.mysteryType === type && x.decadeNumber === d);
        return { label: `${d}. ${m ? localized(lang, m.titleEn, m.titleTl, m.titleCeb).text : ''}`, start: positionOfDecade(d, sequence), current: at.section === 'decade' && at.decade === d };
      }),
      ...closingPrayers(sequence).map((kind) => ({ label: t(`prayer_${kind}`), start: positionOfClosing(kind, sequence), current: at.kind === kind })),
    ];
  };

  // The Remote view mirrors this panel: it shows the step and the sections, and a phone's Next, Previous, number and section taps run here.
  useEffect(() => {
    if (!mysteries) return;
    publishRemotePanel({
      panel: 'rosary',
      title: t('title'),
      step: { index: position, count: total },
      sections: remoteSections().map(({ label, current }) => ({ label, current })),
    });
  }, [position, type, mysteries, prayers, lang, presentation]);
  useEffect(() => () => publishRemotePanel(null), []);
  useEffect(() =>
    registerRemoteHandler((command) => {
      if (command.action === 'step') stepSlide(command.delta);
      else if (command.action === 'jump') goTo(command.index);
      else {
        const target = remoteSections()[command.index];
        if (target) goTo(target.start);
      }
    }),
  );

  if (error) {
    return (
      <div className="p-5">
        <div role="alert" className="rounded-lg border border-danger/50 bg-danger/10 px-4 py-2 text-sm text-danger">{error}</div>
      </div>
    );
  }
  if (!mysteries) return <p className="p-5 text-sm text-muted">{t('loading')}</p>;
  if (mysteries.length === 0) {
    return (
      <div className="p-5">
        <div className={`${CARD} p-8`}>
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-fg">{t('title')}</h1>
          <p className="mt-2 max-w-xl text-fg/70">{t('noData')}</p>
        </div>
      </div>
    );
  }

  const built = frameAt(position);
  if (!built) return null;
  const { frame, fallback } = built;
  const step = stepAt(position, sequence);

  // Sections for the left-hand list: the introduction, each decade, then the closing prayers that are turned on.
  const sections: { key: string; label: string; start: number; active: boolean }[] = [
    { key: 'intro', label: t('section_intro'), start: positionOfIntro(), active: step.section === 'intro' },
    ...Array.from({ length: DECADES }, (_, i) => i + 1).map((d) => {
      const m = mysteries.find((x) => x.mysteryType === type && x.decadeNumber === d);
      return {
        key: `decade-${d}`,
        label: `${d}. ${m ? localized(lang, m.titleEn, m.titleTl, m.titleCeb).text : ''}`,
        start: positionOfDecade(d, sequence),
        active: step.section === 'decade' && step.decade === d,
      };
    }),
    ...closingPrayers(sequence).map((kind) => ({ key: kind, label: t(`prayer_${kind}`), start: positionOfClosing(kind, sequence), active: step.kind === kind })),
  ];

  // The bead tracker, clickable: the whole of the current decade, or the three Hail Marys while the introduction is on them.
  const beads =
    step.section === 'decade' && step.decade !== null
      ? decadeTracker(step.decade, sequence).map((b) => ({ ...b, name: b.kind === 'hail_mary' ? t('beadOf', { n: b.label }) : t(`prayer_${b.kind}`) }))
      : step.section === 'intro' && step.kind === 'hail_mary'
        ? Array.from({ length: INTRO_BEADS }, (_, i) => ({ position: beadPosition(step, i + 1, sequence), label: String(i + 1), name: t('introBeadOf', { n: i + 1 }) }))
        : [];
  const previewStyle = sanitizeTextStyle(style);
  const bgSelected = media.find((m) => m.src === background.live?.src);

  const progress = Math.round(((position + 1) / total) * 100);
  const isLive = projectorLive.kind === 'rosary';
  const part = frame.part;
  const nextTo = neighbour(1);
  const nextText = nextTo ? frameAt(nextTo.position, nextTo.chunk)?.frame : null;
  const upNext = nextText ? (nextText.prayer && nextTo?.position !== position ? nextText.prayer : nextText.text).split(/\s+/).slice(0, 6).join(' ') + '…' : '';
  const sectionLabel = frame.decade ? `${frame.section} · ${frame.decade}` : frame.section;

  return (
    <section aria-labelledby="rosary-heading" className="flex flex-col gap-5 p-5 pb-6 short:gap-3 short:py-3">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-sm font-semibold tracking-wider text-accent uppercase">{t('eyebrow')}</div>
          <h1 id="rosary-heading" className="font-display mt-1 text-4xl leading-tight font-extrabold tracking-tight text-fg xl:text-[44px] short:mt-0 short:text-3xl">{t('title')}</h1>
          <p className="mt-1 text-sm text-fg/70 short:hidden">{t('subtitle')}</p>
        </div>

        {/* The deck's own language. It starts in the app language and does not change the sidebar. */}
        <div role="group" aria-label={t('title')} className="flex items-center gap-1 rounded-lg border border-line bg-panel p-1">
          {LANGUAGES.map((l) => (
            <button
              key={l}
              type="button"
              aria-pressed={lang === l}
              onClick={() => changeLanguage(l)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold uppercase transition ${
                lang === l ? 'bg-accent text-on-accent' : 'text-muted hover:bg-fg/10 hover:text-fg'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </header>

      <div className="grid items-start gap-5 min-[1000px]:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[18rem_minmax(0,1fr)] short:gap-3">
        {/* From 1000px the controls are a column the height of the window: Mysteries, Prayers and Background keep their size and only the
            Sections list scrolls inside its card, so all four stay in view on a 768px laptop (614px at 125% scaling). */}
        <aside className="flex flex-col gap-2.5 short:gap-1.5 min-[1000px]:sticky min-[1000px]:top-2 min-[1000px]:max-h-[calc(100vh-11rem)]">
          <div className={SIDE_CARD}>
            <h2 className={`${LABEL} mb-1`}>{t('setHeading')}</h2>
            <div role="tablist" className="flex flex-col gap-0.5">
              {MYSTERY_TYPES.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={type === m}
                  onClick={() => changeType(m)}
                  className={`focus-inset flex items-center justify-between gap-2 rounded-lg border-l-[3px] px-3 py-1 text-left text-sm font-semibold transition short:py-0.5 ${
                    type === m
                      ? 'border-accent bg-gradient-to-r from-accent/20 to-accent/5 text-accent'
                      : 'border-transparent text-fg/80 hover:bg-fg/[0.06] hover:text-fg'
                  }`}
                >
                  <span>{t(`set_${m}`)}</span>
                  {m === todaySet && (
                    <span className="shrink-0 rounded-full border border-accent/50 bg-accent/15 px-2 py-0.5 text-[10px] font-extrabold tracking-wider text-accent uppercase">
                      {t('todaySet')}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          <div className={SIDE_CARD}>
            <h2 className={`${LABEL} mb-1`}>{t('optionsHeading')}</h2>
            <div className="flex flex-col gap-1">
              {([['fatima', 'includeFatima'], ['litany', 'includeLitany']] as const).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center gap-2 text-sm text-fg/85">
                  <input
                    type="checkbox"
                    checked={presentation[key]}
                    onChange={(e) => {
                      changePrayers({ [key]: e.target.checked });
                      // Space and the arrows are the deck's keys, so the box does not keep the focus.
                      e.target.blur();
                    }}
                    className="size-4 shrink-0 accent-accent"
                  />
                  {t(label)}
                </label>
              ))}
              {presentation.litany && !sequence.litany && (
                <button
                  type="button"
                  onClick={() => setUi({ view: 'settings', settingsSection: 'rosary' })}
                  className="ml-6 w-fit text-left text-xs text-warn underline underline-offset-2 hover:brightness-125"
                >
                  {t('litanyHint')}
                </button>
              )}
            </div>
          </div>

          <div className={`${SIDE_CARD_BASE} flex min-h-[7.5rem] min-w-0 shrink flex-col`}>
            <h2 className={`${LABEL} mb-1 shrink-0`}>{t('sectionsHeading')}</h2>
            <ol className="flex min-h-0 flex-col gap-0.5 min-[1000px]:overflow-y-auto" data-testid="rosary-sections">
              {sections.map((s, index) => {
                // A section is finished once the next one has begun.
                const done = !s.active && position >= (sections[index + 1]?.start ?? Number.POSITIVE_INFINITY);
                return (
                  <li key={s.key}>
                    <button
                      type="button"
                      aria-current={s.active ? 'step' : undefined}
                      onClick={() => goTo(s.start)}
                      className={`focus-inset flex w-full items-center gap-2 rounded-lg border-l-[3px] px-3 py-1 text-left text-sm transition short:py-0.5 ${
                        s.active
                          ? 'border-accent bg-gradient-to-r from-accent/20 to-accent/5 font-semibold text-accent'
                          : 'border-transparent text-fg/80 hover:bg-fg/[0.06] hover:text-fg'
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate">{s.label}</span>
                      {done && <Check size={14} className="shrink-0 text-ok" aria-hidden />}
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className={SIDE_CARD}>
            <h2 className={`${LABEL} mb-1`}>{t('backgroundHeading')}</h2>
            {media.length === 0 ? (
              <p className="text-xs text-muted">{t('mediaEmpty')}</p>
            ) : (
              <select
                aria-label={t('backgroundHeading')}
                value={bgSelected ? String(bgSelected.id) : ''}
                onChange={(e) => pickBackground(e.target.value)}
                className="h-9 w-full rounded-lg border border-fg/15 bg-panel-2 px-2 text-sm text-fg outline-none focus:border-accent focus:ring-1 focus:ring-accent/40"
              >
                <option value="">{t('backgroundNone')}</option>
                {media.map((m) => (
                  <option key={m.id} value={m.id}>{m.filename}</option>
                ))}
              </select>
            )}
          </div>
        </aside>

        <section className={`${CARD} @container flex min-w-0 flex-col gap-5 p-6 short:gap-3 short:p-4`}>
          {/* Where the prayer is: the section, how far through the whole rosary, and whether it is on the screen. */}
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={LABEL}>{sectionLabel}</span>
              <div className="flex items-center gap-3">
                <span className="text-xs text-muted tabular-nums">{t('stepOf', { n: position + 1, total: total })}</span>
              </div>
            </div>
            <div
              role="progressbar"
              aria-label={t('title')}
              aria-valuemin={1}
              aria-valuemax={total}
              aria-valuenow={position + 1}
              className="h-1.5 overflow-hidden rounded-full bg-fg/10"
            >
              <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${progress}%` }} />
            </div>
          </div>

          {frame.mystery && (
            <div>
              <h2 className="text-3xl leading-tight font-bold tracking-tight text-fg">{frame.mystery}</h2>
              {frame.scripture && (
                <p className="mt-1 text-sm text-muted">
                  {t('scripture')}: {frame.scripture}
                </p>
              )}
            </div>
          )}

          <div className="grid items-start gap-4">
            {/* The card carries the slide's background colour, face, colour and alignment. */}
            {/* The operator text is a fixed size and scrolls inside its card. The chosen font size applies only to the projector and mirror. */}
            <div
              className="flex min-h-[260px] max-h-[52vh] flex-col justify-center overflow-y-auto rounded-[10px] border border-fg/15 bg-panel-2 px-8 py-10 short:min-h-[150px] short:max-h-[34vh] short:px-6 short:py-5"
              style={{ backgroundColor: previewStyle?.bgColor }}
            >
              <p className="mb-3 text-[11px] font-semibold tracking-wider text-accent uppercase short:mb-1.5">{frame.prayer}</p>
              <p
                className="slide-face text-3xl leading-relaxed whitespace-pre-line text-fg"
                style={{
                  color: previewStyle?.textColor,
                  fontFamily: fontCss(previewStyle),
                  textAlign: previewStyle?.textAlign,
                }}
              >
                {frame.text || t('noText')}
              </p>
              {fallback && <p className="mt-3 text-xs text-muted">{t('fallbackNote')}</p>}
              {upNext && <p className="mt-6 truncate text-xs text-muted short:mt-2">Up next: {upNext}</p>}
            </div>
          </div>

          {/* A long prayer is shown in parts: one pill for each. Next and Previous walk through them. */}
          {part && (
            <div className="flex flex-col items-center gap-2">
              <span className="text-xs font-bold text-accent tabular-nums">{t('partOf', { n: part.index, total: part.total })}</span>
              <div role="group" aria-label={t('partOf', { n: part.index, total: part.total })} className="flex flex-wrap justify-center gap-2">
                {Array.from({ length: part.total }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-label={t('partOf', { n, total: part.total })}
                    aria-current={n === part.index ? 'step' : undefined}
                    onClick={() => goTo(position, n - 1)}
                    className={pill(n === part.index, n < part.index)}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          )}

          {beads.length > 0 && (
            <div className="flex flex-col items-center gap-2">
              <span className={LABEL}>{step.section === 'intro' ? t('prayer_hail_mary') : t('trackerHeading')}</span>
              <div role="group" aria-label={step.section === 'intro' ? t('prayer_hail_mary') : t('trackerHeading')} className="flex flex-wrap justify-center gap-2">
                {beads.map((b) => (
                  <button
                    key={b.position}
                    type="button"
                    aria-label={b.name}
                    title={b.name}
                    aria-current={b.position === position ? 'step' : undefined}
                    onClick={() => goTo(b.position)}
                    className={pill(b.position === position, b.position < position)}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Moving through the rosary. Next is the key used most. Once live, Take Live becomes the status and Clear sits beside it. */}
          <div
            data-testid="rosary-actions"
            className="sticky bottom-0 z-10 -mx-6 -mb-6 mt-auto flex flex-wrap items-center gap-3 rounded-b-[10px] border-t border-line bg-panel px-6 py-3 short:-mx-4 short:-mb-4 short:gap-2 short:px-4 short:py-2"
          >
            <button type="button" onClick={() => stepSlide(-1)} disabled={!neighbour(-1)} aria-keyshortcuts="ArrowLeft" className={`${button} h-11 short:h-10 ${flash === 'prev' ? FLASHED : ''}`}>
              <ChevronLeft size={15} aria-hidden /> {t('previous')}
            </button>
            <button type="button" onClick={() => stepSlide(1)} disabled={!neighbour(1)} aria-keyshortcuts="Space ArrowRight" className={`${button} h-11 px-6 short:h-10 ${flash === 'next' ? FLASHED : ''}`}>
              {t('next')} <ChevronRight size={15} aria-hidden />
            </button>
            {isLive ? (
              <>
                <span
                  role="status"
                  className={`flex h-11 items-center gap-2 rounded-md border px-5 text-xs font-extrabold tracking-wider uppercase transition short:h-10 ${
                    paused ? 'border-warn/60 bg-warn/15 text-warn' : 'border-ok/60 bg-ok/15 text-ok'
                  } ${flash === 'take' ? 'scale-[0.96] ring-2 ring-accent' : ''}`}
                >
                  <span className={`size-2 rounded-full ${paused ? 'bg-warn' : 'animate-pulse bg-ok'}`} aria-hidden />
                  {paused ? t('paused') : t('following')}
                </span>
                <button type="button" onClick={() => dispatch({ type: 'projector/clear' })} className={`${button} h-11 short:h-10`}>
                  <MonitorX size={15} aria-hidden /> {t('clearScreen')}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={take}
                aria-keyshortcuts="Enter"
                className={`flex h-11 items-center gap-2 rounded-md border border-accent bg-accent px-5 text-xs font-extrabold tracking-wider text-on-accent uppercase shadow-md transition hover:brightness-110 short:h-10 ${flash === 'take' ? 'scale-[0.96] ring-2 ring-fg brightness-125' : ''}`}
              >
                <Presentation size={15} aria-hidden /> {t('takeLive')}
              </button>
            )}
            {/* Back to the first introductory prayer, ready for the next rosary. A live projector follows, as with any step. */}
            <button type="button" onClick={() => goTo(positionOfIntro())} disabled={position === 0 && chunk === 0} className={`${button} h-11 short:h-10`}>
              <RotateCcw size={15} aria-hidden /> {t('reset')}
            </button>
            {/* The slide style is set once and kept, so it opens as a popover over the stage instead of pushing the buttons down. */}
            <div className="relative">
              <button
                type="button"
                data-rosary-style-toggle
                aria-expanded={styleOpen}
                aria-controls="rosary-style-popover"
                onClick={() => setStyleOpen((o) => !o)}
                className={`${button} h-11 short:h-10 ${styleOpen ? '!border-accent !text-accent' : ''}`}
              >
                {t('styleHeading')} <ChevronDown size={15} className={`transition ${styleOpen ? 'rotate-180' : ''}`} aria-hidden />
              </button>
              {styleOpen && (
                <div
                  id="rosary-style-popover"
                  role="group"
                  aria-label={t('styleHeading')}
                  data-rosary-style
                  data-no-drag-scroll
                  className="absolute bottom-full left-0 z-30 mb-2 flex max-h-[min(60vh,26rem)] w-[min(28rem,calc(100vw-3rem))] flex-col gap-3 overflow-y-auto rounded-[10px] border border-line-strong bg-surface p-3 shadow-2xl"
                >
                  <StyleToolbar style={style} onChange={changeStyle} />
                  <ColorField
                    label={t('backgroundColor')}
                    prefix={t('backgroundColor')}
                    value={style.bgColor}
                    presets={BACKGROUND_COLORS}
                    onChange={(hex) => changeStyle({ bgColor: hex })}
                    clearLabel={t('noColor')}
                    hint={bgSelected ? 'Background image active' : undefined}
                  />
                </div>
              )}
            </div>
            {/* A system face, so the two arrows stay clearly arrows at this size. */}
            <p className="ml-auto text-xs text-faint max-[1279px]:hidden" style={{ fontFamily: 'var(--font-sans), "Segoe UI Symbol"' }}>{t('hotkeys')}</p>
          </div>

        </section>
      </div>
    </section>
  );
}
