// The Go Live console's quick operator tools: the Liturgical Response Quick-Pad (EN / TL / CEB), the inline NO SONG assignment, the
// Auto-Advance loop, the segment timer's tone and the ON AIR guard on leaving Go Live.
// Run with: node --test shared/golive-quick.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { initialLiveState, liveReducer } from './live.js';
import { mainLiveStatus, restoreMassActions } from './main-live.js';
import { segmentStatus } from './pw.js';
import {
  AUTO_ADVANCE_INTERVALS,
  AUTO_ADVANCE_OFF,
  QUICK_RESPONSES,
  RESPONSE_IDS,
  RESPONSE_LANGS,
  autoAdvanceDue,
  autoAdvanceNext,
  autoAdvanceReducer,
  autoAdvanceRemaining,
  leaveGuardNeeded,
  noSongAssignment,
  quickResponses,
  responseFrame,
  responseLangOf,
  responseOnAir,
  responseShowAction,
  timerTone,
} from './golive-quick.js';

const run = (state, ...actions) => actions.reduce(liveReducer, state);
const SEGMENT_SLIDE = { kind: 'text', key: 'sample-segment', text: 'Sample Segment' };
const row = (label) => ({ module: 'custom', sourceId: label, label, stale: false });

function massOnAir() {
  const base = { ...initialLiveState(), outputs: { projector: true, lowerThird: false, preview: false } };
  return run(
    base,
    { type: 'queue/set', items: [row('Sample Segment A'), row('Sample Segment B'), row('Sample Segment C')], planId: 7 },
    { type: 'queue/cursor', index: 1 },
    { type: 'projector/stage', frame: SEGMENT_SLIDE },
    { type: 'projector/take', source: 'MASS_QUEUE' },
  );
}

function pwOnAir() {
  const base = { ...initialLiveState(), outputs: { projector: true, lowerThird: false, preview: false } };
  return run(
    base,
    { type: 'pw/load', sessionId: 3 },
    { type: 'projector/show', frame: SEGMENT_SLIDE, source: 'PW_SESSION' },
    { type: 'pw/cursor', segmentKey: 'seg-1', slide: 2, now: 1000 },
  );
}

// ── Liturgical Response Quick-Pad ────────────────────────────────────────

test('the pad has the four responses in English, Tagalog and Cebuano, word for word', () => {
  assert.deepEqual(RESPONSE_LANGS, ['en', 'tl', 'ceb']);
  assert.deepEqual(RESPONSE_IDS, ['spirit', 'thanks', 'gospel', 'amen']);
  assert.deepEqual(
    quickResponses('en').map((r) => r.text),
    ['And with your spirit', 'Thanks be to God', 'Praise to you, Lord Jesus Christ', 'Amen'],
  );
  assert.deepEqual(
    quickResponses('tl').map((r) => r.text),
    ['At sumainyo rin', 'Salamat sa Diyos', 'Pinupuri ka namin, Panginoong Hesukristo', 'Amen'],
  );
  assert.deepEqual(
    quickResponses('ceb').map((r) => r.text),
    ['Ug maanaa usab kanimo', 'Salamat sa Dios', 'Daygon Ikaw, O Kristo', 'Amen'],
  );
  for (const lang of RESPONSE_LANGS) assert.deepEqual(Object.keys(QUICK_RESPONSES[lang]), RESPONSE_IDS, lang);
  assert.deepEqual(quickResponses('xx'), quickResponses('en'), 'an unknown language falls back to English');
});

test('the pad follows the Holy Mass plan language, then the operator language, then English', () => {
  assert.equal(responseLangOf('English', 'ceb'), 'en');
  assert.equal(responseLangOf('Tagalog', 'en'), 'tl');
  assert.equal(responseLangOf('Cebuano', 'en'), 'ceb');
  assert.equal(responseLangOf(' cebuano ', 'en'), 'ceb', 'case and spaces do not matter');
  assert.equal(responseLangOf('', 'tl'), 'tl', 'a plan made before schedules');
  assert.equal(responseLangOf('Latin', 'ceb'), 'ceb', 'a parish language the pad has no words for');
  assert.equal(responseLangOf(null, 'fr'), 'en');
});

test('a response is a centred text slide with its own key, and the pad knows it on air', () => {
  const frame = responseFrame('tl', 'thanks');
  assert.deepEqual(frame, { kind: 'text', title: 'Salamat sa Diyos', text: 'Salamat sa Diyos', bg: null, key: 'response:tl:thanks', centred: true });
  assert.deepEqual(responseOnAir(frame), { lang: 'tl', id: 'thanks' });
  assert.equal(responseFrame('en', 'nope'), null);
  assert.equal(responseFrame('xx', 'amen').key, 'response:en:amen', 'an unknown language projects English');
  assert.equal(responseOnAir(SEGMENT_SLIDE), null);
  assert.equal(responseOnAir({ kind: 'text', key: 'response:xx:amen', text: '' }), null);
  assert.equal(responseOnAir(null), null);
  assert.deepEqual(responseShowAction('ceb', 'gospel'), { type: 'projector/show', frame: responseFrame('ceb', 'gospel'), source: 'DIRECT_DECK' });
  assert.equal(responseShowAction('en', 'nope'), null);
});

