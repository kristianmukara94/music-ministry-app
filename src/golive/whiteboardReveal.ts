/**
 * Whiteboard slides, one click from the transport bar. The card lives at the foot of the Go Live page, so the Whiteboard pill asks it to open
 * and scroll into view rather than the operator hunting for it mid-service.
 */
const EVENT = 'apcc:whiteboard-reveal';

export function revealWhiteboard(): void {
  window.dispatchEvent(new Event(EVENT));
}

/** The card listens here. Returns the unsubscribe. */
export function onRevealWhiteboard(handler: () => void): () => void {
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
