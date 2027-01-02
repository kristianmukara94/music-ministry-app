import { useEffect, useState } from 'react';
import { bridge } from '../live/bridge';
import type { Hymn } from '../lyrics/types';

/**
 * The songs of a handout as Song Lyrics holds them, read when the print preview opens. They carry every stanza, so the intro prints even when the
 * slides a planner plays leave it out. A song that cannot be read is left out, and its row prints what the planner already knows.
 */
export function usePrintSongs(ids: readonly number[], open: boolean): Record<number, Hymn> {
  const [songs, setSongs] = useState<Record<number, Hymn>>({});
  const wanted = [...new Set(ids)].sort((a, b) => a - b).join(',');
  useEffect(() => {
    if (!open || !wanted) return undefined;
    let alive = true;
    void Promise.all(wanted.split(',').map((id) => bridge.lyrics.getHymn(Number(id)).catch(() => null))).then((loaded) => {
      if (alive) setSongs(Object.fromEntries(loaded.flatMap((h) => (h ? [[h.id, h] as const] : []))));
    });
    return () => {
      alive = false;
    };
  }, [wanted, open]);
  return songs;
}
