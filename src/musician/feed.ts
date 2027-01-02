import { useCallback, useEffect, useState } from 'react';
import type { MusicianSnapshot, MusicianSong } from '../../shared/musician-view.js';
import { saveCode, savedCode } from './device';

/** `code`: the access code is needed. `refused`: the laptop said no (disconnected by the operator, or the license ran out). */
export type FeedPhase = 'connecting' | 'code' | 'live' | 'lost' | 'refused';

const RETRY_MS = 2000;
/** The laptop sends something every 15 seconds. After this long with nothing the WiFi is gone, even when the browser has not noticed. */
const SILENT_MS = 40_000;

const tidy = (code: string | null) => (code ?? '').toUpperCase().replace(/[\s-]+/g, '');

/** The code from the link, or the one this device used last. */
function firstCode(): string {
  return tidy(new URLSearchParams(location.search).get('k')) || tidy(savedCode());
}

/** What a refusal says. The license notice is plain text and the rest is JSON. */
async function reasonOf(response: Response): Promise<string> {
  const text = await response.text().catch(() => '');
  try {
    return (JSON.parse(text) as { error?: string }).error ?? '';
  } catch {
    return text;
  }
}

const withCode = (code: string) => ({ headers: { 'X-Musician-Key': code }, cache: 'no-store' as const });

/** Follows the laptop: the live song at once, and every change after it. It keeps trying when the WiFi drops. */
export function useFeed() {
  const [code, setCode] = useState(firstCode);
  const [phase, setPhase] = useState<FeedPhase>(code ? 'connecting' : 'code');
  const [snapshot, setSnapshot] = useState<MusicianSnapshot | null>(null);
  const [message, setMessage] = useState('');

  const enter = useCallback((typed: string) => {
    setMessage('');
    setCode(tidy(typed));
  }, []);

  useEffect(() => {
    if (!code) return;
    let stream: EventSource | null = null;
    let retry = 0;
    let watchdog = 0;
    let over = false;
    let attempt = 0;

    const drop = () => {
      stream?.close();
      stream = null;
      window.clearTimeout(retry);
      window.clearTimeout(watchdog);
    };
    const again = () => {
      drop();
      if (over) return;
      setPhase((was) => (was === 'refused' ? was : 'lost'));
      retry = window.setTimeout(connect, RETRY_MS);
    };
    const heard = () => {
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(again, SILENT_MS);
    };

    // A plain request first: unlike the live feed, it says why it was refused.
    const connect = async () => {
      drop();
      const mine = (attempt += 1);
      const current = () => !over && mine === attempt;
      try {
        const response = await fetch('/api/musician/state', withCode(code));
        if (!current()) return;
        if (response.status === 401) {
          setMessage('That code is not the one on the laptop. Ask the operator for the new one.');
          setSnapshot(null);
          setPhase('code');
          setCode('');
          return;
        }
        if (response.status === 403) {
          const reason = await reasonOf(response);
          if (!current()) return;
          setMessage(reason);
          setPhase('refused');
          retry = window.setTimeout(connect, RETRY_MS * 5);
          return;
        }
        if (!response.ok) throw new Error(String(response.status));
        const first = (await response.json()) as MusicianSnapshot;
        if (!current()) return;
        // The code stays in the address, so a bookmark or a Home Screen shortcut opens straight into the song.
        saveCode(code);
        history.replaceState(history.state, '', `/musician?k=${code}`);
        if (first.lists) setSnapshot(first);
        setPhase('live');
      } catch {
        if (current()) again();
        return;
      }
      stream = new EventSource(`/api/musician/stream?k=${code}`);
      heard();
      stream.addEventListener('ping', heard);
      stream.onmessage = (event) => {
        heard();
        setPhase('live');
        setSnapshot(JSON.parse(event.data as string) as MusicianSnapshot);
      };
      stream.onerror = again;
    };
    void connect();

    // A phone that slept through a song asks again the moment it is picked up.
    const woken = () => document.visibilityState === 'visible' && void connect();
    document.addEventListener('visibilitychange', woken);
    return () => {
      over = true;
      drop();
      document.removeEventListener('visibilitychange', woken);
    };
  }, [code]);

  return { phase, snapshot, message, code, enter };
}

/** A whole song of the plan. It is read again when a song is saved on the laptop (`rev`). `gone` when it is no longer in the plan. */
export function useSong(id: number | null, rev: number, code: string) {
  const [state, setState] = useState<{ id: number; song: MusicianSong | null; gone: boolean } | null>(null);
  useEffect(() => {
    if (id === null || !code) return;
    let alive = true;
    let retry = 0;
    const load = () =>
      fetch(`/api/musician/song/${id}`, withCode(code))
        .then(async (response) => {
          if (response.status === 404) return alive && setState({ id, song: null, gone: true });
          if (!response.ok) throw new Error(String(response.status));
          const song = (await response.json()) as MusicianSong;
          if (alive) setState({ id, song, gone: false });
        })
        .catch(() => {
          if (alive) retry = window.setTimeout(load, RETRY_MS);
        });
    void load();
    return () => {
      alive = false;
      window.clearTimeout(retry);
    };
  }, [id, rev, code]);
  return state && state.id === id ? state : null;
}