test('a response over the Holy Mass projects at once and parks the Mass at its row and slide, so one click puts it back', () => {
  const s = run(massOnAir(), responseShowAction('en', 'spirit'));
  assert.equal(s.projector.live.text, 'And with your spirit');
  assert.deepEqual(s.queueParked, { index: 1, planId: 7, frame: SEGMENT_SLIDE }, 'the row and its slide are kept');
  assert.equal(mainLiveStatus(s).parked, 'mass');
  // Back to lineup: the parked slide goes back on the queue take.
  const back = run(s, ...restoreMassActions(s));
  assert.equal(back.queueCursor, 1);
  assert.deepEqual(back.projector.live, SEGMENT_SLIDE);
  assert.equal(mainLiveStatus(back).onAir, 'mass');
});

test('a second response replaces the first and keeps the same parked place', () => {
  const s = run(massOnAir(), responseShowAction('en', 'spirit'), responseShowAction('en', 'amen'));
  assert.equal(s.projector.live.key, 'response:en:amen');
  assert.deepEqual(s.queueParked, { index: 1, planId: 7, frame: SEGMENT_SLIDE });
});

test('a response over Praise & Worship keeps the segment and slide index', () => {
  const s = run(pwOnAir(), responseShowAction('ceb', 'amen'));
  assert.equal(s.pw.onAir, false);
  assert.equal(s.pw.segmentKey, 'seg-1');
  assert.equal(s.pw.slide, 2);
  assert.equal(mainLiveStatus(s).parked, 'pw');
});

// ── Inline NO SONG assignment ────────────────────────────────────────────

const songCard = (hymnIds = [], extra = {}) => ({
  key: 'worship',
  group: 'g',
  name: 'Worship',
  type: 'song',
  minutes: 5,
  leader: '',
  content: { kind: 'song', maxSongs: 2, category: null, hymnIds, more: [] },
  arrangement: {},
  cues: { lowerThird: false, titleFirst: true, fadeOut: false },
  notes: '',
  ...extra,
});

test('the NO SONG pill attaches the picked song to the card, which is then ready', () => {
  const card = songCard();
  assert.equal(segmentStatus(card), 'needs_song');
  const patch = noSongAssignment(card, 42);
  assert.deepEqual(patch.content.hymnIds, [42]);
  assert.equal(patch.type, 'song');
  assert.deepEqual(patch.arrangement, {});
  assert.equal(segmentStatus({ ...card, ...patch }), 'ready');
});

test('the NO SONG pill never replaces a song already chosen, and ignores a bad pick', () => {
  assert.equal(noSongAssignment(songCard([7]), 42), null, 'the card has its song');
  assert.equal(noSongAssignment(songCard([], { stale: true }), 42), null, 'a missing song is fixed in the Planner');
  const prayer = { ...songCard(), type: 'prayer', content: { kind: 'prayer', noteId: null, hymnIds: [], more: [] } };
  assert.equal(noSongAssignment(prayer, 42), null, 'a prayer card is not waiting for a song');
  assert.equal(noSongAssignment(songCard(), 0), null);
  assert.equal(noSongAssignment(songCard(), Number.NaN), null);
  assert.equal(noSongAssignment(null, 42), null);
});

// ── Auto-Advance ─────────────────────────────────────────────────────────

test('Auto-Advance offers Off, 8 s, 12 s and 15 s, and starts on the item it was set on', () => {
  assert.deepEqual(AUTO_ADVANCE_INTERVALS, [0, 8, 12, 15]);
  const s = autoAdvanceReducer(AUTO_ADVANCE_OFF, { type: 'set', seconds: 12, scope: 'seg-1' }, 1000);
  assert.deepEqual(s, { seconds: 12, running: true, scope: 'seg-1', dueAt: 13_000 });
  assert.deepEqual(autoAdvanceReducer(s, { type: 'set', seconds: 0, scope: 'seg-1' }, 2000), AUTO_ADVANCE_OFF, 'Off');
  assert.deepEqual(autoAdvanceReducer(s, { type: 'set', seconds: 9, scope: 'seg-1' }, 2000), AUTO_ADVANCE_OFF, 'an interval it does not offer');
  assert.deepEqual(autoAdvanceReducer(s, { type: 'off' }, 2000), AUTO_ADVANCE_OFF);
});

