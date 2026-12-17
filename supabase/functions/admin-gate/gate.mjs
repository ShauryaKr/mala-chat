// The rules of the admin gate, kept apart from the server so they can be tested.
// Uses only Web Crypto, which works in Supabase Edge Functions and in Node.

const enc = new TextEncoder();

const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const toUrl = (bytes) => toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromUrl = (text) =>
  fromBase64(text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '='));

/** Compares two byte lists without stopping at the first difference. */
function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function sameText(a, b) {
  const [x, y] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b))),
  ]);
  return sameBytes(new Uint8Array(x), new Uint8Array(y));
}

export const ITERATIONS = 300_000;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 2_000_000;

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

/** Scrambles a password so the real one never has to be stored. */
export async function hashPassword(password, iterations = ITERATIONS) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, iterations);
  return `pbkdf2-sha256:${iterations}:${toBase64(salt)}:${toBase64(hash)}`;
}

export async function checkPassword(password, stored) {
  const [kind, count, salt, hash] = String(stored ?? '').split(':');
  const iterations = Number(count);
  if (kind !== 'pbkdf2-sha256' || !salt || !hash) return false;
  if (!Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) return false;
  try {
    return sameBytes(await derive(String(password), fromBase64(salt), iterations), fromBase64(hash));
  } catch {
    return false;
  }
}

/** Both parts are always checked, so the answer time doesn't reveal which one was wrong. */
export async function checkLogin({ username, password }, { adminUser, adminHash }) {
  const userOk = await sameText(username ?? '', adminUser);
  const passOk = await checkPassword(password ?? '', adminHash);
  return userOk && passOk;
}

const hmacKey = (secret, usage) =>
  crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);

/** A signed pass that proves the gate was opened. Only this server can make one. */
export async function makeToken(secret, ttlSeconds, now = Date.now()) {
  const payload = toUrl(enc.encode(JSON.stringify({ exp: Math.floor(now / 1000) + ttlSeconds })));
  const signature = await crypto.subtle.sign('HMAC', await hmacKey(secret, 'sign'), enc.encode(payload));
  return `${payload}.${toUrl(signature)}`;
}

export async function checkToken(secret, token, now = Date.now()) {
  const [payload, signature] = String(token ?? '').split('.');
  if (!payload || !signature) return false;
  try {
    const genuine = await crypto.subtle.verify('HMAC', await hmacKey(secret, 'verify'), fromUrl(signature), enc.encode(payload));
    if (!genuine) return false;
    const { exp } = JSON.parse(new TextDecoder().decode(fromUrl(payload)));
    return typeof exp === 'number' && exp * 1000 > now;
  } catch {
    return false;
  }
}

// Wrong tries allowed in the last 15 minutes, per address and across everyone.
export const WINDOW_MINUTES = 15;
export const MAX_PER_ADDRESS = 5;
export const MAX_IN_TOTAL = 30;
export const isLocked = (fromAddress, inTotal) => fromAddress >= MAX_PER_ADDRESS || inTotal >= MAX_IN_TOTAL;
