import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import type { MusicianPart, MusicianSnapshot, MusicianSongRow } from '../../shared/musician-view.js';
import { MAX_CAPO, MAX_MOVE, NOT_MOVED, TEXT_SIZES, moveOf, playedKeys, withMove, type SongMove } from '../../shared/musician-page.js';
import { canStayAwake, useDevice, useWakeLock, type DeviceSettings } from './device';
import { useFeed, useSong, type FeedPhase } from './feed';
import { Sheet, glimpse } from './Sheet';

/** Where the musician is: following the booth, in the song list, or in one whole song. */
type Place = { at: 'live' } | { at: 'songs' } | { at: 'song'; id: number };
const LIVE: Place = { at: 'live' };

/** The place, with the phone's own Back button working as it does on any page. */
function usePlace() {
  const [place, setPlace] = useState<Place>(LIVE);
  useEffect(() => {
    const back = (event: PopStateEvent) => setPlace((event.state as Place | null)?.at ? (event.state as Place) : LIVE);
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const go = useCallback((next: Place) => {
    history.pushState(next, '');
    setPlace(next);
  }, []);
  return [place, go] as const;
}

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** What is written beside a song: the key it sounds in on this device, and the shapes to play under a capo. */
function keyLine(key: string, move: SongMove, short: boolean): string {
  const { sounds, shapes } = playedKeys(key, move);
  const at = sounds ? `Key ${sounds}` : move.semitones ? `${signed(move.semitones)} semitones` : '';
  const capo = move.capo ? `Capo ${move.capo}${sounds && !short ? ` (play ${shapes})` : ''}` : '';
  return [at, capo].filter(Boolean).join(' · ');
}

function KeyBadge({ song, move, short = false }: { song: { key: string }; move: SongMove; short?: boolean }) {
  const line = keyLine(song.key, move, short);
  return line ? <span className="key-badge" data-key>{line}</span> : null;
}

interface ReadingProps {
  device: DeviceSettings;
  move: SongMove;
}

function Section({ part, songKey, device, move, tone = '', id }: ReadingProps & { part: MusicianPart; songKey: string; tone?: string; id?: string }) {
  return (
    <section className={`section ${tone}`} id={id} data-section={part.label}>
      <h2 className="label">{part.label}</h2>
      <Sheet text={part.text} songKey={songKey} move={move} chords={device.chords} />
    </section>
  );
}

// ── Following the booth ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

function LiveView({ snap, device, move, onOpen, onSongs }: ReadingProps & { snap: MusicianSnapshot; onOpen: (id: number) => void; onSongs: () => void }) {
  const { song, now } = snap;
  if (!song) {
    return (
      <div className="calm">
        <p className="calm-title">{snap.status === 'other' ? 'Reading / Announcement — no chords' : 'Waiting for the first song'}</p>
        <p className="calm-text">{snap.status === 'other' ? 'The next song shows here by itself.' : 'The song shows here as soon as it is on the screen.'}</p>
        {snap.nextSong && <NextSong song={snap.nextSong} device={device} onOpen={onOpen} />}
        {snap.lists.length > 0 && (
          <button type="button" className="button" onClick={onSongs}>
            Song list
          </button>
        )}
      </div>
    );
  }
  const id = song.id;
  return (
    <article className="song" data-live-song>
      <header className="song-head">
        <h1 className="title">{song.title}</h1>
        <KeyBadge song={song} move={move} />
        {id !== null && (
          <button type="button" className="button small" onClick={() => onOpen(id)}>
            Whole song
          </button>
        )}
      </header>
      {snap.dark && <p className="note">The congregation's screen is dark. This is where the song stopped.</p>}
      {!snap.onAir && <p className="note">The projector is off. This follows the laptop, for practice.</p>}
      {!song.chords && device.chords && <p className="note">No chords are saved for this song.</p>}
      {snap.lead.map((part, i) => (
        <Section key={`lead-${i}`} part={part} songKey={song.key} device={device} move={move} tone="lead" />
      ))}
      {now ? (
        <Section part={{ label: now.parts > 1 ? `${now.label} (${now.part + 1} of ${now.parts})` : now.label, text: now.text }} songKey={song.key} device={device} move={move} tone="now" />
      ) : (
        // The title is on the screen and the song is about to start: everything up to the first sung lines is shown at once.
        snap.ahead.map((part, i) => <Section key={`ahead-${i}`} part={part} songKey={song.key} device={device} move={move} tone={i === snap.ahead.length - 1 ? 'now' : 'lead'} />)
      )}
    </article>
  );
}

function NextSong({ song, device, onOpen }: { song: MusicianSongRow; device: DeviceSettings; onOpen: (id: number) => void }) {
  return (
    <button type="button" className="next-song" onClick={() => onOpen(song.id)}>
      <span className="next-tag">Next song</span>
      <span className="next-title">{song.title}</span>
      <KeyBadge song={song} move={moveOf(device.moves, song)} />
    </button>
  );
}

/** The strip above the controls: what comes after the live slide, or the next song when this one is ending. */
function NextUp({ snap, device, move, onOpen }: ReadingProps & { snap: MusicianSnapshot; onOpen: (id: number) => void }) {
  const { song, now, nextSong } = snap;
  if (!song || !now) return null;
  if (!snap.ahead.length) {
    return nextSong ? (
      <button type="button" className="next" onClick={() => onOpen(nextSong.id)} data-next>
        <span className="next-tag">Next song</span>
        <span className="next-line">
          <span className="next-words">{nextSong.title}</span>
        </span>
        <KeyBadge song={nextSong} move={moveOf(device.moves, nextSong)} />
      </button>
    ) : null;
  }
  const body = snap.ahead.map((part, i) => {
    const seen = glimpse(part.text, song.key, move);
    return (
      <span key={i} className="next-line">
        <b className="next-label">{part.label === now.label && now.part + 1 < now.parts ? `${part.label}, continued` : part.label}</b>
        {'words' in seen ? <span className="next-words">{seen.words}</span> : device.chords ? <span className="next-chords">{seen.chords.map((chord, j) => <span key={j} className="chord">{chord}</span>)}</span> : null}
      </span>
    );
  });
  const id = song.id;
  return (
    <button type="button" className="next" disabled={id === null} onClick={() => id !== null && onOpen(id)} data-next>
      <span className="next-tag">Next up</span>
      <span className="next-lines">{body}</span>
    </button>
  );
}

// ── Browsing ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const LIST_NAME = { mass: 'Holy Mass', pw: 'Praise & Worship', setlist: 'Setlist' };

function SongList({ snap, device, onOpen }: { snap: MusicianSnapshot; device: DeviceSettings; onOpen: (id: number) => void }) {
  if (!snap.lists.length) {
    return (
      <div className="calm">
        <p className="calm-title">No songs yet</p>
        <p className="calm-text">The songs show here when the operator loads a Holy Mass plan, a Praise &amp; Worship lineup, or has a setlist for the coming days.</p>
      </div>
    );
  }
  return (
    <div className="lists">
      {snap.lists.map((list) => (
        <section key={list.id}>
          <h2 className="list-name">
            {LIST_NAME[list.kind]}
            {list.name && <span>{list.name}</span>}
          </h2>
          <ol className="list">
            {list.songs.map((song, i) => {
              const live = snap.song?.id === song.id;
              return (
                <li key={`${song.id}-${i}`}>
                  <button type="button" className={`row ${live ? 'live' : ''}`} onClick={() => onOpen(song.id)}>
                    <span className="row-text">
                      <span className="row-title">{song.title}</span>
                      {(song.part || !song.chords) && <span className="row-part">{[song.part, song.chords ? '' : 'lyrics only'].filter(Boolean).join(' · ')}</span>}
                    </span>
                    {live && <span className="live-tag">Live</span>}
                    <KeyBadge song={song} move={moveOf(device.moves, song)} short />
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}

function WholeSong({ id, snap, code, device, onBack }: { id: number; snap: MusicianSnapshot; code: string; device: DeviceSettings; onBack: () => void }) {
  const found = useSong(id, snap.rev, code);
  const song = found?.song ?? null;
  const livePosition = snap.song?.id === id ? snap.now?.position ?? null : null;
  const opened = useRef(false);
  // Opens at the section that is live now. After that the musician scrolls: the page does not pull them along.
  useLayoutEffect(() => {
    if (!song || opened.current) return;
    opened.current = true;
    if (livePosition) document.getElementById(`section-${livePosition}`)?.scrollIntoView({ block: 'start' });
  }, [song, livePosition]);

  const back = (
    <button type="button" className="button small" onClick={onBack}>
      ‹ Songs
    </button>
  );
  if (!song) return <div className="song"><header className="song-head">{back}</header><p className="calm-text">{found?.gone ? 'That song is no longer in the plan.' : 'Opening…'}</p></div>;
  const move = moveOf(device.moves, song);
  return (
    <article className="song whole" data-whole-song>
      <header className="song-head">
        {back}
        <h1 className="title">{song.title}</h1>
        <KeyBadge song={song} move={move} />
      </header>
      {song.composer && <p className="composer">{song.composer}</p>}
      {!song.chords && device.chords && <p className="note">No chords are saved for this song.</p>}
      {song.sections.map((part, i) => (
        <Section key={i} id={part.position === null ? undefined : `section-${part.position}`} part={part} songKey={song.key} device={device} move={move} tone={part.position !== null && part.position === livePosition ? 'current' : ''} />
      ))}
    </article>
  );
}

// ── The controls ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

function Step({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" className="step" aria-label={label} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

interface ControlsProps {
  song: { id: number; key: string } | null;
  device: DeviceSettings;
  change: (patch: Partial<DeviceSettings>) => void;
}

/** Key, text size, chords, and the panel with the capo and the rest. All of it is this device's own. */
function Controls({ song, device, change }: ControlsProps) {
  const [open, setOpen] = useState(false);
  const move = song ? moveOf(device.moves, song) : NOT_MOVED;
  const { sounds, shapes } = playedKeys(song?.key ?? '', move);
  const set = (patch: Partial<SongMove>) => song && change({ moves: withMove(device.moves, song, patch) });
  const size = (by: number) => change({ size: Math.min(TEXT_SIZES.length - 1, Math.max(0, device.size + by)) });

  const capo = (
    <div className="group capo" role="group" aria-label="Capo">
      <Step label="Capo down one fret" disabled={!song || move.capo <= 0} onClick={() => set({ capo: move.capo - 1 })}>−</Step>
      <span className="value" aria-live="polite">
        <small>Capo</small>
        {move.capo || 'Off'}
      </span>
      <Step label="Capo up one fret" disabled={!song || move.capo >= MAX_CAPO} onClick={() => set({ capo: move.capo + 1 })}>+</Step>
    </div>
  );

  return (
    <footer className="controls">
      {open && (
        <div className="panel" id="more-panel">
          <div className="panel-row">
            {capo}
            <p className="panel-text">{move.capo ? (sounds ? `Sounds in ${sounds}. Play ${shapes} shapes with the capo on fret ${move.capo}.` : `Chords are shown ${move.capo} lower, for a capo on fret ${move.capo}.`) : 'With a capo the chords change to the shapes you play. The song stays in the same key.'}</p>
          </div>
          <div className="panel-row buttons">
            <button type="button" className="button" disabled={!song || (!move.semitones && !move.capo)} onClick={() => set({ semitones: 0, capo: 0 })}>
              Reset key
            </button>
            <button type="button" className="button" onClick={() => change({ theme: device.theme === 'dark' ? 'light' : 'dark' })}>
              {device.theme === 'dark' ? 'Light screen' : 'Dark screen'}
            </button>
            {canStayAwake() && (
              <button type="button" className="button" aria-pressed={device.awake} onClick={() => change({ awake: !device.awake })}>
                Keep screen on: {device.awake ? 'yes' : 'no'}
              </button>
            )}
          </div>
          {!canStayAwake() && <p className="panel-text">{AWAKE_TIP}</p>}
          <p className="panel-text">These settings are only for this device. Nothing here changes the laptop, the projector or anyone else's page.</p>
        </div>
      )}
      <div className="bar">
        <div className="group" role="group" aria-label="Key">
          <Step label="Key down a semitone" disabled={!song || move.semitones <= -MAX_MOVE} onClick={() => set({ semitones: move.semitones - 1 })}>−</Step>
          <span className="value" aria-live="polite" data-bar-key>
            <small>Key</small>
            {sounds || (song && move.semitones ? signed(move.semitones) : '–')}
          </span>
          <Step label="Key up a semitone" disabled={!song || move.semitones >= MAX_MOVE} onClick={() => set({ semitones: move.semitones + 1 })}>+</Step>
        </div>
        <div className="wide-only">{capo}</div>
        <div className="group" role="group" aria-label="Text size">
          <Step label="Smaller text" disabled={device.size <= 0} onClick={() => size(-1)}>A−</Step>
          <Step label="Larger text" disabled={device.size >= TEXT_SIZES.length - 1} onClick={() => size(1)}>A+</Step>
        </div>
        <button type="button" className="step toggle" aria-pressed={device.chords} onClick={() => change({ chords: !device.chords })}>
          Chords
        </button>
        <button type="button" className="step" aria-label="More settings" aria-expanded={open} aria-controls="more-panel" onClick={() => setOpen((was) => !was)}>
          {open ? '×' : '⋯'}
        </button>
      </div>
    </footer>
  );
}

const AWAKE_TIP =
  'This page cannot keep the screen on by itself over church WiFi. iPhone and iPad: Settings, Display & Brightness, Auto-Lock, Never. Android: Settings, Display, Screen timeout.';

// ── The page ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

function CodeForm({ message, onCode }: { message: string; onCode: (code: string) => void }) {
  const [typed, setTyped] = useState('');
  const ready = typed.replace(/[\s-]+/g, '').length === 8;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready) onCode(typed);
  };
  return (
    <form className="calm code" onSubmit={submit}>
      <h1 className="calm-title">Musicians View</h1>
      <p className="calm-text">Scan the QR code on the laptop, or type the access code under it.</p>
      <label htmlFor="code" className="sr">
        Access code
      </label>
      <input id="code" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="ABCD-EFGH" maxLength={12} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} />
      <button type="submit" className="button" disabled={!ready}>
        Open
      </button>
      {message && <p className="warning" role="alert">{message}</p>}
    </form>
  );
}

const PHASE_TEXT: Record<FeedPhase, string> = { connecting: 'Connecting…', code: '', live: 'Following', lost: 'Reconnecting…', refused: 'Not connected' };

export function MusicianApp() {
  const { phase, snapshot: snap, message, code, enter } = useFeed();
  const [device, change] = useDevice();
  const [place, go] = usePlace();
  const main = useRef<HTMLElement>(null);
  useWakeLock(device.awake && phase !== 'code');

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = device.theme;
  }, [device.theme]);

  const following = place.at === 'live';
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = 0;
  }, [place]);
  // A new slide starts at its top, whatever was scrolled to on the one before. Someone browsing is left where they are.
  const slide = snap ? [snap.song?.id ?? snap.song?.title, snap.now?.position, snap.now?.part, snap.now?.text].join('|') : '';
  useLayoutEffect(() => {
    if (following && main.current) main.current.scrollTop = 0;
  }, [slide, following]);

  if (phase === 'code') return <div className="page"><CodeForm key={message} message={message} onCode={enter} /></div>;
  if (!snap || phase === 'refused') {
    return (
      <div className="page">
        <div className="calm">
          <p className="calm-title">{phase === 'refused' ? 'This page is closed' : phase === 'lost' ? 'The laptop cannot be reached' : 'Connecting…'}</p>
          <p className="calm-text">{phase === 'refused' ? message : phase === 'lost' ? "Check that this device is on the same WiFi as the laptop. It keeps trying." : ''}</p>
        </div>
      </div>
    );
  }

  const liveSong = snap.song?.id == null ? null : { id: snap.song.id, key: snap.song.key };
  const opened = place.at === 'song' ? snap.lists.flatMap((list) => list.songs).concat([snap.song, snap.nextSong].filter((s): s is MusicianSongRow & { part: string } => s?.id != null)).find((s) => s.id === place.id) ?? null : null;
  // The song the key buttons move. One with no chords and no key has nothing to move.
  const shown = place.at === 'song' ? opened : place.at === 'live' ? snap.song : null;
  const inHand = shown && shown.id !== null && (shown.chords || shown.key) ? { id: shown.id, key: shown.key } : null;
  const liveMove = liveSong ? moveOf(device.moves, liveSong) : NOT_MOVED;
  const open = (id: number) => go({ at: 'song', id });

  return (
    <div className="page">
      <nav className="top">
        <div className="tabs" role="tablist" aria-label="View">
          <button type="button" role="tab" aria-selected={place.at === 'live'} onClick={() => go(LIVE)}>
            Live
          </button>
          <button type="button" role="tab" aria-selected={place.at !== 'live'} onClick={() => go({ at: 'songs' })}>
            Songs
          </button>
        </div>
        <span className="top-title">{place.at === 'live' ? snap.song?.title : opened?.title}</span>
        <span className={`link ${phase}`} role="status">
          {PHASE_TEXT[phase]}
        </span>
      </nav>

      <main ref={main} className="main" style={{ '--size': TEXT_SIZES[device.size] } as CSSProperties}>
        {!canStayAwake() && !device.tipSeen && (
          <div className="tip">
            <p>{AWAKE_TIP}</p>
            <button type="button" className="button small" onClick={() => change({ tipSeen: true })}>
              Got it
            </button>
          </div>
        )}
        {place.at === 'live' && <LiveView snap={snap} device={device} move={liveMove} onOpen={open} onSongs={() => go({ at: 'songs' })} />}
        {place.at === 'songs' && <SongList snap={snap} device={device} onOpen={open} />}
        {place.at === 'song' && <WholeSong key={place.id} id={place.id} snap={snap} code={code} device={device} onBack={() => go({ at: 'songs' })} />}
      </main>

      {place.at === 'live' ? (
        <NextUp snap={snap} device={device} move={liveMove} onOpen={open} />
      ) : (
        <button type="button" className="next back-live" onClick={() => go(LIVE)}>
          <span className="next-tag">Live</span>
          <span className="next-line">
            <span className="next-words">{snap.song ? [snap.song.title, snap.now?.label].filter(Boolean).join(' · ') : 'No song on the screen'}</span>
          </span>
          <b className="back-live-go">Back to Live</b>
        </button>
      )}
      <Controls song={inHand} device={device} change={change} />
    </div>
  );
}
