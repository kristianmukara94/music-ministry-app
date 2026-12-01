export function stripVerseNumbers(text: string | null | undefined): string;
export function acclamationFor(date: string | undefined, language?: string): string;
export function bibleDraftText(passages: readonly (readonly { text: string }[])[], readingType: string, opts?: { language?: string; date?: string }): string;
export function comparableDraft(text: string | null | undefined): string;
