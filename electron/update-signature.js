import { execFile } from 'node:child_process';
import path from 'node:path';

// The installer's signature check, used in place of electron-updater's own (autoUpdater.verifyUpdateCodeSignature).
//
// Releases are signed with the parish's self-signed certificate "CN=APCCMMA Presentation". On a PC that does not trust that
// certificate's root, Windows reports Status 1 (UnknownError: "terminated in a root certificate which is not trusted") or
// 4 (NotTrusted), and electron-updater rejects every update. This check accepts what electron-updater accepts (a valid
// signature whose subject CN is a publisherName from app-update.yml), and also those two statuses when the signer is the
// pinned certificate, compared by thumbprint: anyone can make a self-signed certificate with the same CN, nobody else can
// make one with this thumbprint. A tampered file is still refused: Windows reports HashMismatch (3) for it, and before this
// check runs electron-updater has already compared the download with the SHA-512 in the release's latest.yml.
//
// To move to a new certificate, add its thumbprint here in a release signed with the old one, then sign with the new one.

/** SHA-1 thumbprints of the certificates releases are signed with. Upper case, no spaces. */
export const PINNED_THUMBPRINTS = Object.freeze(['C9C6FF08F9FB07AA401D977D7DA9471011DBCA30']);

// System.Management.Automation.SignatureStatus
const VALID = 0;
const UNKNOWN_ERROR = 1;
const NOT_TRUSTED = 4;
const STATUS_NAMES = ['Valid', 'UnknownError', 'NotSigned', 'HashMismatch', 'NotTrusted', 'NotSupportedFileFormat', 'Incompatible'];
const TIMEOUT_MS = 20 * 1000;

/** The value of one attribute in a distinguished name such as "CN=APCCMMA Presentation, O=Parish", or null. */
export function dnValue(dn, key) {
  for (const part of String(dn ?? '').split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim().toUpperCase() === key) return part.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
  }
  return null;
}

/** True when the subject matches one publisher name: every attribute of a full DN, or the CN for a plain name. */
function matchesPublisher(subject, name) {
  if (/^\s*[A-Za-z]+\s*=/.test(name)) {
    const keys = name.split(',').map((part) => part.split('=')[0].trim().toUpperCase()).filter(Boolean);
    return keys.every((key) => dnValue(name, key) === dnValue(subject, key));
  }
  return name === dnValue(subject, 'CN');
}

/**
 * The verdict on one Get-AuthenticodeSignature result: null to accept, or a short reason to refuse. electron-updater puts
 * the reason in the error it throws, so it never holds the certificate dump.
 */
export function judgeSignature(info, publisherNames, file, pinned = PINNED_THUMBPRINTS) {
  if (!info || typeof info !== 'object') return 'the signature could not be read';
  const status = Number(info.Status);
  const statusName = STATUS_NAMES[status] ?? `status ${info.Status}`;
  const subject = typeof info.Subject === 'string' ? info.Subject : '';
  const thumbprint = typeof info.Thumbprint === 'string' ? info.Thumbprint.replace(/\s/g, '').toUpperCase() : '';
  if (!subject || !thumbprint) return `the installer is not signed (${statusName})`;
  if (typeof info.Path === 'string' && info.Path && path.normalize(info.Path).toLowerCase() !== path.normalize(file).toLowerCase()) {
    return 'the signature was read from a different file';
  }
  const names = (Array.isArray(publisherNames) ? publisherNames : [publisherNames]).filter((name) => typeof name === 'string' && name);
  const pinnedSigner = pinned.includes(thumbprint);
  if (status === VALID && (pinnedSigner || names.some((name) => matchesPublisher(subject, name)))) return null;
  // The self-signed root is not trusted on this PC, but the signer is the parish's own certificate.
  if ((status === UNKNOWN_ERROR || status === NOT_TRUSTED) && pinnedSigner) return null;
  return `signed by ${dnValue(subject, 'CN') ?? 'an unknown publisher'} (${statusName}), expected ${names.join(' | ') || 'the APCCMMA certificate'}`;
}

/** A path inside a single-quoted PowerShell string: a quote is doubled, so the path can never end the string. */
const psQuote = (text) => `'${String(text).replace(/'/g, "''")}'`;

/** Runs Get-AuthenticodeSignature on one file and resolves with the fields judgeSignature reads. */
function readSignature(file, run) {
  const script = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    `$s = Get-AuthenticodeSignature -LiteralPath ${psQuote(file)}`,
    '$c = $s.SignerCertificate',
    '[pscustomobject]@{ Status = [int]$s.Status; Path = $s.Path; Subject = $(if ($c) { $c.Subject } else { $null }); Thumbprint = $(if ($c) { $c.Thumbprint } else { $null }) } | ConvertTo-Json -Compress',
  ].join('; ');
  // An empty PSModulePath stops a PowerShell 7 module path from breaking Windows PowerShell (electron-builder issue 7127).
  const env = { ...process.env, PSModulePath: '' };
  const args = ['-NoProfile', '-NonInteractive', '-InputFormat', 'None', '-Command', script];
  return new Promise((resolve, reject) => {
    run('powershell.exe', args, { timeout: TIMEOUT_MS, windowsHide: true, env }, (err, stdout) => {
      if (err) return reject(err);
      try {
        resolve(JSON.parse(String(stdout).trim()));
      } catch {
        reject(new Error('PowerShell gave no signature information.'));
      }
    });
  });
}

/**
 * The function for autoUpdater.verifyUpdateCodeSignature: (publisherNames, file) → null to install, or a reason to refuse.
 * When PowerShell cannot run, the update is refused: the operator can still download the installer from GitHub.
 */
export function createSignatureVerifier({ run = execFile, log = console } = {}) {
  return async (publisherNames, file) => {
    let info;
    try {
      info = await readSignature(file, run);
    } catch (err) {
      log.warn?.('[updater] could not read the installer signature:', err?.message ?? err);
      return 'the signature could not be checked';
    }
    const verdict = judgeSignature(info, publisherNames, file);
    if (verdict) log.warn?.(`[updater] installer signature refused: ${verdict}`);
    else if (Number(info.Status) !== VALID) log.info?.(`[updater] installer accepted: pinned certificate ${info.Thumbprint}, Windows status ${info.Status}`);
    return verdict;
  };
}