test('Auto-Advance is due once its interval has passed, counts down, and its own step restarts the interval', () => {
  const s = autoAdvanceReducer(null, { type: 'set', seconds: 8, scope: 'row:3' }, 0);
  assert.equal(autoAdvanceDue(s, 7_999), false);
  assert.equal(autoAdvanceRemaining(s, 500), 8);
  assert.equal(autoAdvanceRemaining(s, 7_100), 1);
  assert.equal(autoAdvanceDue(s, 8_000), true);
  const stepped = autoAdvanceReducer(s, { type: 'advanced' }, 8_000);
  assert.equal(stepped.dueAt, 16_000);
  assert.equal(stepped.running, true);
  assert.equal(autoAdvanceDue(stepped, 8_001), false);
});

test('a manual step, a new segment or the run leaving the screen pauses the loop; Resume picks it up', () => {
  const s = autoAdvanceReducer(null, { type: 'set', seconds: 15, scope: 'seg-1' }, 0);
  const manual = autoAdvanceReducer(s, { type: 'manual' }, 3000);
  assert.deepEqual(manual, { seconds: 15, running: false, scope: 'seg-1', dueAt: null }, 'paused, its interval kept');
  assert.equal(autoAdvanceDue(manual, 99_999), false);
  assert.equal(autoAdvanceRemaining(manual, 0), null);

  assert.equal(autoAdvanceReducer(s, { type: 'scope', scope: 'seg-1' }, 1000), s, 'the same segment: still running');
  const moved = autoAdvanceReducer(s, { type: 'scope', scope: 'seg-2' }, 1000);
  assert.equal(moved.running, false, 'another segment');
  assert.equal(moved.scope, 'seg-2');
  assert.equal(autoAdvanceReducer(s, { type: 'pause' }, 1000).running, false);

  const resumed = autoAdvanceReducer(moved, { type: 'resume', scope: 'seg-2' }, 5000);
  assert.deepEqual(resumed, { seconds: 15, running: true, scope: 'seg-2', dueAt: 20_000 });
  assert.equal(autoAdvanceReducer(AUTO_ADVANCE_OFF, { type: 'resume', scope: 'x' }, 0), AUTO_ADVANCE_OFF, 'Off cannot resume');
  assert.equal(autoAdvanceReducer(AUTO_ADVANCE_OFF, { type: 'manual' }, 0), AUTO_ADVANCE_OFF);
  assert.equal(autoAdvanceReducer(AUTO_ADVANCE_OFF, { type: 'advanced' }, 0), AUTO_ADVANCE_OFF);
});

test('the loop steps through the item and wraps back to its first slide', () => {
  assert.equal(autoAdvanceNext(0, 3), 1);
  assert.equal(autoAdvanceNext(1, 3), 2);
  assert.equal(autoAdvanceNext(2, 3), 0, 'loops');
  assert.equal(autoAdvanceNext(-1, 3), 0);
  assert.equal(autoAdvanceNext(0, 1), null, 'one slide: nothing to rotate');
  assert.equal(autoAdvanceNext(0, 0), null);
});

// ── Segment timer tone ───────────────────────────────────────────────────

test('the segment timer turns amber near its planned length and red past it', () => {
  const five = 5 * 60_000;
  assert.equal(timerTone(0, five), 'normal');
  assert.equal(timerTone(3 * 60_000, five), 'normal');
  assert.equal(timerTone(4 * 60_000, five), 'warn', 'the last fifth');
  assert.equal(timerTone(five, five), 'warn', 'right on time');
  assert.equal(timerTone(five + 1, five), 'over');
  const one = 60_000;
  assert.equal(timerTone(29_999, one), 'normal');
  assert.equal(timerTone(30_000, one), 'warn', 'a short segment warns 30 seconds out');
  assert.equal(timerTone(10 * 60_000, null), 'normal', 'no plan: never amber or red');
  assert.equal(timerTone(10, 0), 'normal');
});

// ── ON AIR guard ─────────────────────────────────────────────────────────

test('leaving Go Live asks first only while the Mass or a lineup is on air on the projector', () => {
  const mass = massOnAir();
  assert.equal(leaveGuardNeeded({ view: 'goLive', next: 'planner', state: mass }), true);
  assert.equal(leaveGuardNeeded({ view: 'goLive', next: 'goLive', state: mass }), false, 'staying');
  assert.equal(leaveGuardNeeded({ view: 'dashboard', next: 'planner', state: mass }), false, 'not on Go Live');
  assert.equal(leaveGuardNeeded({ view: 'goLive', next: 'planner', state: pwOnAir() }), true);
  assert.equal(leaveGuardNeeded({ view: 'goLive', next: 'planner', state: { ...mass, outputs: { ...mass.outputs, projector: false } } }), false, 'projector off');
  assert.equal(leaveGuardNeeded({ view: 'goLive', next: 'planner', state: initialLiveState() }), false, 'nothing on air');
  const response = run(mass, responseShowAction('en', 'amen'));
  assert.equal(leaveGuardNeeded({ view: 'goLive', next: 'planner', state: response }), false, 'the Mass is parked, not on air');
  assert.equal(leaveGuardNeeded({ view: 'goLive', next: 'planner', state: null }), false);
});
