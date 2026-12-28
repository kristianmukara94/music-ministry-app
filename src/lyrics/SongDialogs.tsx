import { useEffect, useState } from 'react';
import { bridge } from '../live/bridge';
import { alertDialog } from '../components/AppDialog';
import { setUi, useUi } from '../state/ui';
import { AddSongModal } from './AddSongModal';
import { ChordEditorModal } from './chords/ChordEditorModal';
import { useLyT } from './strings';
import type { Hymn } from './types';

/**
 * The song windows that open over any page: the Chord Editor, and the Edit Hymn form as Find Lyrics opens it. A save sends lyrics:changed to
 * every window, so each page that shows the song reads it again.
 */
export function SongDialogs() {
  const t = useLyT();
  const chordEditor = useUi((s) => s.chordEditor);
  const songForm = useUi((s) => s.songForm);
  const [hymn, setHymn] = useState<Hymn | null>(null);

  useEffect(() => {
    if (songForm === null) return setHymn(null);
    let live = true;
    bridge.lyrics
      .getHymn(songForm)
      .catch(() => null)
      .then((song) => {
        if (!live) return;
        if (song && !song.deletedAt) return setHymn(song);
        setUi({ songForm: null });
        void alertDialog(t('ceMissing'));
      });
    return () => {
      live = false;
    };
  }, [songForm]);

  const closeForm = () => setUi({ songForm: null });
  return (
    <>
      {hymn && hymn.id === songForm && <AddSongModal key={hymn.id} hymn={hymn} onClose={closeForm} onSaved={closeForm} onImported={closeForm} />}
      {chordEditor !== null && <ChordEditorModal key={chordEditor} hymnId={chordEditor} onClose={() => setUi({ chordEditor: null })} />}
    </>
  );
}
