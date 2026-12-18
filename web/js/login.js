// Sign in. The username, password and church code go to the sign-in function. This page keeps three things in localStorage, none of
// them secret: the church code, the name of the church it belongs to, and which tab was last chosen. They save typing on every visit.
// The session lives in an HttpOnly cookie; "Keep me signed in" asks the server for a 30-day one instead of 12 hours. On success the
// browser goes to Plans (Ministry Planner) or to Devices & sync (Booth Operator Sync); either page shows the change-password screen
// first if the password is temporary.
//
// An invite link can carry ?church=K7QM-4XD2 (filled in and remembered, but never the church's name: only a sign-in proves that) and
// ?mode=planner or ?mode=booth (picks the tab). Both are taken out of the address bar once read.
const CODE_KEY = 'apccmma.churchCode';
const CHURCH_KEY = 'apccmma.church'; // {"code": "K7QM-4XD2", "name": "Assumption Parish"}
const VIEW_KEY = 'apccmma.signInView';

/** A church code: two groups of four, from an alphabet with no I, O, 0 or 1. The server's schema checks the same pattern. */
const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const CODE_CHAR = /[A-HJ-NP-Z2-9]/;
const DESTINATIONS = { planner: 'index.html', booth: 'devices.html' };

const form = document.getElementById('sign-in');
const error = document.getElementById('sign-in-error');
const button = form.querySelector('button[type=submit]');

/** Reads localStorage, which can throw in a private window. */
function load(key) {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

/** Writes localStorage. A failure is ignored: the page works without it, and the value is typed again next time. */
function save(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage is blocked.
  }
}

/** The church this laptop signed in to last time, or null. */
function knownChurch() {
  try {
    const church = JSON.parse(load(CHURCH_KEY));
    return typeof church?.code === 'string' && typeof church?.name === 'string' && church.name.trim() ? church : null;
  } catch {
    return null;
  }
}

/** Keeps the church code and its name after a successful sign-in, and nothing else. */
function remember(code, name) {
  if (typeof code !== 'string' || !CODE_PATTERN.test(code)) return;
  save(CODE_KEY, code);
  if (typeof name === 'string' && name.trim()) save(CHURCH_KEY, JSON.stringify({ code, name: name.trim().slice(0, 120) }));
}

// The eyebrow names the church this browser signed in to last time. A first visit shows only the generic ministry line.
{
  const church = knownChurch();
  if (church) {
    document.querySelectorAll('[data-parish-line]').forEach((el) => {
      el.textContent = `${church.name} · Music Ministry`;
    });
  }
}

// ---- Tabs: Ministry Planner or Booth Operator Sync. They change only where the browser goes after signing in, and the wording. ----
// A tablist whose panel is the rest of the form: arrow keys, Home and End move between the tabs, and the choice is kept in a hidden field.
const intro = document.getElementById('intro-text');
const roleNote = document.getElementById('role-note');
const panel = document.getElementById('sign-in-panel');
const tabButtons = [...form.querySelectorAll('[role=tab]')];
const params = new URLSearchParams(window.location.search);

function showView(view, { focus = false } = {}) {
  if (!Object.hasOwn(DESTINATIONS, view)) view = 'planner';
  form.elements.destination.value = view;
  for (const tab of tabButtons) {
    const selected = tab.dataset.view === view;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    if (selected) {
      panel.setAttribute('aria-labelledby', tab.id);
      if (focus) tab.focus();
    }
  }
  for (const element of [intro, roleNote, button]) element.textContent = element.dataset[view];
}

const urlView = params.get('mode');
const startView = Object.hasOwn(DESTINATIONS, urlView) ? urlView : load(VIEW_KEY);
if (Object.hasOwn(DESTINATIONS, urlView)) save(VIEW_KEY, urlView);
showView(startView);

for (const tab of tabButtons) {
  tab.addEventListener('click', () => {
    showView(tab.dataset.view);
    save(VIEW_KEY, tab.dataset.view);
  });
  tab.addEventListener('keydown', (event) => {
    const at = tabButtons.indexOf(tab);
    const next = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: tabButtons.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const target = tabButtons[(next + tabButtons.length) % tabButtons.length];
    showView(target.dataset.view, { focus: true });
    save(VIEW_KEY, target.dataset.view);
  });
}

