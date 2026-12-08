// The Go Live console's broadcast layout (src/golive/console), as both consoles draw it: the wiring of its cards to the rules in
// shared/stage-cue.js and to the live state, and its labels in English, Tagalog and Cebuano. The rules themselves are in stage-cue.test.js.
// Synthetic strings only: no real song titles or lyrics. Run with: node --test shared/go-live-console.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { goLiveT, GOLIVE_LANGS } from './golive-i18n.js';

const read = (rel) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf8');
const CONSOLE_DIR = 'src/golive/console';
const consoleFiles = () => readdirSync(fileURLToPath(new URL(`../${CONSOLE_DIR}`, import.meta.url))).map((f) => `${CONSOLE_DIR}/${f}`);
const VIEWS = ['src/praise-worship/LiveView.tsx', 'src/golive/MassLiveView.tsx'];

test('the header carries the kicker, the segment switcher, the timer with Start / Pause and Reset, the progress track and the status pill', () => {
  const header = read(`${CONSOLE_DIR}/BroadcastHeader.tsx`);
  assert.match(header, /t\('consoleKicker', \{ state: t\(live \? 'consoleNowLive' : 'consoleStandingBy'\), n: pad2\(at \+ 1\), total: pad2\(total\), role \}\)/);
  assert.match(header, /<select\s+id=\{titleId\}\s+aria-label=\{t\('consoleSegmentPick'\)\}/, 'the title is an accessible switcher');
  assert.match(header, /t\(timer\.running \? 'consoleTimerPause' : 'consoleTimerStart'\)/);
  assert.match(header, /t\('consoleTimerReset'\)/);
  assert.match(header, /progress\.over \? 'bg-danger' : 'bg-accent'/, 'amber, red past the plan');
  assert.match(header, /role="progressbar"/);
  assert.match(header, /data-output-status=\{status\}/);
  for (const view of VIEWS) assert.match(read(view), /status=\{outputStatus\(live, onAir\)\}/, `${view} follows the projector`);
});

test('the program monitor shows Blackout, Hide Text and the lower third band from the live state; the next monitor pushes Next', () => {
  const monitors = read(`${CONSOLE_DIR}/StageMonitors.tsx`);
  assert.match(monitors, /useLive\(\(s\) => s\.state\.projector\.live\.kind === 'blackout'\)/);
  assert.match(monitors, /useLive\(\(s\) => s\.state\.projector\.textHidden === true\)/);
  assert.match(monitors, /<LowerThirdStage value=\{band\} lyricBottomShare=\{lyricBottom\} \/>/);
  assert.match(monitors, /t\('consoleBlackoutOverlay'\)/);
  assert.match(monitors, /t\('consoleHiddenOverlay'\)/);
  assert.match(monitors, /t\('consoleShortcuts'\)/, 'the key legend under the program monitor');
  assert.match(monitors, /onClick=\{onPushNext \?\? undefined\}/, 'a click on the next monitor pushes it');
  // Program over preview at every width, in both consoles: side by side they squeezed the stage into three columns on a 1366 px laptop.
  assert.match(monitors, /className="mx-auto grid w-full max-w-\[44rem\] grid-cols-1 gap-4"/, 'stacked, capped on a wide console');
  assert.doesNotMatch(monitors, /grid-cols-\[minmax\(0,7fr\)/, 'never side by side');
  assert.doesNotMatch(monitors, /shrink-0 flex-nowrap/, 'the caption buttons wrap in a narrow column instead of pushing past it');
  // Each console draws its monitors with the projector's own components.
  assert.match(read(VIEWS[0]), /program=\{<PwStageFace shown=\{shownAt\(session, deck, at\)\} \/>\}/);
  assert.match(read(VIEWS[1]), /program=\{<FramePreview frame=\{frame\} \/>\}/);
  assert.match(read('src/praise-worship/CurrentNextPreview.tsx'), /export function PwStageFace/);
});

test('both consoles share one grid: lineup | stage column (program over preview) | editing column, stepping down by container width', () => {
  const styles = read(`${CONSOLE_DIR}/styles.ts`);
  // Lineup beside the work area from 576 px (a 1024 px window with the sidebar open), 240–320 px wide.
  assert.match(styles, /CONSOLE_GRID = 'grid grid-cols-1 items-start gap-5 @xl\/pw:grid-cols-\[minmax\(240px,min\(30%,320px\)\)_minmax\(0,1fr\)\]'/);
  // Editing column on the right from 640 px of work area (a 1366 px laptop with the sidebar open), never under 272 px.
  assert.match(styles, /WORK_GRID = 'grid grid-cols-1 items-start gap-5 @min-\[40rem\]\/work:grid-cols-\[minmax\(0,2fr\)_minmax\(272px,1fr\)\]'/);
  assert.match(styles, /WORK_AREA = '@container\/work min-w-0'/);
  assert.match(styles, /STAGE_CARD = `\$\{CARD\} @container\/stage flex min-w-0 flex-col gap-4 p-4`/);
  for (const view of VIEWS) {
    const src = read(view);
    for (const part of ['className={WORK_AREA}', 'className={WORK_GRID}', 'className={STAGE_COLUMN}', 'className={STAGE_CARD}', '<aside className={EDIT_COLUMN}>']) {
      assert.ok(src.includes(part), `${view}: ${part}`);
    }
    assert.doesNotMatch(src, /@4xl\/(work|pw):grid-cols/, `${view} draws no grid of its own`);
  }
  assert.ok(read(VIEWS[0]).includes('className={focused ? CONSOLE_GRID_FOCUSED : CONSOLE_GRID}'), 'the focus view drops the lineup track only');
  assert.ok(read(VIEWS[1]).includes('className={CONSOLE_GRID}'));
  // The Response Quick-Pad goes four across by the stage card's own width, not the work area's.
  assert.match(read(`${CONSOLE_DIR}/ResponsePad.tsx`), /grid grid-cols-2 gap-1\.5 @md\/stage:grid-cols-4/);
});

test('Jump to Cue: Cards and Index views, a search over words, tags and numbers, tabs, and Key 1–9 badges', () => {
  const cues = read(`${CONSOLE_DIR}/CueNavigator.tsx`);
  assert.match(cues, /t\('consoleCueHeading', \{ n: cues\.length \}\)/);
  assert.match(cues, /aria-pressed=\{view === 'cards'\} onClick=\{\(\) => pickView\('cards'\)\}/);
  assert.match(cues, /aria-pressed=\{view === 'index'\} onClick=\{\(\) => pickView\('index'\)\}/);
  assert.match(cues, /filterCues\(cues, \{ query, tab \}\)/);
  assert.match(cues, /\{value \?\? t\('consoleAll'\)\}/, 'All, then each tab');
  assert.match(cues, /t\('consoleKey', \{ n: key \}\)/);
  assert.match(cues, /title=\{view === 'index' \? label : undefined\}/, 'the index buttons carry their slide as a tooltip');
  assert.match(cues, /useChipKeys\(\{ groups, activeIndex: keyTarget\?\.activeIndex \?\? activeIndex, onSelect: keyTarget\?\.onSelect \?\? onSelect, disabled \}\)/, '1–9, C and V keep working (on the item on air while another is shown), and give way to fields');
  assert.match(read('src/components/LiveStageCanvas.tsx'), /closest\?\.\('input, textarea, select, \[contenteditable="true"\]'\)\) return;/);
});

