export function gloriaOmitted(readingsDate: string | null | undefined, planName?: string): boolean;
export function gospelAcclamationOf(rawText: string | null | undefined, date: string, language?: 'en' | 'tl' | 'ceb'): { response: string; verse: string } | null;
export function acclamationMatches(rawText: string | null | undefined, language: 'en' | 'tl' | 'ceb'): boolean;
