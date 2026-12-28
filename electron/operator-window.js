// The size rules of the operator console's window. No Electron import, so they are tested under plain Node.

/** The smallest console the layout is made for: half of a Full HD screen at 100% scaling. */
export const OPERATOR_MIN = Object.freeze({ width: 960, height: 640 });

/**
 * The minimum size for the display the window is on. A 1366x768 laptop at 125% scaling has a work area of about 1093x574: a window that may
 * not be smaller than 640 would put its lower edge, and the buttons there, behind the taskbar. So the minimum is never larger than the work area.
 */
export function operatorMinimum(workArea) {
  const within = (want, have) => (Number.isFinite(have) && have > 0 ? Math.min(want, Math.floor(have)) : want);
  return [within(OPERATOR_MIN.width, workArea?.width), within(OPERATOR_MIN.height, workArea?.height)];
}

/** Keeps the minimum right as the window is moved to a screen of another size or scaling. */
export function followDisplayMinimum(win, screen) {
  let last = '';
  const apply = () => {
    if (win.isDestroyed() || win.isMinimized()) return;
    const [width, height] = operatorMinimum(screen.getDisplayMatching(win.getBounds()).workArea);
    if (last === `${width}x${height}`) return;
    last = `${width}x${height}`;
    win.setMinimumSize(width, height);
  };
  apply();
  win.on('moved', apply);
  screen.on('display-metrics-changed', apply);
  win.once('closed', () => screen.removeListener('display-metrics-changed', apply));
  return apply;
}
