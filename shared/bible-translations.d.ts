export const NABRE_ID: 'NABRE';
export const NABRE_FOOTER: string;
export const NABRE_TRANSLATION: { id: 'NABRE'; name: string; language: 'en'; license: string; attribution: string };
export const MAX_PACK_BYTES: number;
export interface CanonBook {
  number: number;
  code: string;
  name: string;
  testament: 'OT' | 'NT';
}
export const CATHOLIC_CANON: CanonBook[];
export const DEUTEROCANONICAL_CODES: string[];
export function canonBookByCode(code: string): CanonBook | null;
export function canonBookByNumber(number: number): CanonBook | null;
export function apiBibleFooter(copyright: string | null | undefined, translationName?: string): string;
export function translationFooter(
  translation: { id: string; name?: string; license: string; attribution: string; source?: string; copyright?: string } | null | undefined,
  licenseLabel?: string,
): string;
export function isInstalled(translation: { installed?: boolean } | null | undefined): boolean;
export function validateBiblePack(data: unknown): {
  translation: { id: 'NABRE'; name: string; language: 'en'; license: string; attribution: string };
  books: CanonBook[];
  verses: [number, number, number, string][];
  bookCount: number;
};
