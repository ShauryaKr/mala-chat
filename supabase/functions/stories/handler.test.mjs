// Run with:  node --test supabase/functions/stories/handler.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { answer } from './handler.mjs';

const ME = '11111111-1111-4111-8111-111111111111';
const ID = '22222222-2222-4222-8222-222222222222';
const CHAT = '33333333-3333-4333-8333-333333333333';
const mine = (name) => `posts/${ME}/${name}`;

function setup({ stored = {}, results = {}, eraseFails } = {}) {
  const calls = [];
  const emptied = [];
  const rpc = (who) => async (name, args) => {
    calls.push([who, name, args]);
    const result = results[name];
    return result instanceof Error ? { error: result } : { data: result ?? null };
  };
  const r2 = {
    viewLink: async (path) => `get:${path}`,
    look: async (path) => stored[path] ?? null,
    erase: async (paths) => {
      if (eraseFails) throw new Error('offline');
      paths.forEach((path) => delete stored[path]);
    },
  };
  const admin = { rpc: rpc('admin'), from: () => ({ delete: () => ({ in: async (_, paths) => (emptied.push(...paths), {}) }) }) };
  return { calls, emptied, stored, run: (body) => answer({ body, userId: ME, r2, admin, asUser: { rpc: rpc('user') } }) };
}
const text = { text: ' Hi ', x: 0.5, y: 0.33333333, size: 2, color: 1, style: 0 };
const video = { kind: 'video', audience: 'all', path: mine('v.mp4'), thumb: mine('t.jpg'), width: 720, height: 1280, seconds: 30.456, fit: 'cover', background: 2, caption: 'Hey', texts: [text] };
const stored = () => ({ [video.path]: { size: 9e6, type: 'video/mp4' }, [video.thumb]: { size: 4e4, type: 'image/jpeg' } });

test('publishes a video with only the known parts, cleaned', async () => {
  const { run, calls } = setup({ stored: stored(), results: { publish_story: ID } });
  assert.deepEqual(await run({ action: 'publish', id: ID, story: { ...video, author_id: 'x', texts: [{ ...text, evil: 1 }] }, chats: [CHAT] }), { status: 200, body: { id: ID } });
  assert.deepEqual(calls, [['admin', 'publish_story', { p_author: ME, p_id: ID, p_chats: [], p_story: {
    kind: 'video', audience: 'all', fit: 'cover', background: 2, caption: 'Hey', texts: [{ text: 'Hi', x: 0.5, y: 0.3333, size: 2, color: 1, style: 0 }],
    path: video.path, thumb: video.thumb, width: 720, height: 1280, seconds: 30.46 } }]]);
});

test('a story of only words needs words, and no file', async () => {
  const { run, calls } = setup({ results: { publish_story: ID } });
  assert.equal((await run({ action: 'publish', id: ID, story: { kind: 'text', audience: 'close', background: 3, texts: [] } })).status, 400);
  assert.equal((await run({ action: 'publish', id: ID, story: { kind: 'text', audience: 'sent', background: 3, texts: [text], path: 'x' }, chats: [CHAT] })).status, 200);
  assert.deepEqual([calls[0][2].p_story.path, calls[0][2].p_chats], [undefined, [CHAT]]);
});

test('refuses what isn’t allowed', async () => {
  for (const change of [{ kind: 'gif' }, { audience: 'world' }, { path: 'posts/someone/v.mp4' }, { seconds: 62 }, { seconds: undefined }, { width: 0 }, { caption: 'x'.repeat(501) },
    { texts: Array(11).fill(text) }, { texts: [{ ...text, x: 2 }] }, { texts: [{ ...text, text: '  ' }] }, { texts: [{ ...text, user: 'bob' }] }, { texts: [{ ...text, size: 9 }] }]) {
    const { run, calls } = setup({ stored: stored() });
    assert.equal((await run({ action: 'publish', id: ID, story: { ...video, ...change } })).status, 400, JSON.stringify(change));
    assert.equal(calls.length, 0);
  }
  assert.equal((await setup({ stored: stored() }).run({ action: 'publish', id: 'x', story: video })).status, 400);
  assert.equal((await setup({}).run({ action: 'publish', id: ID, story: video })).status, 400);
  assert.equal((await setup({ stored: { ...stored(), [video.path]: { size: 60e6, type: 'video/mp4' } } }).run({ action: 'publish', id: ID, story: video })).status, 400);
});

test('stories come with links, and ones of only words without', async () => {
  const { run, calls } = setup({ results: { stories_of: [{ id: ID, path: 'a', thumb: 'b' }, { id: CHAT, path: null, thumb: null }], story_rail: [{ user_id: ME, thumb: 'b' }] } });
  const { body } = await run({ action: 'of', user: ME });
  assert.deepEqual(body.stories, [{ id: ID, key: 'a', url: 'get:a', thumbKey: 'b', thumbUrl: 'get:b' }, { id: CHAT, key: null, url: null, thumbKey: null, thumbUrl: null }]);
  assert.deepEqual((await run({ action: 'rail' })).body.people, [{ user_id: ME, thumbKey: 'b', thumbUrl: 'get:b' }]);
  assert.ok(calls.every(([who, name]) => who === 'user' || name === 'post_files_to_erase'));
});

test('deleting erases the files, and says so even if that has to wait', async () => {
  const good = setup({ stored: stored(), results: { delete_story: [video.path, video.thumb] } });
  assert.deepEqual((await good.run({ action: 'delete', id: ID })).body, { deleted: true });
  assert.deepEqual([good.stored, good.emptied], [{}, [video.path, video.thumb]]);
  const bad = setup({ eraseFails: true, results: { delete_story: [video.path] } });
  assert.deepEqual([(await bad.run({ action: 'delete', id: ID })).status, bad.emptied], [200, []]);
});

test('opening Home also erases stories that are over, but not every time, and never stops the row', async () => {
  const work = [];
  const go = async (results, eraseFails) => {
    const one = setup({ stored: { old: {} }, results: { story_rail: [], ...results }, eraseFails });
    const said = await answer({ body: { action: 'rail' }, userId: ME, r2: { viewLink: async (p) => p, erase: async (paths) => { if (eraseFails) throw new Error('offline'); paths.forEach((p) => delete one.stored[p]); } }, asUser: { rpc: async () => ({ data: [] }) }, admin: { rpc: async (name) => (one.calls.push(name), { data: ['old'] }), from: () => ({ delete: () => ({ in: async () => ({}) }) }) }, later: (job) => work.push(job) });
    await Promise.all(work);
    return { said, one };
  };
  const realNow = Date.now;
  try {
    let now = realNow() + 60 * 60_000;
    Date.now = () => now;
    const first = await go({});
    assert.deepEqual([first.said.status, first.one.calls, 'old' in first.one.stored], [200, ['post_files_to_erase'], false]);
    assert.deepEqual((await go({})).one.calls, []);
    now += 11 * 60_000;
    assert.equal((await go({}, true)).said.status, 200);
  } finally {
    Date.now = realNow;
  }
});
