import { countdownClock, type CountdownFrame } from '../../shared/countdown.js';
import { useNow } from '../operator/useNow';

/**
 * The pre-Mass countdown: its title over a large clock, with no background of its own, so the live background shows through. Sizes are
 * shares of the slide's width, so the projector, the mirror, the previews and the builder all draw the same picture. At zero it holds 00:00
 * until the operator moves on.
 */
export function CountdownFace({ frame }: { frame: CountdownFrame }) {
  const now = useNow().getTime();
  return (
    <div role="timer" aria-live="off" className="slide-face flex flex-col items-center gap-[1.5cqw] px-[6cqw] text-center text-white [text-shadow:0_0.2cqw_1cqw_rgba(0,0,0,0.85)]">
      <p data-slide-words className="max-w-[86cqw] text-[3.6cqw] leading-tight font-semibold tracking-[0.04em] text-balance">
        {frame.title}
      </p>
      <p className="text-[13cqw] leading-none font-bold tabular-nums">{countdownClock(frame, now)}</p>
    </div>
  );
}
