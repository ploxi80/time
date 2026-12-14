/**
 * Kryptografischer Passwort-Splashscreen (PBKDF2-SHA-256, 100.000 Iterationen).
 * Der Klartext-Zugangscode ist nirgendwo im Quellcode hinterlegt — ausschließlich
 * Salt und abgeleiteter Hash werden verglichen.
 */

const PIN_LENGTH = 4;
const PBKDF2_ITERATIONS = 100_000;
const AUTH_SALT_HEX = '64f9b2ea17b29a32ce84fd40d7d9405c';
const AUTH_HASH_HEX = '22cfeab8961f72b32dc54d85bfc78793da29b216bf0f9b6dcbd22dbbd4e612bc';

const SESSION_KEY = 'visualTimer.auth.session';
const REMEMBER_KEY = 'visualTimer.auth.remember';
const TOKEN_STAMP = AUTH_HASH_HEX.slice(0, 24);

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/* --- Reiner JS-SHA-256 + PBKDF2 Fallback (nur falls crypto.subtle über LAN-HTTP fehlt) --- */
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Bytes(msg) {
  const bitLen = msg.length * 8;
  const paddedLen = (((msg.length + 9 + 63) >> 6) << 6);
  const buf = new Uint8Array(paddedLen);
  buf.set(msg);
  buf[msg.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }

    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outDv = new DataView(out.buffer);
  outDv.setUint32(0, h0, false); outDv.setUint32(4, h1, false);
  outDv.setUint32(8, h2, false); outDv.setUint32(12, h3, false);
  outDv.setUint32(16, h4, false); outDv.setUint32(20, h5, false);
  outDv.setUint32(24, h6, false); outDv.setUint32(28, h7, false);
  return out;
}

function hmacSha256(keyBytes, dataBytes) {
  const blockSize = 64;
  let key = keyBytes.length > blockSize ? sha256Bytes(keyBytes) : keyBytes;
  const ipad = new Uint8Array(blockSize + dataBytes.length);
  const opad = new Uint8Array(blockSize + 32);
  for (let i = 0; i < blockSize; i++) {
    const k = i < key.length ? key[i] : 0;
    ipad[i] = k ^ 0x36;
    opad[i] = k ^ 0x5c;
  }
  ipad.set(dataBytes, blockSize);
  opad.set(sha256Bytes(ipad), blockSize);
  return sha256Bytes(opad);
}

/**
 * Pure-JS PBKDF2-SHA-256 (32 Bytes Output) — bit-identisch zu Web Crypto API.
 * @param {Uint8Array} passBytes
 * @param {Uint8Array} saltBytes
 * @param {number} iterations
 */
export function pbkdf2Sha256Fallback(passBytes, saltBytes, iterations) {
  const block = new Uint8Array(saltBytes.length + 4);
  block.set(saltBytes, 0);
  block[saltBytes.length + 3] = 1; // Block-Index 1 (32 Bytes)
  let u = hmacSha256(passBytes, block);
  const out = new Uint8Array(u);
  for (let i = 1; i < iterations; i++) {
    u = hmacSha256(passBytes, u);
    for (let j = 0; j < 32; j++) out[j] ^= u[j];
  }
  return out;
}

/**
 * Leitet den 256-Bit PBKDF2-SHA-256-Hash als Hex-String ab.
 * @param {string} pin
 * @param {string} [saltHex]
 * @param {number} [iterations]
 * @returns {Promise<string>}
 */
