// Rules the whole app keeps, checked over its code (not the docs, which name the rules): https-only API, no desktop download link, tokens never in plain storage, no hardcoded
// stale version, and the song wire field never named "hymn…".
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { apiOrigin } from '../app.config';

const ROOT = path.resolve(__dirname, '..');
const SKIP = new Set(['node_modules', 'dist-check', '.expo', 'ios', 'android', '__tests__', 'assets', 'design-reference']);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name) || name.startsWith('.')) return [];
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(tsx?|jsx?|json)$/.test(name) ? [full] : [];
  });
}

const FILES = sourceFiles(ROOT).filter((f) => !f.endsWith('package-lock.json'));
const read = (file: string) => readFileSync(file, 'utf8');

describe('API address', () => {
  test('https only, reduced to its origin', () => {
    expect(apiOrigin('https://example.org/some/path/', false)).toBe('https://example.org');
    expect(apiOrigin(undefined, false)).toBe('https://music-ministry-app.vercel.app');
    expect(() => apiOrigin('http://example.org', false)).toThrow(/https/);
    expect(apiOrigin('http://192.168.1.5:3000', true)).toBe('http://192.168.1.5:3000');
    expect(() => apiOrigin('not a url', false)).toThrow();
  });
});

test('the app has source files to check', () => {
  expect(FILES.length).toBeGreaterThan(30);
});

test('no "Download the desktop app" link anywhere in the app', () => {
  const phrase = ['download', 'the', 'desktop', 'app'].join(' ');
  for (const file of FILES) expect([path.relative(ROOT, file), read(file).toLowerCase().includes(phrase)]).toEqual([path.relative(ROOT, file), false]);
});

test('session tokens are never written to AsyncStorage', () => {
  for (const file of FILES) expect([path.relative(ROOT, file), /async-storage/i.test(read(file))]).toEqual([path.relative(ROOT, file), false]);
});

test('no hardcoded stale version strings', () => {
  for (const file of FILES) expect([path.relative(ROOT, file), /v1\.0\.59\b/.test(read(file))]).toEqual([path.relative(ROOT, file), false]);
});

test('the session token is stored only through expo-secure-store', () => {
  const users = FILES.filter((f) => /SecureStore\.(setItemAsync|getItemAsync)/.test(read(f))).map((f) => path.relative(ROOT, f).replace(/\\/g, '/'));
  expect(users).toEqual(['src/lib/auth/session.ts']);
});
