import { useEffect, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { HelpCircle, Pencil } from 'lucide-react';
import { useLive } from '../../live/store';
import { LowerThirdStage } from '../../output/LowerThirdView';
import { lyricBottomOf } from '../../../shared/lyric-area.js';
import { useGoLiveT } from '../strings';
import { EYEBROW, MONITOR } from './styles';

interface Props {
  /** The slide on air, drawn by the console with the projector's own components (PwSlideFace, FramePreview). */
  program: ReactNode;
  /** "Slide 03 of 12" over the program monitor, or null for an item of one slide. */
  counter: string | null;
  /** The slide Next puts up, or null at the end of the lineup. */
  next: ReactNode | null;
  /** The caption under the next monitor: "Up next: …", or the last-slide note. */
  upNext: string;
  /** Push Next: puts the next slide on screen (the link, and a click on the next monitor). Null when there is no next slide. */
  onPushNext: (() => void) | null;
  /** Next Segment: jumps to the first slide of the upcoming segment. Null when there is none. */
  onNextSegment?: (() => void) | null;
  /** Under the welcome screen the program monitor shows the slide waiting under it, with this note. */
  coverNote?: string | null;
  /** Edit Live Slide: opens the Output Preview Editor on the slide on air. Null when it has nothing to edit. */
  onEditLive?: (() => void) | null;
  /** Edit over the next monitor: the editor on the slide Next puts up. Null when there is none in this item. */
  onEditNext?: (() => void) | null;
  /** The operator's own cue note on the slide on air (the editor's Operator Cue Notes), shown under the monitor only. */
  cueNote?: string | null;
  /** The monitors' box, for the floating mini screen, which docks once it has scrolled out of sight. */
  boxRef?: Ref<HTMLDivElement>;
}

const LINK =
  'inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-line bg-panel-2 px-2 text-[11px] font-semibold text-fg/85 transition hover:border-accent/60 hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none';
const PUSH =
  'inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-accent/60 bg-accent/10 px-2 text-[11px] font-bold text-accent transition hover:bg-accent/20 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none';

/** The "? Shortcuts" trigger in the program header: the key legend opens in a popover, one chip per shortcut. Escape or a click outside closes it. */
function ShortcutsPopover() {
  const t = useGoLiveT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="true" className={LINK}>
        <HelpCircle size={11} aria-hidden />
        {t('consoleShortcutsBtn')}
      </button>
      {open && (
        <ul aria-label={t('consoleShortcuts')} className="absolute top-full right-0 z-30 mt-1 flex w-64 flex-col gap-1 rounded-lg border border-fg/20 bg-surface p-2 shadow-2xl">
          {t('consoleShortcuts')
            .split(' · ')
            .map((part) => (
              <li key={part} className="rounded-md border border-line bg-canvas/60 px-2 py-1 text-[11px] text-muted">
                {part}
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The two stage monitors: CURRENT SLIDE · PROGRAM (7 parts) and NEXT SLIDE · PREVIEW (5 parts), side by side on a wide console and stacked on
 * a narrow one. The program monitor shows what the congregation sees: STAGE BLACKOUT ACTIVE under Blackout, LYRICS HIDDEN under Hide Text,
 * and the lower third's band in place while one is on air. A click on the next monitor (or Push Next) puts that slide up.
 */
export function StageMonitors({
  program,
  counter,
  next,
  upNext,
  onPushNext,
  onNextSegment = null,
  coverNote = null,
  onEditLive = null,
  onEditNext = null,
  cueNote = null,
  boxRef,
}: Props) {
  const t = useGoLiveT();
  const blackout = useLive((s) => s.state.projector.live.kind === 'blackout');
  const hidden = useLive((s) => s.state.projector.textHidden === true);
  const band = useLive((s) => s.state.lowerThird.live);
  const lyricBottom = useLive((s) => lyricBottomOf(s.state.projector.live));
  return (
    <div ref={boxRef} className="@container/monitors" data-stage-monitors>
      <div className="grid grid-cols-1 gap-4 @2xl/monitors:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <figure className="flex min-w-0 flex-col gap-2">
          <figcaption className="flex items-center justify-between gap-2">
            {/* The title never truncates: the label is short, and the counter is a pill beside it. The buttons wrap under it first. */}
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className={`${EYEBROW} shrink-0 whitespace-nowrap text-accent`}>{t('consoleCurrentSlide')}</span>
              {counter && (
                <span data-slide-counter className="rounded-full border border-line bg-panel-2 px-2 py-px font-mono text-[11px] text-muted tabular-nums">
                  {counter}
                </span>
              )}
            </span>
            <span className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
              <ShortcutsPopover />
              {onEditLive && (
                <button type="button" onClick={onEditLive} title={t('consoleEditLiveTip')} aria-keyshortcuts="E" className={LINK}>
                  <Pencil size={11} aria-hidden />
                  {t('consoleEditLive')}
                </button>
              )}
            </span>
          </figcaption>
          <div className={MONITOR} data-program-monitor>
            {program}
            {band && !blackout && (
              <div aria-hidden className="slide-face pointer-events-none absolute inset-0 z-20 [container-type:size]">
                <LowerThirdStage value={band} lyricBottomShare={lyricBottom} />
              </div>
            )}
            {blackout ? (
              <div
                role="status"
                className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-1 bg-black text-center text-xs font-bold text-danger"
              >
                <span>{t('consoleBlackoutOverlay')}</span>
                <span className="text-[11px] font-medium text-white/70">{t('consoleOverlayRestore', { key: 'B' })}</span>
              </div>
            ) : hidden ? (
              <div
                role="status"
                className="absolute inset-x-0 top-0 z-30 flex items-center justify-center gap-2 bg-black/80 px-2 py-1 text-center text-[11px] font-bold text-warn"
              >
                <span>{t('consoleHiddenOverlay')}</span>
                <span className="font-medium text-white/70">{t('consoleOverlayRestore', { key: 'H' })}</span>
              </div>
            ) : null}
            {coverNote && !blackout && (
              <span className="absolute top-1.5 left-1.5 z-30 rounded-full bg-black/80 px-2 py-0.5 text-[10px] font-bold text-white">
                {coverNote}
              </span>
            )}
          </div>
          {cueNote && (
            <p className="rounded-md border border-accent/30 bg-accent/10 px-2 py-1 text-[11px] text-accent" data-cue-note>
              {t('consoleCueNote', { text: cueNote })}
            </p>
          )}
        </figure>
        <figure className="flex min-w-0 flex-col gap-2">
          <figcaption className="flex items-center justify-between gap-2">
            <span className={`${EYEBROW} shrink-0 whitespace-nowrap text-muted`}>{t('consoleNextSlide')}</span>
            <span className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
              {onEditNext && (
                <button type="button" onClick={onEditNext} title={t('consoleEditNextTip')} className={LINK}>
                  <Pencil size={11} aria-hidden />
                  {t('consoleEditNext')}
                </button>
              )}
              {onNextSegment && (
                <button type="button" onClick={onNextSegment} title={t('consoleNextSegmentTip')} className={PUSH}>
                  {t('consoleNextSegment')}
                </button>
              )}
            </span>
          </figcaption>
          {next ? (
            <button
              type="button"
              onClick={onPushNext ?? undefined}
              disabled={!onPushNext}
              aria-label={`${t('consolePushNext')} ${upNext}`}
              className={`${MONITOR} block cursor-pointer text-left transition hover:border-accent/60 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:cursor-default`}
            >
              <span className="pointer-events-none absolute inset-0">{next}</span>
            </button>
          ) : (
            <div className="grid aspect-video w-full place-items-center rounded-lg border border-dashed border-line p-3 text-center text-sm text-muted">
              {t('consoleEndOfRun')}
            </div>
          )}
          {/* One line, cut with an ellipsis: a long verse or title never runs past the card. The whole text is in its tooltip. */}
          <p className="block max-w-full truncate overflow-hidden text-[11px] text-ellipsis whitespace-nowrap text-muted" title={upNext}>
            {upNext}
          </p>
        </figure>
      </div>
    </div>
  );
}
