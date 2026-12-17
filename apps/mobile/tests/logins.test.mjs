// Run: node --test apps/mobile/tests/logins.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { describeLogin, timeAgo } from '../src/lib/logins.ts';

test('names common browsers', () => {
  assert.equal(
    describeLogin('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'),
    'Chrome on Windows',
  );
  assert.equal(
    describeLogin('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'),
    'Safari on Mac',
  );
  assert.equal(
    describeLogin('Mozilla/5.0 (Linux; Android 11; SM-A705F) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36'),
    'Chrome on Android',
  );
  assert.equal(
    describeLogin('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/126.0 Safari/537.36 Edg/126.0'),
    'Edge on Windows',
  );
  assert.equal(
    describeLogin('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1'),
    'Safari on iPhone',
  );
});

test('names the phone apps', () => {
  assert.equal(describeLogin('okhttp/4.12.0'), 'Mala.chat app (Android)');
  assert.equal(describeLogin('Mala.chat/1 CFNetwork/1568.100.1 Darwin/24.0.0'), 'Mala.chat app (iPhone)');
});

test('copes with nothing or nonsense', () => {
  assert.equal(describeLogin(null), 'Unknown device');
  assert.equal(describeLogin(''), 'Unknown device');
  assert.equal(describeLogin('curl/8.0'), 'Unknown device');
});

test('says how long ago', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  const ago = (seconds) => timeAgo(new Date(now - seconds * 1000).toISOString(), now);
  assert.equal(ago(5), 'just now');
  assert.equal(ago(60), '1 minute ago');
  assert.equal(ago(20 * 60), '20 minutes ago');
  assert.equal(ago(3600), '1 hour ago');
  assert.equal(ago(5 * 3600), '5 hours ago');
  assert.equal(ago(2 * 86400), '2 days ago');
  assert.equal(timeAgo('not a date', now), 'a while ago');
});
