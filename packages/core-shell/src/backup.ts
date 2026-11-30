import {
  bytesToBase64,
  hmacSha256,
  pbkdf2Sha256,
  strictBase64ToBytes,
  utf8Encode,
} from './crypto';

/**
 * Encrypted backup of the machine registry (and other plain settings).
 *
 * Construction from primitives we already ship (no new cipher code):
 *   master   = PBKDF2-HMAC-SHA256(passphrase, salt, iterations, 64)
 *   encKey   = HMAC(master, "zshell-backup/enc")
 *   macKey   = HMAC(master, "zshell-backup/mac")
 *   keystream = HMAC(encKey, "zshell-backup/stream" || counter)  (CTR mode)
 *   ciphertext = payload XOR keystream        (encrypt)
 *   tag      = HMAC(macKey, header || ciphertext)  (encrypt-then-MAC)
 *
 * A wrong passphrase or a tampered blob fails the tag check and returns null.
 * Wire format: ZSBK2.<iterations>.<salt>.<ciphertext>.<tag>
 * Legacy ZSBK1 omits the iteration field and uses 20000 iterations.
 */

export const LEGACY_BACKUP_ITERATIONS = 20_000;
export const BACKUP_ITERATIONS = 600_000;
const MAX_ITERATIONS = 1_000_000;
const SALT_LEN = 16;