test('the slide editor buffers a Staged Draft, saves Live Sync as the typing pauses, and deletes only after Confirm Delete', () => {
  const editor = read(`${CONSOLE_DIR}/SlideEditorCard.tsx`);
  assert.match(editor, /const pending = draftPending\(state\);/);
  assert.match(editor, /\{pending && \(/, 'Apply to Live and Discard appear only with a change waiting');
  assert.match(editor, /t\(state\.adding \? 'consoleAddApply' : 'consoleApply'\)/);
  assert.match(editor, /if \(!shouldApplyLive\(state\) \|\| busy \|\| !target\) return;/, 'Live Sync saves only in Live Sync');
  assert.match(editor, /t\(live \? 'consoleLiveSync' : 'consoleStaged'\)/);
  assert.match(editor, /\{state\.confirmDelete \? \(/, 'Confirm Delete / Cancel only after the first click');
  assert.match(editor, /onClick=\{\(\) => send\(\{ type: 'askDelete', canDelete \}\)\}/);
  assert.match(editor, /disabled=\{!canDelete\}/, 'off for an item’s only slide');
  assert.match(editor, /useDeleteSlideKey\(canDelete \? \(\) => send\(\{ type: 'askDelete', canDelete \}\) : null\)/, 'Delete and Backspace only ask');
  assert.match(editor, /<button type="button" autoFocus disabled=\{busy\} onClick=\{\(\) => send\(\{ type: 'cancelDelete' \}\)\}/, 'Cancel has the focus');
  // A song with one stanza, or a Mass item with one slide, gives no Delete.
  const targets = read(`${CONSOLE_DIR}/editTargets.ts`);
  assert.match(targets, /if \(!hymn\.stanzas\[stanza\] \|\| !canDeleteSlide\(hymn\.stanzas\.length\)\) return null;/);
  assert.match(targets, /remove: rest && canDeleteSlide\(pages\.length\) \?/);
});

test('the typography card sets the case, 50%–250% and Max on the projector settings, and the backdrop on the Live slide background', () => {
  const card = read(`${CONSOLE_DIR}/TypographyCard.tsx`);
  assert.match(card, /onChange=\{\(mode\) => mode !== textCase && save\(\{ textCase: mode \}\)\}/);
  assert.match(card, /SLIDE_FONT_SCALES\[index \+ delta\]/, 'the steps are the projector’s 50%–250% scale');
  assert.match(card, /save\(\{ edgeToEdge: !max \}\)/);
  assert.match(card, /role="radiogroup" aria-label=\{t\('consoleBackdrop'\)\}/);
  assert.match(card, /BACKDROP_THEMES\.map/);
});

test('B, L and H give way to fields, dialogs, the palette, and a saved shortcut on the same key', () => {
  const hooks = read(`${CONSOLE_DIR}/hooks.ts`);
  assert.match(hooks, /const action = consoleKeyAction\(e\);/);
  assert.match(hooks, /if \(ui\.paletteOpen \|\| ui\.capturingHotkey \|\| document\.querySelector\('\[aria-modal="true"\]'\)\) return;/);
  assert.match(hooks, /if \(combo && ui\.shortcuts\.some\(\(s\) => s\.key === combo\)\) return;/);
  // ← → and Space stay with the operator window, so a key never steps twice.
  for (const file of consoleFiles()) assert.doesNotMatch(read(file), /'ArrowRight'|'ArrowLeft'/, file);
});

test('the Holy Mass place and Back to Main Live are untouched by the console', () => {
  const mass = read(VIEWS[1]);
  assert.match(mass, /goLiveMassAt\(firstPlayable, planName\)/);
  assert.match(mass, /void run\(\(\) => \(cursor >= 0 \? playMassAt\(Number\(v\)\) : goLiveMassAt\(Number\(v\), planName\)\)\)/, 'the switcher plays through the queue');
  for (const file of consoleFiles()) assert.doesNotMatch(read(file), /queueCursor|queueParked|queue\/cursor/, `${file} never moves the Mass place itself`);
});

test('every console label is in English, Tagalog and Cebuano', () => {
  const sources = [...consoleFiles(), ...VIEWS].map(read).join('\n');
  const used = new Set([...sources.matchAll(/\bt[g]?\('((?:console|backdrop_)[A-Za-z_]*)'/g)].map((m) => m[1]));
  for (const id of ['burgundy', 'obsidian', 'ember', 'midnight']) used.add(`backdrop_${id}`);
  assert.ok(used.size > 40, `the console uses its own labels (${used.size})`);
  const text = read('shared/golive-i18n.js');
  for (const key of used) {
    const defined = [...text.matchAll(new RegExp(`^\\s+${key}: `, 'gm'))].length;
    assert.equal(defined, GOLIVE_LANGS.length, `${key} is defined once per language`);
    for (const lang of GOLIVE_LANGS) assert.notEqual(goLiveT(lang, key), key, `${key} in ${lang}`);
  }
  assert.equal(goLiveT('tl', 'consoleStaged'), 'Naka-draft: Ligtas');
  assert.equal(goLiveT('ceb', 'consoleConfirmDelete'), 'Kumpirmaha ang Pagpapas');
  assert.equal(goLiveT('en', 'consoleKicker', { state: 'Now Live', n: '03', total: '12', role: 'Sample Tag' }), 'Now Live · Segment 03 of 12 · Sample Tag');
});

test('a lineup row is selected, not played: its slides show in Jump to Cue to edit, and the projector keeps what it shows', () => {
  const mass = read('src/golive/MassLiveView.tsx');
  const pw = read('src/praise-worship/LiveView.tsx');
  // The rows pick a selection; only Go live, a slide of it, or a note drawer's Take live plays it.
  assert.match(mass, /onPick=\{\(i\) => setBrowse\(i === cursor \? null : i\)\}/);
  assert.doesNotMatch(mass, /onPick=\{\(i\) => void run\(\(\) => playMassAt\(i\)\)\}/);
  assert.match(pw, /onClick=\{\(\) => onPick\(i\)\}/);
  assert.doesNotMatch(pw, /onClick=\{\(\) => jumpTo\(i\)\}/);
  // A selected Holy Mass row's slides are built without staging them.
  const routing = read('src/planner/routing.ts');
  const builder = routing.slice(routing.indexOf('export async function queueItemFrame'), routing.indexOf('export async function takeQueueItem'));
  assert.ok(builder.length > 0);
  assert.doesNotMatch(builder, /dispatch\(/, 'queueItemFrame never touches the live state');
  // While another item is shown, the number keys still drive the item on air.
  for (const view of [mass, pw]) {
    assert.match(view, /keyTarget=\{\{ cues/);
    assert.match(view, /t\('consoleBackToLive'\)|tg\('consoleBackToLive'\)/);
  }
  for (const lang of GOLIVE_LANGS) {
    for (const key of ['consoleBrowsing', 'consoleBrowseHint', 'consoleBrowseGoLive', 'consoleBackToLive', 'consoleBrowseNoSlides', 'consoleBrowseLoading']) {
      assert.notEqual(goLiveT(lang, key), key, `${lang} has ${key}`);
    }
  }
});
