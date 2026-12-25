import crypto from 'node:crypto';
import {
  formatPairingCode,
  MOBILE_TOKEN_BYTES,
  MOBILE_TOKEN_PREFIX,
  PAIRING_CODE_ALPHABET,
  PAIRING_CODE_SYMBOLS,
  PAIRING_CODE_TTL_SECONDS,
} from '@geokontrol/core';

export function generatePairingCode(): { code: string; codeHash: Buffer } {
  let symbols = '';
  for (let index = 0; index < PAIRING_CODE_SYMBOLS; index += 1) {
    symbols += PAIRING_CODE_ALPHABET[crypto.randomInt(0, PAIRING_CODE_ALPHABET.length)];
  }
  const code = formatPairingCode(symbols);
  return { code, codeHash: hashPairingCode(code) };
}

export function hashPairingCode(canonicalCode: string): Buffer {
  return crypto.createHash('sha256').update(canonicalCode, 'utf8').digest();
}

export function generateMobileCredential(): { token: string; tokenHash: Buffer } {
  const token = `${MOBILE_TOKEN_PREFIX}${crypto.randomBytes(MOBILE_TOKEN_BYTES).toString('base64url')}`;
  return { token, tokenHash: hashMobileCredential(token) };
}

export function hashMobileCredential(token: string): Buffer {
  return crypto.createHash('sha256').update(token, 'utf8').digest();
}

export function pairingCodeExpiry(now: Date): Date {
  return new Date(now.getTime() + PAIRING_CODE_TTL_SECONDS * 1000);
}

export function hashSheetRevision(sheet: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(sheet), 'utf8').digest('hex');
}
