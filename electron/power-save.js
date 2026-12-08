// Keeps the booth laptop's screen awake while a service is on.
//
// A parish laptop on battery settings dims and then sleeps its displays after a few idle minutes. During a homily nobody touches the
// keyboard, so without this the laptop would turn off the projector in the middle of Mass. Electron's powerSaveBlocker
// ('prevent-display-sleep') holds the displays on. It is held only while it is needed, so the laptop still sleeps normally the rest of the week.

/**
 * True while the displays must stay on: the projector output is open, a Praise & Worship session is on air, or the Holy Mass holds the
 * projector (Blackout and the welcome screen over a running Mass count, because the service is still going).
 */
export function wantsDisplayAwake(state) {
  if (!state || typeof state !== 'object') return false;
  if (state.outputs?.projector === true) return true;
  if (state.pw?.onAir === true) return true;
  return state.projector?.source === 'MASS_QUEUE' && Number(state.queueCursor) >= 0;
}

/**
 * Holds or releases one 'prevent-display-sleep' blocker. `update(wanted)` is safe to call on every state change: it starts a blocker only
 * when none is held, and stops only the one it started. `dispose()` releases it for good (the app is quitting).
 */
export function createDisplaySleepGuard(blocker, { log = console } = {}) {
  let id = null;
  let disposed = false;

  const held = () => id !== null && (typeof blocker.isStarted !== 'function' || blocker.isStarted(id));

  const release = () => {
    if (id === null) return;
    const was = id;
    id = null;
    try {
      if (typeof blocker.isStarted !== 'function' || blocker.isStarted(was)) blocker.stop(was);
      log.info?.('[power] display sleep allowed again');
    } catch (err) {
      log.warn?.(`[power] could not release the display sleep blocker: ${err?.message ?? err}`);
    }
  };

  return {
    /** Holds the displays on when `wanted`, lets them sleep otherwise. Returns whether a blocker is held now. */
    update(wanted) {
      if (disposed) return false;
      if (wanted) {
        if (held()) return true;
        id = null;
        try {
          id = blocker.start('prevent-display-sleep');
          log.info?.('[power] keeping the displays awake while the service is live');
        } catch (err) {
          id = null;
          log.warn?.(`[power] could not keep the displays awake: ${err?.message ?? err}`);
        }
        return id !== null;
      }
      release();
      return false;
    },
    active: held,
    dispose() {
      release();
      disposed = true;
    },
  };
}
