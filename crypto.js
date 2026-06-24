'use strict';

/**
 * CryptoManager — AES-256-GCM encryption with PBKDF2 key derivation.
 * Uses the browser's native Web Crypto API. No external dependencies.
 */
const CryptoManager = (() => {
  const PBKDF2_ITERATIONS = 120000;
  const SALT_LEN = 16;
  const IV_LEN = 12;
  const PW_TEST_KEY = 'yt_pw_verify';
  const PW_TEST_VAL = 'yt-search-pro-v1-verified';

  function toBase64(buffer) {
    return btoa(String.fromCharCode(...new Uint8Array(buffer)));
  }

  function fromBase64(b64) {
    return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  }

  async function deriveKey(password, salt) {
    const enc = new TextEncoder();
    const raw = await crypto.subtle.importKey(
      'raw', enc.encode(password), { name: 'PBKDF2' }, false, ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
      raw,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encrypt(password, plaintext) {
    const enc = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(SALT_LEN));
    const iv   = crypto.getRandomValues(new Uint8Array(IV_LEN));
    const key  = await deriveKey(password, salt);
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plaintext));
    const combined = new Uint8Array(SALT_LEN + IV_LEN + encrypted.byteLength);
    combined.set(salt, 0);
    combined.set(iv, SALT_LEN);
    combined.set(new Uint8Array(encrypted), SALT_LEN + IV_LEN);
    return toBase64(combined.buffer);
  }

  async function decrypt(password, ciphertext) {
    const combined = fromBase64(ciphertext);
    const salt = combined.slice(0, SALT_LEN);
    const iv   = combined.slice(SALT_LEN, SALT_LEN + IV_LEN);
    const data = combined.slice(SALT_LEN + IV_LEN);
    const key  = await deriveKey(password, salt);
    const dec  = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    return new TextDecoder().decode(dec);
  }

  /** Sets the master password (first-time) by storing an encrypted test value. */
  async function setMasterPassword(password) {
    const enc = await encrypt(password, PW_TEST_VAL);
    localStorage.setItem(PW_TEST_KEY, enc);
  }

  /** Verifies a password against the stored test value. Returns true/false. */
  async function verifyPassword(password) {
    const stored = localStorage.getItem(PW_TEST_KEY);
    if (!stored) return null; // no password set yet
    try {
      const dec = await decrypt(password, stored);
      return dec === PW_TEST_VAL;
    } catch {
      return false;
    }
  }

  /** Returns true if a master password has been configured. */
  function hasPassword() {
    return !!localStorage.getItem(PW_TEST_KEY);
  }

  /** Clears all stored encrypted data (reset). */
  function clearAll() {
    localStorage.removeItem(PW_TEST_KEY);
    localStorage.removeItem('yt_enc_keys');
  }

  return { encrypt, decrypt, setMasterPassword, verifyPassword, hasPassword, clearAll };
})();
