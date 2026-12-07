// The installer signature check: what it accepts and what it refuses, without running PowerShell.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSignatureVerifier, dnValue, judgeSignature, PINNED_THUMBPRINTS } from './update-signature.js';

const FILE = 'C:\\Users\\x\\AppData\\Local\\apccmma-updater\\pending\\temp-APCCMMA-Setup-1.0.107.exe';
const PIN = PINNED_THUMBPRINTS[0];
const OTHER = '0123456789ABCDEF0123456789ABCDEF01234567';
const NAMES = ['APCCMMA Presentation'];
const sig = (Status, Thumbprint = PIN, Subject = 'CN=APCCMMA Presentation') => ({ Status, Thumbprint, Subject, Path: FILE });

test('accepts a valid signature by the publisher, and the pinned certificate when only its root is untrusted', () => {
  assert.equal(judgeSignature(sig(0, OTHER), NAMES, FILE), null, 'Valid + matching CN, as electron-updater accepts');
  assert.equal(judgeSignature(sig(0), NAMES, FILE), null);
  assert.equal(judgeSignature(sig(1), NAMES, FILE), null, 'UnknownError: self-signed root not trusted');
  assert.equal(judgeSignature(sig(4), NAMES, FILE), null, 'NotTrusted');
  assert.equal(judgeSignature(sig(1, PIN.toLowerCase().replace(/(..)/g, '$1 ')), NAMES, FILE), null, 'thumbprint case and spaces ignored');
});

test('refuses look-alike certificates, unsigned and tampered files, and a result for another file', () => {
  assert.match(judgeSignature(sig(1, OTHER), NAMES, FILE), /APCCMMA Presentation \(UnknownError\)/, 'same CN, other certificate');
  assert.ok(judgeSignature(sig(4, OTHER), NAMES, FILE));
  assert.ok(judgeSignature(sig(0, OTHER, 'CN=Someone Else'), NAMES, FILE));
  assert.ok(judgeSignature(sig(0, OTHER, 'CN=APCCMMA Presentation Fake'), NAMES, FILE), 'no substring match');
  assert.ok(judgeSignature({ Status: 2, Path: FILE, Subject: null, Thumbprint: null }, NAMES, FILE), 'NotSigned');
  assert.ok(judgeSignature(sig(3), NAMES, FILE), 'HashMismatch, even with the pinned certificate');
  assert.ok(judgeSignature(sig(5), NAMES, FILE));
  assert.ok(judgeSignature({ ...sig(1), Path: 'C:\\other.exe' }, NAMES, FILE));
  assert.ok(judgeSignature(null, NAMES, FILE));
});

test('a full distinguished name must match every attribute', () => {
  assert.equal(judgeSignature(sig(0, OTHER, 'CN=APCCMMA Presentation, O=Parish'), ['CN=APCCMMA Presentation, O=Parish'], FILE), null);
  assert.ok(judgeSignature(sig(0, OTHER, 'CN=APCCMMA Presentation, O=Other'), ['CN=APCCMMA Presentation, O=Parish'], FILE));
  assert.equal(dnValue('CN="A, B", O=C', 'CN'), 'A, B');
});

test('the verifier quotes the path for PowerShell and refuses when PowerShell fails', async () => {
  let script;
  const quiet = { warn() {}, info() {} };
  const ok = createSignatureVerifier({
    log: quiet,
    run: (_exe, args, _opts, done) => {
      script = args.at(-1);
      done(null, JSON.stringify({ ...sig(1), Path: "C:\\it's.exe" }));
    },
  });
  assert.equal(await ok(NAMES, "C:\\it's.exe"), null);
  assert.match(script, /-LiteralPath 'C:\\it''s\.exe'/);

  const broken = createSignatureVerifier({ log: quiet, run: (_e, _a, _o, done) => done(new Error('spawn powershell.exe ENOENT')) });
  assert.equal(await broken(NAMES, FILE), 'the signature could not be checked');
  const garbage = createSignatureVerifier({ log: quiet, run: (_e, _a, _o, done) => done(null, 'not json') });
  assert.ok(await garbage(NAMES, FILE));
});
