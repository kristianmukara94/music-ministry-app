import type { Frame } from './live.js';

type Projector = { staged: Frame; live?: Frame; paused?: boolean };
export type PreviewMode = 'auto' | 'staged' | 'live';
export const PREVIEW_MODES: readonly PreviewMode[];
export function hasStagedItem(projector: Projector | null | undefined): boolean;
export function effectivePreviewMode(state: { requested?: PreviewMode; stagePeek: boolean; paused: boolean; projector: Projector }): 'staged' | 'live';
export function previewModeBadge(mode: 'staged' | 'live', state?: { projectorOn?: boolean; paused?: boolean }): { id: 'staged' | 'paused' | 'live' | 'off'; label: string };
export function slideCounter(position: { index: number; total: number } | null | undefined): string;
export function choosePreviewMode(mode: PreviewMode, projector: Projector): { previewMode: PreviewMode; stagePeek?: true };
export const REVEAL_STAGED_UI: Readonly<{ stagePeek: true;previewMode: 'auto' }>;
