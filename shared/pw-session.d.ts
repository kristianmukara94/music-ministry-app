export const PW_TIME_PRESETS: readonly string[];
export const PW_LANGUAGES: readonly string[];
export const PW_NAME_PRESETS: readonly ('praise' | 'prayer' | 'youth' | 'holyHour')[];

export function sessionSchedule(session: { id?: number; sessionTime?: string; sessionLanguage?: string } | null | undefined): {
  id?: number;
  massTime: string;
  massLanguage: string;
};

export function songLanguageOfSession(session: { sessionLanguage?: string } | null | undefined): 'EN' | 'TL' | 'CEB' | '';

export function previousPwSessions<T extends { id: number; liturgicalDate: string; segmentCount: number }>(sessions: readonly T[], iso: string): T[];
export function withoutCopySuffix(name: string): string;
export function matchesPresetName(name: string, preset: string): boolean;

export function previousPwSession<T extends { id: number; liturgicalDate: string; segmentCount: number }>(sessions: readonly T[], iso: string): T | null;
