import type { MassSlot } from './mass-slots.js';
import type { PwGroup, PwSegment } from './pw.js';

export interface AddedSong {
  id: number;
  title: string;
  /** Every song category it is filed under, primary first. */
  categories: string[];
  /** The Mass slot group its category stands for: 'Entrance', 'Communion' … */
  category: string;
}
export function massWithSong<T extends { block: string; module: string; sourceId: string; label: string; slot?: string | null }>(items: T[], song: AddedSong): { items: T[]; slot: MassSlot | null };
export function lineupWithSong(segments: PwSegment[], groups: PwGroup[], song: Pick<AddedSong, 'id' | 'title' | 'categories'>, key: string): { segments: PwSegment[]; index: number };
