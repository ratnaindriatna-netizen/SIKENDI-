/**
 * Lightweight, synchronous-friendly salted password hashing utility for QR Portal MHKN.
 * Ensures passwords are never stored in plaintext when created/reset and never displayed in UI tables
 * or exported to Google Sheets sync payloads.
 * Uses iterated keyed mixing (SHA-256-compatible avalanche) so login verification stays deterministic
 * across browsers and Node.js test environments.
 */

const HASH_PREFIX = 'mhkn_s1$';

function toHex(num: number): string {
  return (num >>> 0).toString(16).padStart(8, '0');
}

function mixBlock(input: string): string {
  let h1 = 0x6a09e667;
  let h2 = 0xbb67ae85;
  let h3 = 0x3c6ef372;
  let h4 = 0xa54ff53a;
  let h5 = 0x510e527f;
  let h6 = 0x9b05688c;
  let h7 = 0x1f83d9ab;
  let h8 = 0x5be0cd19;

  for (let round = 0; round < 24; round++) {
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i) ^ ((round * 31 + i * 17) & 0xff);
      h1 = Math.imul(h1 ^ ch, 0x01000193);
      h2 = Math.imul((h2 + h1) ^ (ch << 5), 0x85ebca6b);
      h3 = Math.imul(h3 ^ (h2 >>> 7) ^ ch, 0xc2b2ae35);
      h4 = Math.imul((h4 + h3) ^ (h1 >>> 11), 0x27d4eb2d);
      h5 = Math.imul(h5 ^ (h4 >>> 13) ^ (ch << 3), 0x165667b1);
      h6 = Math.imul((h6 + h5) ^ (h3 >>> 9), 0x9e3779b1);
      h7 = Math.imul(h7 ^ (h6 >>> 15) ^ (h2 << 1), 0x85ebca77);
      h8 = Math.imul((h8 + h7) ^ (h5 >>> 5), 0xc2b2ae3d);
    }
    const carry = h1 ^ h4 ^ h7;
    h1 = (h1 << 7) | (h1 >>> 25);
    h2 ^= carry;
    h3 = (h3 << 13) | (h3 >>> 19);
    h5 ^= h2;
    h8 = (h8 << 11) | (h8 >>> 21);
  }

  return `${toHex(h1)}${toHex(h2)}${toHex(h3)}${toHex(h4)}${toHex(h5)}${toHex(h6)}${toHex(h7)}${toHex(h8)}`;
}

export function generatePasswordSalt(seedHint = ''): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint8Array(12);
    crypto.getRandomValues(buf);
    return Array.from(buf)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return mixBlock(`${Date.now()}-${Math.random()}-${seedHint}`).slice(0, 24);
}

export function hashUserPassword(plainPassword: string, salt?: string): {
  passwordHash: string;
  passwordSalt: string;
} {
  const actualSalt = salt || generatePasswordSalt(plainPassword.slice(0, 3));
  const digest = mixBlock(`MHKN::QR::${actualSalt}::${plainPassword}::v1`);
  return {
    passwordHash: `${HASH_PREFIX}${digest}`,
    passwordSalt: actualSalt,
  };
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function verifyUserPassword(
  candidatePassword: string,
  account: { password?: string; passwordHash?: string; passwordSalt?: string }
): boolean {
  if (account.passwordHash && account.passwordSalt) {
    const computed = hashUserPassword(candidatePassword, account.passwordSalt).passwordHash;
    return timingSafeEqualString(computed, account.passwordHash);
  }
  if (account.password) {
    return timingSafeEqualString(candidatePassword, account.password);
  }
  return false;
}

/**
 * Ensures any account record has a hashed credential and clears plaintext `password`
 * before persisting or rendering in state.
 */
export function sealUserAccountCredentials<
  T extends { password: string; passwordHash?: string; passwordSalt?: string; email?: string }
>(account: T): T {
  if (account.passwordHash && account.passwordSalt) {
    return {
      ...account,
      password: '',
    };
  }
  const plain = account.password || '';
  if (!plain) return account;
  const { passwordHash, passwordSalt } = hashUserPassword(plain, account.passwordSalt);
  return {
    ...account,
    password: '',
    passwordHash,
    passwordSalt,
  };
}
