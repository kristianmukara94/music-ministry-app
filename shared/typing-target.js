// Where typing goes, for the console's keyboard: the hotkeys stand down there, and a click there must leave the field able to take keys.
// Plain DOM checks with no browser globals, so node:test can run them on stand-in objects.

const TYPING_SELECTOR = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]';
const EDITABLE_SELECTOR = 'input, textarea, [contenteditable="true"], [contenteditable=""]';

/** Input types that take no typed text: a click on one is a click on a control, not a place to type. */
const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'image', 'hidden']);

/** True when a key pressed with focus on `target` belongs to a field: an input, a textarea, a select, or inside an editable element. */
export function isTypingTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = String(target.tagName ?? '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable === true) return true;
  return typeof target.closest === 'function' && Boolean(target.closest(TYPING_SELECTOR));
}

/** True when a keyboard event happened in a field, so a global hotkey must leave it alone (no action, no preventDefault). */
export function isTypingKeyEvent(event) {
  return Boolean(event) && isTypingTarget(event.target);
}

/**
 * The text field a click landed in: the input or textarea itself, or the editable element around the click. Null for anything else, and for
 * a disabled field or an input that takes no text (a checkbox, a button).
 */
export function editableTargetOf(target) {
  if (!target || typeof target !== 'object' || typeof target.closest !== 'function') return null;
  const field = target.closest(EDITABLE_SELECTOR);
  if (!field) return null;
  const tag = String(field.tagName ?? '').toLowerCase();
  if (tag === 'input' && NON_TEXT_INPUTS.has(String(field.type ?? 'text').toLowerCase())) return null;
  if (field.disabled === true) return null;
  return field;
}

/**
 * Whether a click on the field `target` left it unable to take keys: the page has no keyboard focus (Windows kept it from the page), or the
 * focus did not land in the field. A click whose own handler stopped the focus on purpose (`defaultPrevented`) is left alone while the page
 * still has the focus.
 */
export function needsFocusRecovery({ target, activeElement, documentHasFocus, defaultPrevented = false }) {
  if (!target) return false;
  if (!documentHasFocus) return true;
  if (defaultPrevented) return false;
  if (activeElement === target) return false;
  return !(activeElement && typeof target.contains === 'function' && target.contains(activeElement));
}
