// Tests for the CBCP Daily Readings parser: the page's headings become the Lectionary's reading types, the psalm keeps its refrain, and a
// page that changed shape is reported. The page here is a short invented one in the CBCP's markup, not a copy of its readings.
// Run with: node --test shared/cbcp-readings.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CBCP_DAILY_READINGS_URL, cbcpDayUrl, cbcpFallbackDayUrl, parseCbcpDay, readingsToSave } from './cbcp-readings.js';

const PAGE = `<html><head><script>var x = '<h3>Gospel</h3>';</script></head><body>
<div class="et_pb_text_inner"><p>March 7, 2027</p></div></div>
<div class="et_pb_text_2"><div class="et_pb_text_inner"><p>Third Sunday of Lent &amp; the Scrutinies</p></div></div>
<div class="et_pb_text_inner"><h3>Reading I<br />
<span style="color: #666666;font-size: 14px">Exodus 3:1-8a, 13-15</span></h3>
<p>Line one of reading one,<br />
line two with a caf&eacute; &#8217;s quote&nbsp;mark.</p>
<p>Second paragraph.</p>
<h3>Responsorial Psalm<br />
<span style="color: #666666;font-size: 14px">Psalm 103:1-2, 3-4</span></h3>
<p><strong>R. (8a) The Lord is kind and merciful.</strong></p>
<p>Stanza one,<br />
second line.</p>
<p><strong>R. The Lord is kind and merciful.</strong></p>
<p>Stanza two.</p>
<h3>Reading II<br /><span>1 Corinthians 10:1-6</span></h3>
<p>Second reading text.</p>
<h3>Verse Before the Gospel<br /><span>Matthew 4:17</span></h3>
<p><strong>R. Glory to you, O Christ.</strong></p>
<p>Repent, says the Lord.</p>
<h3>Gospel<br /><span>Luke 13:1-9</span></h3>
<p>Gospel text.</p>
</div></div>
<div class="et_pb_text_4"><div class="et_pb_text_inner"><h3>Saint of the Day</h3></div></div>
<p>Not part of any reading.</p>
</body></html>`;

test('a date becomes the CBCP page for it, and anything that is not a real date does not', () => {
  assert.equal(CBCP_DAILY_READINGS_URL, 'https://cbcp.ph/daily-readings/');
  assert.equal(cbcpDayUrl('2026-12-31'), 'https://cbcp.ph/readings/december-31-2026/');
  assert.equal(cbcpDayUrl('2027-03-07'), 'https://cbcp.ph/readings/march-7-2027/');
  assert.equal(cbcpDayUrl('2028-02-29'), 'https://cbcp.ph/readings/february-29-2028/');
  assert.equal(cbcpDayUrl('2027-02-29'), null);
  assert.equal(cbcpDayUrl('2027-13-01'), null);
  assert.equal(cbcpDayUrl('March 7'), null);
  assert.equal(cbcpDayUrl(undefined), null);
});

test('Reading 1, the psalm, Reading 2, the acclamation and the Gospel map to the Lectionary slots in page order', () => {
  const day = parseCbcpDay(PAGE);
  assert.equal(day.seasonInfo, 'Third Sunday of Lent & the Scrutinies');
  assert.deepEqual(
    day.readings.map((r) => [r.readingType, r.citation]),
    [
      ['First Reading', 'Exodus 3:1-8a, 13-15'],
      ['Responsorial Psalm', 'Psalm 103:1-2, 3-4'],
      ['Second Reading', '1 Corinthians 10:1-6'],
      ['Gospel Acclamation', 'Matthew 4:17'],
      ['Gospel', 'Luke 13:1-9'],
    ],
  );
});

test('line breaks and entities are kept as text, and the saint section and scripts are ignored', () => {
  const [first] = parseCbcpDay(PAGE).readings;
  assert.equal(first.rawText, 'Line one of reading one,\nline two with a café ’s quote mark.\n\nSecond paragraph.');
  assert.ok(!parseCbcpDay(PAGE).readings.some((r) => /Not part of any reading/.test(r.rawText)));
});

