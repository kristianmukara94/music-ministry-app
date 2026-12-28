import { setUi, useUi } from '../../state/ui';
import type { PrimaryCategory } from '../types';

/** The kind of song the page the operator is on needs: a new song starts filed there. They can change it before saving. */
const SCOPE_OF_VIEW: Partial<Record<string, PrimaryCategory>> = { planner: 'MASS', praiseWorship: 'PRAISE_AND_WORSHIP' };

/**
 * Opens Find Lyrics over the page the operator is on, searching for `query` when there is one. Open already, it keeps its page and any song
 * being imported, and comes to the page asked from.
 */
export function openFindLyrics({ query = '', scope }: { query?: string; scope?: PrimaryCategory } = {}): void {
  const { view, findLyrics } = useUi.getState();
  setUi({ findLyrics: { view, scope: scope ?? SCOPE_OF_VIEW[view] ?? findLyrics?.scope ?? 'GENERAL', query: query.trim(), serial: (findLyrics?.serial ?? 0) + 1 } });
}

export const closeFindLyrics = () => setUi({ findLyrics: null });