/** Symmetric keys for one backup blob, derived from the PBKDF2 master. */
export interface BackupKeys {
  encKey: Uint8Array;
  macKey: Uint8Array;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

/** Key schedule from the (expensive) PBKDF2 master — pure and cheap. */
export function backupKeysFromMaster(master: Uint8Array): BackupKeys {
  return {
    encKey: hmacSha256(master, utf8Encode('zshell-backup/enc')),
    macKey: hmacSha256(master, utf8Encode('zshell-backup/mac')),
  };
}

/**
 * Derive backup keys from the passphrase. This is the expensive PBKDF2 step
 * that blocks the JS thread for seconds — the app layer runs the same KDF
 * natively (securekdf.ts) and does not use this sync path.
 */
export function deriveBackupKeys(
  passphrase: string,
  salt: Uint8Array,
  iterations: number = BACKUP_ITERATIONS,
): BackupKeys {
  const master = pbkdf2Sha256(utf8Encode(passphrase), salt, iterations, 64);
  return backupKeysFromMaster(master);
}

export interface ParsedBackupBlob {
  saltB64: string;
  salt: Uint8Array;
  iterations: number;
}

function readBackup(blob: string) {
  const parts = blob.trim().split('.');
  const v1 = parts.length === 4 && parts[0] === 'ZSBK1';
  const v2 = parts.length === 5 && parts[0] === 'ZSBK2' && /^[1-9][0-9]{0,6}$/.test(parts[1]);
  if (!v1 && !v2) return null;
  const iterations = v1 ? LEGACY_BACKUP_ITERATIONS : Number(parts[1]);
  if (v2 && (iterations < BACKUP_ITERATIONS || iterations > MAX_ITERATIONS)) return null;
  const [saltB64, ctB64, tagB64] = parts.slice(-3);
  try {
    const salt = strictBase64ToBytes(saltB64);
    const ct = strictBase64ToBytes(ctB64);
    const tag = strictBase64ToBytes(tagB64);
    if (
      salt == null ||
      ct == null ||
      tag == null ||
      salt.length !== SALT_LEN ||
      tag.length !== 32 ||
      ct.length === 0
    ) {
      return null;
    }
    return {saltB64, salt, iterations, ct, tag, header: parts.slice(0, -2).join('.')};
  } catch {
    return null;
  }
}

export function parseBackupBlob(raw: string): ParsedBackupBlob | null {
  const parsed = readBackup(raw);
  return parsed && {saltB64: parsed.saltB64, salt: parsed.salt, iterations: parsed.iterations};
}

function keystream(key: Uint8Array, length: number): Uint8Array {
  const blocks = Math.ceil(length / 32);
  const out = new Uint8Array(blocks * 32);
  const domain = utf8Encode('zshell-backup/stream');
  for (let i = 0; i < blocks; i++) {
    const counter = new Uint8Array(4);
    counter[0] = (i >>> 24) & 0xff;
    counter[1] = (i >>> 16) & 0xff;
    counter[2] = (i >>> 8) & 0xff;
    counter[3] = i & 0xff;
    const block = hmacSha256(key, concat(domain, counter));
    out.set(block, i * 32);
  }
  return out.subarray(0, length);
}

/** Constant-time equality (same length inputs). */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/** Encrypt a JSON payload into a single-line portable backup string. */
export function encryptBackup(
  payloadJson: string,
  passphrase: string,
  randomSalt: Uint8Array,
): string {
  if (randomSalt.length < SALT_LEN) {
    throw new Error('salt too short');
  }
  const salt = randomSalt.slice(0, SALT_LEN);
  return encryptBackupWithKeys(payloadJson, deriveBackupKeys(passphrase, salt), salt);
}

/** KDF-free encrypt stage: caller supplies keys (derived wherever it likes). */
export function encryptBackupWithKeys(
  payloadJson: string,
  keys: BackupKeys,
  salt: Uint8Array,
  iterations: number = BACKUP_ITERATIONS,
): string {
  if (salt.length !== SALT_LEN) {
    throw new Error('salt too short');
  }
  if (!Number.isInteger(iterations) || iterations < BACKUP_ITERATIONS || iterations > MAX_ITERATIONS) {
    throw new Error('invalid iterations');
  }
  const {encKey, macKey} = keys;
  const plain = utf8Encode(payloadJson);
  const ks = keystream(encKey, plain.length);
  const ct = new Uint8Array(plain.length);
  for (let i = 0; i < plain.length; i++) {
    ct[i] = plain[i] ^ ks[i];
  }
  const header = `ZSBK2.${iterations}.${bytesToBase64(salt)}`;
  const tag = hmacSha256(macKey, concat(utf8Encode(header), ct));
  return `${header}.${bytesToBase64(ct)}.${bytesToBase64(tag)}`;
}

/**
 * Decrypt a backup string. Returns the original JSON payload, or null when
 * the passphrase is wrong / the blob is damaged or tampered with.
 */
export function decryptBackup(blob: string, passphrase: string): string | null {
  const parsed = parseBackupBlob(blob);
  if (parsed == null) {
    return null;
  }
  return decryptBackupWithKeys(blob, deriveBackupKeys(passphrase, parsed.salt, parsed.iterations));
}

/** KDF-free decrypt stage: caller supplies keys (derived wherever it likes). */
export function decryptBackupWithKeys(
  blob: string,
  keys: BackupKeys,
): string | null {
  const parsed = readBackup(blob);
  if (parsed == null) return null;
  try {
    const {ct, tag, header} = parsed;
    const {encKey, macKey} = keys;
    const expect = hmacSha256(macKey, concat(utf8Encode(header), ct));
    if (!timingSafeEqual(expect, tag)) {
      return null;
    }
    const ks = keystream(encKey, ct.length);
    const plain = new Uint8Array(ct.length);
    for (let i = 0; i < ct.length; i++) {
      plain[i] = ct[i] ^ ks[i];
    }
    return utf8Decode(plain);
  } catch {
    return null;
  }
}

function utf8Decode(bytes: Uint8Array): string {
  // TextDecoder is not in our strict subset; decode UTF-8 manually with strict
  // bounds and sequence validation.
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b < 0x80) {
      out += String.fromCharCode(b);
      i += 1;
    } else if (b >= 0xc2 && b <= 0xdf) {
      if (i + 1 >= bytes.length) {
        throw new Error('truncated utf-8 sequence');
      }
      const b1 = bytes[i + 1];
      if ((b1 & 0xc0) !== 0x80) {
        throw new Error('invalid utf-8 continuation byte');
      }
      out += String.fromCharCode(((b & 0x1f) << 6) | (b1 & 0x3f));
      i += 2;
    } else if (b >= 0xe0 && b <= 0xef) {
      if (i + 2 >= bytes.length) {
        throw new Error('truncated utf-8 sequence');
      }
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) {
        throw new Error('invalid utf-8 continuation byte');
      }
      const cp = ((b & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) {
        throw new Error('invalid utf-8 code point');
      }
      out += String.fromCharCode(cp);
      i += 3;
    } else if (b >= 0xf0 && b <= 0xf4) {
      if (i + 3 >= bytes.length) {
        throw new Error('truncated utf-8 sequence');
      }
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      const b3 = bytes[i + 3];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) {
        throw new Error('invalid utf-8 continuation byte');
      }
      const cp =
        ((b & 0x07) << 18) |
        ((b1 & 0x3f) << 12) |
        ((b2 & 0x3f) << 6) |
        (b3 & 0x3f);
      if (cp < 0x10000 || cp > 0x10ffff) {
        throw new Error('invalid utf-8 code point');
      }
      const offset = cp - 0x10000;
      out += String.fromCharCode(
        0xd800 + (offset >> 10),
        0xdc00 + (offset & 0x3ff),
      );
      i += 4;
    } else {
      throw new Error('invalid utf-8 lead byte');
    }
  }
  return out;
}