// ---- Church code: shaped as XXXX-XXXX while typing, with a status line under it. ----
const code = form.elements.churchCode;
const codeStatus = document.getElementById('code-status');

/** Upper case, letters and digits only, a dash after the fourth, at most eight. */
function formatCode(raw) {
  const chars = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return chars.length > 4 ? `${chars.slice(0, 4)}-${chars.slice(4)}` : chars;
}

function setStatus(state, text) {
  codeStatus.dataset.state = state;
  code.dataset.state = state;
  codeStatus.textContent = text;
}

/** The status line. Only a code that signed in here before can show its church's name: the server never says which codes exist. */
function checkCode() {
  const value = code.value;
  const chars = value.replace('-', '');
  if (!chars) return setStatus('empty', 'Leave blank if your username is only used at one parish');
  if ([...chars].some((c) => !CODE_CHAR.test(c))) return setStatus('invalid', 'Church codes never use the letters I or O, or the digits 0 or 1');
  if (!CODE_PATTERN.test(value)) return setStatus('typing', `${8 - chars.length} more character${chars.length === 7 ? '' : 's'}`);
  const church = knownChurch();
  if (church && church.code === value) return setStatus('known', `✓ ${church.name}`);
  return setStatus('format', 'Code looks right. Your parish is checked when you sign in');
}

code.addEventListener('input', () => {
  // Keep the caret after the same letter it followed, even when a dash appears or disappears in front of it.
  const before = code.value.slice(0, code.selectionStart ?? code.value.length).replace(/[^A-Za-z0-9]/g, '').length;
  code.value = formatCode(code.value);
  let caret = 0;
  for (let seen = 0; caret < code.value.length && seen < before; caret += 1) if (code.value[caret] !== '-') seen += 1;
  try {
    code.setSelectionRange(caret, caret);
  } catch {
    // Not focused; nothing to place.
  }
  checkCode();
});

// A church code in an invite link fills the field and is remembered; a malformed one is ignored. The church's name is not: the
// "✓ parish" badge only ever comes from a real sign-in (remember()), so a link cannot make a fake code look known.
const urlCode = formatCode(params.get('church') ?? '');
if (CODE_PATTERN.test(urlCode)) save(CODE_KEY, urlCode);
code.value = formatCode(load(CODE_KEY));
checkCode();

if (params.has('church') || params.has('mode')) {
  params.delete('church');
  params.delete('mode');
  const query = params.toString();
  try {
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
  } catch {
    // Some embedded browsers refuse; the address simply keeps the invite's query.
  }
}

// The church code field stays folded behind "Have a church code?" unless this device already has a code, or the link brought one.
const codeField = document.getElementById('code-field');
const codeReveal = document.getElementById('code-reveal');
function showCodeField({ focus = false } = {}) {
  codeField.hidden = false;
  codeReveal.hidden = true;
  codeReveal.setAttribute('aria-expanded', 'true');
  form.elements.password.enterKeyHint = 'next';
  if (focus) code.focus();
}
if (code.value) showCodeField();
codeReveal.addEventListener('click', () => showCodeField({ focus: true }));

// ---- The eye button inside the password field shows or hides what was typed. The caret stays where it was. ----
const password = form.elements.password;
const eye = document.getElementById('password-toggle');
function showPassword(show) {
  password.type = show ? 'text' : 'password';
  eye.setAttribute('aria-pressed', String(show));
  eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
}
eye.addEventListener('click', () => {
  const { selectionStart, selectionEnd } = password;
  showPassword(password.type === 'password');
  password.focus();
  try {
    password.setSelectionRange(selectionStart, selectionEnd);
  } catch {
    // Some browsers refuse a selection range on a password field. The caret then goes to the end, which is harmless.
  }
});

// Caps Lock: a small warning inside the password field while it is on. Read from key events, the only place browsers report it.
const capsWarning = document.getElementById('caps-warning');
const passwordWrap = password.parentElement;
function checkCaps(event) {
  if (typeof event.getModifierState !== 'function') return;
  const on = event.getModifierState('CapsLock');
  capsWarning.hidden = !on;
  passwordWrap.classList.toggle('has-caps', on);
}
password.addEventListener('keydown', checkCaps);
password.addEventListener('keyup', checkCaps);
password.addEventListener('blur', () => {
  capsWarning.hidden = true;
  passwordWrap.classList.remove('has-caps');
});

