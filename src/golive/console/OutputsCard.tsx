import type { ReactNode } from 'react';
import { MonitorOff, Tag } from 'lucide-react';
import { useLive } from '../../live/store';
import { ProjectorView } from '../../output/ProjectorView';
import { LowerThirdStage } from '../../output/LowerThirdView';
import { lyricBottomOf } from '../../../shared/lyric-area.js';
import { DetachMonitorButton } from '../../components/DetachMonitorButton';
import { usePwT } from '../../praise-worship/strings';
import { useGoLiveT } from '../strings';
import { CARD, MONITOR } from './styles';

/** The quiet placeholder a monitor shows while its output is off: an icon and a short line, never a blank or tinted box. */
function OffFace({ icon: Icon, text }: { icon: typeof Tag; text: string }) {
  return (
    // Opaque (surface-2, not the glass panel-2): the frame still held underneath must not show through the Off face.
    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-1.5 bg-surface-2 px-3 text-center text-xs text-muted">
      <Icon size={18} aria-hidden className="text-faint" />
      {text}
    </div>
  );
}

/**
 * The console's footer strip, one row under Jump to Cue: compact live-status tiles for what the congregation and the livestream see, then
 * the caller's NEXT UP and PREFLIGHT cells (children), so the whole console fits one desktop viewport. Shared by the Praise & Worship and Holy
 * Mass consoles. An output that is off says so on a neutral face instead of showing an empty black or tinted frame.
 */
export function OutputsCard({ titleId, children }: { titleId: string; children?: ReactNode }) {
  const tp = usePwT();
  const tg = useGoLiveT();
  const projectorOn = useLive((s) => s.state.outputs.projector);
  const band = useLive((s) => s.state.lowerThird.live);
  const lyricBottom = useLive((s) => lyricBottomOf(s.state.projector.live));
  return (
    <section aria-labelledby={titleId} className={`${CARD} @container/outputs flex flex-wrap items-stretch gap-x-4 gap-y-3 px-4 py-2.5`}>
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-[11px] font-bold tracking-wider text-muted uppercase">
            {tp('outputs')}
          </h2>
          <DetachMonitorButton />
        </div>
        <div className="flex gap-2.5">
          <figure className="flex w-32 min-w-0 flex-col gap-1">
            <figcaption title={tp('congregation')} className="flex min-w-0 items-center gap-1 text-[11px] text-muted">
              <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${projectorOn ? 'bg-ok' : 'bg-faint'}`} />
              <span className="min-w-0 truncate">{tp('congregation')}</span>
            </figcaption>
            <div className={MONITOR}>
              <ProjectorView mirror embedded />
              {!projectorOn && <OffFace icon={MonitorOff} text={tg('consoleStatusOffAir')} />}
            </div>
          </figure>
          <figure className="flex w-32 min-w-0 flex-col gap-1">
            <figcaption title={tp('livestream')} className="flex min-w-0 items-center gap-1 text-[11px] text-muted">
              <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${band ? 'bg-ok' : 'bg-faint'}`} />
              <span className="min-w-0 truncate">{tp('livestream')}</span>
            </figcaption>
            {band ? (
              <div data-theme="default" className={MONITOR}>
                <LowerThirdStage value={band} lyricBottomShare={lyricBottom} />
              </div>
            ) : (
              <div className={MONITOR}>
                <OffFace icon={Tag} text={`${tp('lowerThirdToggle')}: ${tp('off')}`} />
              </div>
            )}
          </figure>
        </div>
      </div>
      {children}
    </section>
  );
}

/** A NEXT UP or PREFLIGHT cell of the footer strip: a divider on its left, then its content. */
export function FooterCell({ children, labelledBy }: { children: ReactNode; labelledBy: string }) {
  return (
    <section aria-labelledby={labelledBy} className="flex min-w-[10rem] flex-1 flex-col justify-center gap-0.5 border-l border-line pl-4">
      {children}
    </section>
  );
}
