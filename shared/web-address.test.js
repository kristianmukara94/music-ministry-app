// The Find Lyrics search bar: words are searched, web addresses open, anything else is refused. Run with: node --test shared/web-address.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressToUrl, isLocalHost, isSearchPage, isWebUrl, searchUrl, siteOf } from './web-address.js';

test('words become a search for lyrics and chords, at the source chosen', () => {
  assert.equal(addressToUrl('Amazing Grace').url, 'https://www.google.com/search?q=Amazing%20Grace%20lyrics%20chords');
  assert.equal(addressToUrl('amazing grace chords').url, 'https://www.google.com/search?q=amazing%20grace%20chords');
  assert.equal(addressToUrl('Amazing Grace', 'genius').url, 'https://genius.com/search?q=Amazing%20Grace');
  assert.equal(addressToUrl('Amazing Grace', 'ultimate-guitar').url, 'https://www.ultimate-guitar.com/search.php?search_type=title&value=Amazing%20Grace');
  assert.equal(addressToUrl('Psalm 23: The Lord is my shepherd').url.startsWith('https://www.google.com/search?q=Psalm%2023%3A'), true);
  assert.equal(addressToUrl('St. Francis').url.startsWith('https://www.google.com/search?q='), true);
  assert.equal(addressToUrl('a & b #1?').url, 'https://www.google.com/search?q=a%20%26%20b%20%231%3F%20lyrics%20chords');
  assert.equal(searchUrl('', 'genius'), 'https://genius.com/');
  assert.deepEqual(addressToUrl('   '), { error: 'empty' });
});

test('a web address opens as it is; a bare one gets https', () => {
  assert.equal(addressToUrl('https://genius.com/x-lyrics').url, 'https://genius.com/x-lyrics');
  assert.equal(addressToUrl('genius.com/John-newton-amazing-grace-lyrics').url, 'https://genius.com/John-newton-amazing-grace-lyrics');
  assert.equal(addressToUrl('http://hymnary.org').url, 'http://hymnary.org/');
});

test('files, scripts, local addresses and any other protocol are refused', () => {
  for (const text of [
    'file:///C:/Windows/System32/drivers/etc/hosts', 'FILE://server/share', 'javascript:alert(1)', 'data:text/html,<script>1</script>', 'blob:https://x.com/1', 'about:blank',
    'chrome://settings', 'devtools://devtools', 'view-source:https://x.com', 'ftp://x.com/a', 'apccmma://media/1', 'ws://x.com', 'http://localhost:5173/', 'http://127.0.0.1:8080/', 'http://192.168.1.1/',
    'https://user:pass@genius.com/', 'http://[::1]/', 'http://router/',
  ]) {
    assert.deepEqual(addressToUrl(text), { error: 'blocked' }, text);
    assert.equal(isWebUrl(text), false, text);
  }
  assert.equal(isWebUrl('https://www.ultimate-guitar.com/tab/1'), true);
  assert.equal(isWebUrl(undefined), false);
});

test("this computer's and the church network's own addresses are local", () => {
  for (const host of ['localhost', 'app.localhost', '10.0.0.5', '172.20.1.1', '169.254.1.1', '0.0.0.0', '100.100.1.1', 'printer.local', '[fe80::1]', 'fd00::1', '::ffff:192.168.0.1', '']) assert.equal(isLocalHost(host), true, host);
  for (const host of ['genius.com', '8.8.8.8', '172.32.0.1', '2606:4700::1111']) assert.equal(isLocalHost(host), false, host);
});

test('a page is matched to its extractor by its real host', () => {
  assert.equal(siteOf('https://genius.com/a'), 'genius');
  assert.equal(siteOf('https://tabs.ultimate-guitar.com/tab/x'), 'ultimate-guitar');
  assert.equal(siteOf('https://notgenius.com/a'), 'page');
  assert.equal(siteOf('https://genius.com.evil.test/a'), 'page');
  assert.equal(isSearchPage('https://www.google.com/search?q=x'), true);
  assert.equal(isSearchPage('https://www.google.com.ph/search?q=x'), true);
  assert.equal(isSearchPage('https://www.ultimate-guitar.com/search.php?value=x'), true);
  assert.equal(isSearchPage('https://genius.com/John-newton-amazing-grace-lyrics'), false);
});