// "Forgot password?": a dialog with who to contact. Passwords are reset by the church's admin, never by email. Escape and the backdrop
// close it too, and focus goes back to the button that opened it.
const forgot = document.getElementById('forgot-dialog');
const forgotOpen = document.getElementById('forgot-open');
forgotOpen.addEventListener('click', () => {
  forgot.showModal();
  document.getElementById('forgot-close').focus();
});
document.getElementById('forgot-close').addEventListener('click', () => forgot.close());
forgot.addEventListener('click', (event) => {
  if (event.target === forgot) forgot.close();
});
forgot.addEventListener('close', () => forgotOpen.focus());

// ---- Errors: one message under the form, announced, with the fields it is about marked invalid until they are typed in again. ----
function showError(message, fields = []) {
  error.textContent = message;
  for (const field of [form.elements.username, password, code]) {
    if (fields.includes(field)) field.setAttribute('aria-invalid', 'true');
    else field.removeAttribute('aria-invalid');
  }
  fields[0]?.focus();
}
for (const field of [form.elements.username, password, code]) {
  field.addEventListener('input', () => field.removeAttribute('aria-invalid'));
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  showError('');
  const data = Object.fromEntries(new FormData(form));
  const username = (data.username ?? '').trim();
  if (!username || !data.password) {
    const missing = [!username && form.elements.username, !data.password && password].filter(Boolean);
    showError(username ? 'Enter your password.' : data.password ? 'Enter your username.' : 'Enter your username and password.', missing);
    return;
  }
  const churchCode = formatCode(data.churchCode ?? '');
  if (churchCode && !CODE_PATTERN.test(churchCode)) {
    showError('Check the church code. It looks like K7QM-4XD2, or leave it blank.', [code]);
    return;
  }
  const body = { username, password: data.password };
  if (churchCode) body.churchCode = churchCode;
  if (data.remember) body.remember = true;

  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const reply = await res.json().catch(() => ({}));
    if (res.ok) {
      remember(reply.churchCode, reply.churchName);
      window.location.href = DESTINATIONS[data.destination] ?? DESTINATIONS.planner;
      return;
    }
    const message = reply.error || 'Could not sign in. Try again.';
    if (res.status === 401) showError(churchCode ? `${message} Check the church code too.` : message, [password]);
    else showError(message);
  } catch {
    showError('Cannot reach the planner. Check your connection and try again.');
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    password.value = '';
    showPassword(false);
  }
});

// ---- The sync badge and the download link: /api/health says the planner answers and which desktop release it is built for. ----
// Until it answers, and if it never does, the page names no version at all.
const badge = document.getElementById('sync-badge');
const badgeText = document.getElementById('sync-text');
const downloadVersion = document.getElementById('download-version');
function setBadge(state, text, title) {
  badge.dataset.state = state;
  badgeText.textContent = text;
  badge.title = title;
}
(async () => {
  try {
    const res = await fetch('/api/health', { credentials: 'same-origin', cache: 'no-store' });
    const reply = res.ok ? await res.json() : null;
    if (!reply?.ok) throw new Error('unhealthy');
    const valid = (v) => (typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v) ? v : null);
    const version = valid(reply.desktopVersion);
    // The download link names a version only when the server knows it is the published release the link delivers.
    const published = valid(reply.publishedVersion);
    if (published) downloadVersion.textContent = `(v${published})`;
    if (version) {
      setBadge('ok', `v${version} Sync Ready`, `The planner is online. Built for the v${version} desktop app.`);
    } else {
      setBadge('ok', 'Sync Ready', 'The planner is online.');
    }
  } catch {
    setBadge('offline', 'Offline', 'The planner cannot be reached right now. Check your connection.');
  }
})();

// ---- Below 1024 px the "How it works" side folds into one button under the sign-in card. Wider screens always show it. ----
const asideToggle = document.getElementById('aside-toggle');
const asideBody = document.getElementById('aside-body');
asideToggle.addEventListener('click', () => {
  const open = asideToggle.getAttribute('aria-expanded') !== 'true';
  asideToggle.setAttribute('aria-expanded', String(open));
  asideBody.classList.toggle('is-open', open);
});