test('the psalm takes its response without the mark or the verse letter, and keeps the refrain between its stanzas', () => {
  const psalm = parseCbcpDay(PAGE).readings.find((r) => r.readingType === 'Responsorial Psalm');
  assert.equal(psalm.congregationResponse, 'The Lord is kind and merciful.');
  assert.equal(
    psalm.rawText,
    'R. The Lord is kind and merciful.\n\nStanza one,\nsecond line.\n\nR. The Lord is kind and merciful.\n\nStanza two.',
  );
  const accl = parseCbcpDay(PAGE).readings.find((r) => r.readingType === 'Gospel Acclamation');
  assert.equal(accl.congregationResponse, '', 'only the psalm stores a response');
  assert.match(accl.rawText, /^R\. Glory to you, O Christ\./);
});

test('the fallback URL is the WordPress query form, and a parenthetical citation before the refrain is stripped', () => {
  assert.equal(cbcpFallbackDayUrl('2026-12-13'), 'https://cbcp.ph/?daily_reading=december-13-2026');
  assert.equal(cbcpFallbackDayUrl('2027-02-29'), null);
  const page = '<h3>Responsorial Psalm<br /><span>Isaiah 12</span></h3>\n<p><strong>R. (Is 61:10b) My soul rejoices in my God.</strong></p>\n<p>Stanza.</p>';
  const psalm = parseCbcpDay(page).readings[0];
  assert.equal(psalm.congregationResponse, 'My soul rejoices in my God.');
  assert.match(psalm.rawText, /^R\. My soul rejoices in my God\./);
});

test('a page with no readings is an error, not an empty save', () => {
  assert.throws(() => parseCbcpDay('<html><body><h1>Daily Readings</h1></body></html>'), /No readings were found/);
  assert.throws(() => parseCbcpDay(''), /No readings were found/);
});

test('readings with text already saved are kept unless the operator asks to replace them', () => {
  const parsed = parseCbcpDay(PAGE);
  const day = {
    readings: [
      { readingType: 'First Reading', rawText: 'My own text' },
      { readingType: 'Responsorial Psalm', rawText: '   ', congregationResponse: 'Only a response' },
    ],
  };
  assert.deepEqual(
    readingsToSave(parsed, day).map((r) => r.readingType),
    ['Responsorial Psalm', 'Second Reading', 'Gospel Acclamation', 'Gospel'],
  );
  assert.equal(readingsToSave(parsed, day, { overwrite: true }).length, 5);
  assert.equal(readingsToSave(parsed, null).length, 5);
});

test('Sync CBCP covers the chosen date and the days after it, across month and year ends, and refuses a bad date', async () => {
  const { cbcpSyncDates } = await import('./cbcp-readings.js');
  assert.deepEqual(cbcpSyncDates('2026-12-30', 4), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.equal(cbcpSyncDates('2027-03-07').length, 7);
  assert.deepEqual(cbcpSyncDates('2027-02-30', 3), []);
  assert.equal(cbcpSyncDates('2027-03-07', 500).length, 31);
});

test('the source badge says where the readings came from: fetched now, kept offline, or the local fallback', async () => {
  const { cbcpSourceBadge } = await import('./cbcp-readings.js');
  assert.equal(cbcpSourceBadge({ fromCache: false }), 'live');
  assert.equal(cbcpSourceBadge({ fromCache: true }), 'cached');
  assert.equal(cbcpSourceBadge({ failed: true }), 'fallback');
  assert.equal(cbcpSourceBadge(null), null);
});

test('an automatic sync reports whether anything was saved and which badge the first day earns', async () => {
  const { cbcpAutoOutcome } = await import('./cbcp-readings.js');
  assert.deepEqual(cbcpAutoOutcome([{ ok: true, fromCache: false, saved: ['Gospel'] }, { ok: false }]), { changed: true, badge: 'live' });
  assert.deepEqual(cbcpAutoOutcome([{ ok: true, fromCache: true, saved: [] }]), { changed: false, badge: 'cached' });
  assert.deepEqual(cbcpAutoOutcome([{ ok: false, offline: true }]), { changed: false, badge: 'fallback' });
  assert.deepEqual(cbcpAutoOutcome([]), { changed: false, badge: 'fallback' });
});
