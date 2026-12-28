import { sectionChip, type SectionKind } from '../../shared/lyrics-live.js';

/**
 * A colour per section kind, so verses, the chorus, bridges and outros are easy to tell apart at a glance: verses blue, a pre-chorus amber,
 * the chorus gold, bridges purple and outros emerald. A slide for the band alone (an intro, an instrumental) has a dashed edge. The labels
 * (V1, PC, C, B, INT, OUT) come from sectionChip in shared/lyrics-live.js.
 */
export const SECTION_TONE: Record<SectionKind, string> = {
  Verse: 'border-info/50 bg-info/10 text-info hover:bg-info/20',
  'Pre-Chorus': 'border-warn/50 bg-warn/10 text-warn hover:bg-warn/20',
  Chorus: 'border-accent/50 bg-accent/10 text-accent hover:bg-accent/20',
  // No theme token is purple, so the bridge takes a violet tint with the theme's own text colour, readable in the light themes too.
  Bridge: 'border-violet-500/60 bg-violet-500/15 text-fg hover:bg-violet-500/25',
  Outro: 'border-ok/50 bg-ok/10 text-ok hover:bg-ok/20',
  Tag: 'border-fg/15 bg-panel-2 text-fg/80 hover:bg-panel',
  Band: 'border-dashed border-fg/40 bg-panel-2 text-muted hover:bg-panel',
};

/** The colours of one stanza's section, by its name ("Verse 2", "Pre-Chorus"). */
export const sectionTone = (stanzaType: string) => SECTION_TONE[sectionChip(stanzaType).kind];

/** The small badge a slide card and the Chord Editor head a section with. */
export const SECTION_BADGE = 'inline-flex w-fit items-center rounded border px-1.5 py-px font-mono text-[11px] font-bold tracking-wider uppercase';