export async function derivePinHash(pin, saltHex = AUTH_SALT_HEX, iterations = PBKDF2_ITERATIONS) {
  const encoder = new TextEncoder();
  const passBytes = encoder.encode(String(pin));
  const saltBytes = hexToBytes(saltHex);

  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (subtle) {
    const keyMaterial = await subtle.importKey('raw', passBytes, 'PBKDF2', false, ['deriveBits']);
    const bits = await subtle.deriveBits(
      { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
      keyMaterial,
      256
    );
    return bytesToHex(new Uint8Array(bits));
  }

  return bytesToHex(pbkdf2Sha256Fallback(passBytes, saltBytes, iterations));
}

/**
 * Prüft einen eingegebenen Code gegen den gespeicherten PBKDF2-SHA-256-Hash.
 * @param {string} pin
 * @returns {Promise<boolean>}
 */
export async function verifyPin(pin) {
  if (typeof pin !== 'string' || pin.length !== PIN_LENGTH) return false;
  const derived = await derivePinHash(pin, AUTH_SALT_HEX, PBKDF2_ITERATIONS);
  return timingSafeEqualHex(derived, AUTH_HASH_HEX);
}

/**
 * Steuert den OLED-Passwort-Splashscreen inkl. „Auf diesem Gerät merken“-Option.
 */
export class AuthGate {
  /**
   * @param {Object} options
   * @param {HTMLElement} options.shellEl
   * @param {HTMLElement} options.splashEl
   * @param {() => void} [options.onUnlocked]
   */
  constructor({ shellEl, splashEl, onUnlocked = () => {} }) {
    this.shellEl = shellEl;
    this.splashEl = splashEl;
    this.onUnlocked = onUnlocked;

    this.dotsContainer = splashEl.querySelector('#authDots');
    this.dots = Array.from(splashEl.querySelectorAll('.pin-dot'));
    this.errorEl = splashEl.querySelector('#authError');
    this.rememberCheckbox = splashEl.querySelector('#authRemember');
    this.keypad = splashEl.querySelector('#authKeypad');

    this._pin = '';
    this._checking = false;
    this._unlocked = false;

    this._onKeyDown = this._onKeyDown.bind(this);
    this._init();
  }

  get isUnlocked() {
    return this._unlocked;
  }

  _init() {
    if (this._hasValidSavedUnlock()) {
      this._unlock(false);
      return;
    }

    this.shellEl.dataset.locked = 'true';
    this.splashEl.hidden = false;

    this.keypad.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-key]');
      if (!btn || this._checking || this._unlocked) return;
      this._handleKey(btn.dataset.key);
    });

    window.addEventListener('keydown', this._onKeyDown);
  }

  _onKeyDown(e) {
    if (this._unlocked || this._checking) return;
    if (e.key >= '0' && e.key <= '9') {
      e.preventDefault();
      this._handleKey(e.key);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      this._handleKey('back');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this._handleKey('clear');
    }
  }

  _handleKey(key) {
    this._clearError();

    if (key === 'clear') {
      this._pin = '';
      this._renderDots();
      return;
    }

    if (key === 'back') {
      this._pin = this._pin.slice(0, -1);
      this._renderDots();
      return;
    }

    if (this._pin.length >= PIN_LENGTH) return;
    this._pin += key;
    this._renderDots();

    if (this._pin.length === PIN_LENGTH) {
      this._submit();
    }
  }

  async _submit() {
    this._checking = true;
    this.splashEl.classList.add('is-verifying');

    try {
      const ok = await verifyPin(this._pin);
      if (ok) {
        this._persistUnlock(Boolean(this.rememberCheckbox && this.rememberCheckbox.checked));
        this._unlock(true);
      } else {
        this._showError();
      }
    } finally {
      this._checking = false;
      this.splashEl.classList.remove('is-verifying');
    }
  }

  _showError() {
    this.dotsContainer.classList.remove('is-shake');
    void this.dotsContainer.offsetWidth; // Reflow für erneute Shake-Animation
    this.dotsContainer.classList.add('is-shake');
    this.errorEl.textContent = 'Falscher Zugangscode';
    this.errorEl.classList.add('is-visible');

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([40, 50, 40]);
    }

    window.setTimeout(() => {
      this._pin = '';
      this._renderDots();
      this.dotsContainer.classList.remove('is-shake');
    }, 460);
  }

  _clearError() {
    if (this.errorEl.classList.contains('is-visible')) {
      this.errorEl.classList.remove('is-visible');
    }
  }

  _renderDots() {
    for (let i = 0; i < this.dots.length; i++) {
      this.dots[i].classList.toggle('is-filled', i < this._pin.length);
    }
  }

  _unlock(animate) {
    this._unlocked = true;
    window.removeEventListener('keydown', this._onKeyDown);
    this.shellEl.dataset.locked = 'false';

    if (animate) {
      this.splashEl.classList.add('is-unlocked');
      window.setTimeout(() => {
        this.splashEl.hidden = true;
      }, 380);
    } else {
      this.splashEl.hidden = true;
    }

    this.onUnlocked();
  }

  _hasValidSavedUnlock() {
    try {
      if (localStorage.getItem(REMEMBER_KEY) === TOKEN_STAMP) return true;
      if (sessionStorage.getItem(SESSION_KEY) === TOKEN_STAMP) return true;
    } catch {
      // Speicher im privaten Modus evtl. blockiert
    }
    return false;
  }

  _persistUnlock(rememberDevice) {
    try {
      sessionStorage.setItem(SESSION_KEY, TOKEN_STAMP);
      if (rememberDevice) {
        localStorage.setItem(REMEMBER_KEY, TOKEN_STAMP);
      } else {
        localStorage.removeItem(REMEMBER_KEY);
      }
    } catch {
      // Ignorieren
    }
  }
}
