import type { Frame } from './live.js';

export function previewStatus(state: { projectorOn: boolean; paused: boolean; stagePeek: boolean }): { id: 'staged' | 'off' | 'paused' | 'live'; label: string };
export function previewPosition(frame: Frame | null | undefined): { index: number; total: number } | null;
export function previewLabel(frame: Frame | null | undefined, rowName?: string): string;
export function stagedSteps(frame: Frame | null | undefined): { back: boolean; next: boolean };
export function steppedFrame(frame: Frame, delta: 1 | -1): Frame | null;
export function canSendLive(projector: { staged: Frame; live: Frame; paused: boolean; beforeBlackout?: Frame | null }): boolean;
export function missingPsalmResponse(frame: Frame | null | undefined): boolean;
export function isPsalmCard(frame: Frame | null | undefined, key: string): boolean;
export function psalmDraftFrame(frame: Extract<Frame, { kind: 'text' }>, response: string): Extract<Frame, { kind: 'text' }>;
