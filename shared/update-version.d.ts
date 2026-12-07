import type { UpdateEvent, UpdateInfo } from '../src/settings/types';

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  pre: string[];
}

export function parseVersion(text: unknown): ParsedVersion | null;
export function compareVersions(a: string, b: string): -1 | 0 | 1;
export function isNewerVersion(candidate: string, installed: string): boolean;
export function versionOfTag(tag: unknown): string | null;

export interface LatestRelease {
  version: string;
  releaseDate: string | null;
  notes: string;
  releaseUrl: string | null;
  downloadUrl: string | null;
}
export function readLatestRelease(release: unknown): LatestRelease | null;

export type UpdateErrorKind = 'signature' | 'network' | 'other';
export const SIGNATURE_ERROR_MESSAGE: string;
export const NETWORK_ERROR_MESSAGE: string;
export const GITHUB_INSTALLER_LABEL: string;
export function describeUpdateError(input: unknown): { kind: UpdateErrorKind; message: string };

export const PANEL_DISMISS_KEY: string;
export function dismissedVersion(storage: Pick<Storage, 'getItem'> | null | undefined): string | null;
export function clearDismissed(storage: Pick<Storage, 'removeItem'> | null | undefined): void;
export function dismissVersion(storage: Pick<Storage, 'setItem'> | null | undefined, version: string): void;

export type PanelPhase = 'hidden' | 'available' | 'downloading' | 'paused' | 'ready' | 'error';

export interface PanelState {
  phase: PanelPhase;
  update: UpdateInfo | null;
  percent: number;
  message: string | null;
  errorKind: UpdateErrorKind | null;
  acted: boolean;
}

export const PANEL_HIDDEN: PanelState;
export function panelReducer(state: PanelState, event: UpdateEvent | null | undefined): PanelState;
export function panelActed(state: PanelState): PanelState;

export type PanelAction = 'download' | 'download-anyway' | 'open-download' | 'install';

export interface PanelView {
  badge: string;
  title: string;
  installed: string;
  notes: string[];
  progress: string | null;
  primary: { action: PanelAction; label: string } | null;
  secondary: { action: PanelAction; label: string } | null;
  message: string | null;
}

export function panelView(state: PanelState, installed: string, dismissed: string | null): PanelView | null;
export function highlights(notes: string | null | undefined): string[];
