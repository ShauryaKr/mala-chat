// Run with:  node --test supabase/functions/admin-gate/gate.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkLogin, checkPassword, checkToken, hashPassword, isLocked, makeToken } from './gate.mjs';

const FAST = 100_000;

test('the right password passes and a wrong one fails', async () => {
  const stored = await hashPassword('correct horse battery', FAST);
  assert.equal(await checkPassword('correct horse battery', stored), true);
  assert.equal(await checkPassword('correct horse batterz', stored), false);
  assert.equal(await checkPassword('', stored), false);
});

test('the stored text never contains the password', async () => {
  assert.ok(!(await hashPassword('correct horse battery', FAST)).includes('correct'));
});

test('two hashes of the same password differ (random salt)', async () => {
  assert.notEqual(await hashPassword('same', FAST), await hashPassword('same', FAST));
});

test('broken or weak stored values are refused', async () => {
  for (const bad of [undefined, '', 'plain', 'pbkdf2-sha256:1:AAAA:AAAA', 'pbkdf2-sha256:300000::', 'md5:100000:AA:AA']) {
    assert.equal(await checkPassword('x', bad), false);
  }
});

test('login needs both the username and the password', async () => {
  const adminHash = await hashPassword('correct horse battery', FAST);
  const admin = { adminUser: 'shaurya', adminHash };
  assert.equal(await checkLogin({ username: 'shaurya', password: 'correct horse battery' }, admin), true);
  assert.equal(await checkLogin({ username: 'someone', password: 'correct horse battery' }, admin), false);
  assert.equal(await checkLogin({ username: 'shaurya', password: 'nope' }, admin), false);
  assert.equal(await checkLogin({}, admin), false);
});

const secret = 'a'.repeat(40);

test('a fresh pass is accepted, an old one is not', async () => {
  const now = Date.now();
  const token = await makeToken(secret, 60, now);
  assert.equal(await checkToken(secret, token, now + 30_000), true);
  assert.equal(await checkToken(secret, token, now + 61_000), false);
});

test('a changed or foreign pass is refused', async () => {
  const token = await makeToken(secret, 3600);
  const [payload, signature] = token.split('.');
  assert.equal(await checkToken('b'.repeat(40), token), false);
  assert.equal(await checkToken(secret, `${payload}.${signature.slice(0, -2)}AA`), false);
  const longer = Buffer.from(JSON.stringify({ exp: 9_999_999_999 })).toString('base64url');
  assert.equal(await checkToken(secret, `${longer}.${signature}`), false);
  for (const junk of [undefined, '', 'abc', 'a.b', '.']) assert.equal(await checkToken(secret, junk), false);
});

test('lock after 5 wrong tries from one address or 30 overall', () => {
  assert.equal(isLocked(4, 4), false);
  assert.equal(isLocked(5, 5), true);
  assert.equal(isLocked(0, 29), false);
  assert.equal(isLocked(0, 30), true);
});
