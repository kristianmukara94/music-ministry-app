import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { create } from 'zustand';
import type { Frame } from '../../shared/live.js';
import { REVEAL_STAGED_UI } from '../../shared/preview-mode.js';
import { setUi } from '../state/ui';
import { dispatch } from './store';

/**
 * The one channel every module previews through. A module stages its 16:9 slide with `reveal`, which opens the floating PREVIEW panel on the
 * staged view. The module also says how its own state follows the panel: `step` moves its slide when the panel's Prev / Next are used, and
 * `sendLive` puts its slide on air in the module's own way. A module with neither is stepped and sent as a plain staged frame.
 */
export interface PreviewOwnerImpl {
  /** Moves the module's own slide (and the live one, when the module has the screen). */
  step?: (delta: 1 | -1) => void;
  /** Takes the module's slide live, as its own Go Live does. */
  sendLive?: () => void;
  /** Whether a frame (staged or on air) is the module's, so Prev / Next / Send Live use its handlers and not the generic projector's. */
  owns?: (frame: Frame) => boolean;
  /** The module's slide style controls, drawn inside the panel. */
  style?: () => ReactNode;
}

export interface PreviewOwner {
  id: string;
  /** The latest implementation: the module keeps it current on every render. */
  impl: () => PreviewOwnerImpl;
}

export const usePreviewOwner = create<{ owner: PreviewOwner | null }>(() => ({ owner: null }));

/** Stages a frame and points the PREVIEW panel at it. The panel is never opened here: that is the top-bar Preview toggle's job. */
export function revealStaged(frame: Frame, owner: PreviewOwner | null = null) {
  dispatch({ type: 'projector/stage', frame });
  usePreviewOwner.setState({ owner });
  setUi({ ...REVEAL_STAGED_UI });
}

/**
 * A module's seat on the PREVIEW panel. Returns `reveal(frame)`; the module's handlers are read fresh on every call, so the panel never
 * steps or sends with an old closure. The seat is given up when the module unmounts.
 */
export function usePreviewSeat(id: string, impl: PreviewOwnerImpl) {
  const latest = useRef(impl);
  latest.current = impl;
  const owner = useRef<PreviewOwner>({ id, impl: () => latest.current });
  useEffect(
    () => () => {
      if (usePreviewOwner.getState().owner === owner.current) usePreviewOwner.setState({ owner: null });
    },
    [],
  );
  return useCallback((frame: Frame) => revealStaged(frame, owner.current), []);
}
