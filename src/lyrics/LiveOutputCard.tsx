import { MonitorOff, Projector } from 'lucide-react';
import type { Frame } from '../../shared/live.js';
import { lyricsOnAir } from '../../shared/lyrics-live.js';
import { useLive } from '../live/store';
import { FramePreview, SplitOrigin } from '../output/ProjectorView';
import type { LyT } from './strings';

/**
 * The Song Lyrics status badge in the page header: 🔴 LIVE with the song's title while a song stanza is on the projector, Blackout while it is held
 * behind a blackout, Ready while the projector output is switched off, and Standby when no song is on air.
 */
export function LiveStatusBadge({ t }: { t: LyT }) {
  const projector = useLive((s) => s.state.projector);
  const outputOn = useLive((s) => s.state.outputs.projector);
  const song = lyricsOnAir(projector);
  const frame = song?.blackout ? projector.beforeBlackout : projector.live;
  const title = frame?.kind === 'lyrics' ? frame.title : '';
  const state = !song ? 'standby' : song.blackout ? 'blackout' : outputOn ? 'live' : 'ready';
  const tone = {
    live: 'border-danger bg-crimson text-white shadow-[0_0_18px_color-mix(in_oklab,var(--color-danger)_45%,transparent)]',
    blackout: 'border-warn/70 bg-warn/15 text-warn',
    ready: 'border-warn/60 bg-panel-2 text-warn',
    standby: 'border-fg/15 bg-panel-2 text-fg/70',
  }[state];
  const label = { live: t('statusLive'), blackout: t('statusBlackout'), ready: t('statusReady'), standby: t('statusStandby') }[state];
  return (
    <div role="status" aria-live="polite" data-live-state={state} className={`flex h-10 max-w-full min-w-0 items-center gap-2 rounded-full border px-4 text-xs font-extrabold tracking-wider uppercase ${tone}`}>
      <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${state === 'live' ? 'animate-pulse bg-white' : state === 'standby' ? 'bg-fg/40' : 'bg-warn'}`} />
      <span className="shrink-0">{label}</span>
      {title && state !== 'standby' && <span className="min-w-0 truncate font-semibold tracking-normal normal-case opacity-90">· {title}</span>}
    </div>
  );
}

/**
 * The 16:9 preview in Live Cues, drawn by the projector's own renderer, so the text case, Balance lines and the text size show as they will on
 * screen. It shows what the projector shows now; given a `staged` frame, it shows that one instead, marked as not on screen. While the screen
 * is black it shows the slide held behind the blackout, dimmed, so the operator still knows their place.
 */
export function LiveOutputCard({ t, staged = null }: { t: LyT; staged?: Frame | null }) {
  const projector = useLive((s) => s.state.projector);
  const outputOn = useLive((s) => s.state.outputs.projector);
  const blackout = !staged && projector.live.kind === 'blackout';
  const frame = staged ?? (blackout ? projector.beforeBlackout : projector.live);
  const shown = frame && frame.kind !== 'idle' && frame.kind !== 'blackout' ? frame : null;
  const live = !staged && outputOn && !blackout && shown !== null;
  const label = staged ? t('stagedPreview') : t('outputPreview');

  return (
    <section aria-label={label} aria-live="polite" className="border-b border-line p-3 short:p-1.5">
      <div className="mb-1.5 flex items-center gap-2">
        {blackout ? <MonitorOff size={13} className="text-warn" aria-hidden /> : <Projector size={13} className={live ? 'text-danger' : 'text-muted'} aria-hidden />}
        <span className="text-[10px] font-bold tracking-wider text-muted uppercase">{label}</span>
        {live && <span aria-hidden className="ml-auto size-2 animate-pulse rounded-full bg-danger shadow-[0_0_6px_var(--color-danger)]" />}
      </div>
      {blackout && <p className="mb-1 text-[11px] font-semibold text-warn">{t('outputBlack')}</p>}
      <div
        className={`mx-auto aspect-video w-full max-w-sm [@media(max-height:900px)]:!max-w-40 overflow-hidden rounded-lg border bg-black shadow-inner ${live ? 'border-danger/60 ring-1 ring-danger/30' : 'border-fg/15'} ${
          blackout ? 'opacity-60' : ''
        }`}
      >
        {shown ? <SplitOrigin.Provider value="lyrics"><FramePreview frame={shown} /></SplitOrigin.Provider> : <p className="grid h-full place-items-center px-4 text-center text-xs text-white/70">{t('outputIdle')}</p>}
      </div>
    </section>
  );
}
