// Run with:  node --test supabase/functions/posts/handler.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { makeR2 } from '../_shared/r2.mjs';
import { answer, spread } from './handler.mjs';

const ME = '11111111-1111-4111-8111-111111111111';
const POST = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-24T15:30:45Z');
const keys = { endpoint: 'https://acc.r2.cloudflarestorage.com/', bucket: 'mala-media', accessKeyId: 'AKTEST', secretAccessKey: 'sekret/key+1' };

test('signatures match the ones Amazon’s own library makes', async () => {
  const r2 = makeR2(keys);
  const signature = async (...args) => /Signature=(\w+)/.exec(await r2.sign(...args))[1];
  assert.equal(await signature('GET', 'posts/u1/a-b.jpg', { now: NOW, seconds: 10800 }), 'a9ae0c7c33f40b0ffc02a5d022b3bcb3f67998637aa6119ac27cb6fd6f954186');
  assert.equal(await signature('PUT', 'posts/u1/a-b.jpg', { now: NOW, seconds: 3600, type: 'image/jpeg' }), 'd47347dfb82354b6aa66b8d862acfbca99ba3531a23eedbbd8866a519b37c9c1');
  assert.equal(await signature('GET', '', { now: NOW, query: { 'list-type': '2', prefix: 'posts/u1/' } }), '5b03e35a69147c9e132d8f82af730d8442c59732668c3b579ffae6249f96902a');
});

test('a link to see a file stays the same within the hour and never shows the secret', async () => {
  const r2 = makeR2(keys);
  const first = await r2.viewLink('a.jpg', new Date('2026-12-24T15:00:01Z'));
  assert.equal(first, await r2.viewLink('a.jpg', new Date('2026-12-24T15:59:59Z')));
  assert.notEqual(first, await r2.viewLink('a.jpg', new Date('2026-12-24T16:00:00Z')));
  assert.ok(!first.includes('sekret'));
});

/** A pretend server: `stored` is what is in R2, `calls` is what the database was asked. */
function setup({ stored = {}, results = {}, eraseFails } = {}) {
  const calls = [];
  const emptied = [];
  const rpc = (who) => async (name, args) => {
    calls.push([who, name, args]);
    const result = results[name];
    return result instanceof Error ? { error: result } : { data: result ?? null };
  };
  const r2 = {
    uploadLink: async (path, type) => `put:${path}:${type}`,
    viewLink: async (path) => `get:${path}`,
    look: async (path) => stored[path] ?? null,
    erase: async (paths) => {
      if (eraseFails) throw new Error('offline');
      paths.forEach((path) => delete stored[path]);
    },
  };
  const admin = { rpc: rpc('admin'), from: () => ({ delete: () => ({ in: async (_, paths) => (emptied.push(...paths), {}) }) }) };
  let n = 0;
  return { calls, emptied, stored, run: (body) => answer({ body, userId: ME, r2, admin, asUser: { rpc: rpc('user') }, newId: () => `id${++n}` }) };
}
const mine = (name) => `posts/${ME}/${name}`;
const photo = { kind: 'image', path: mine('a.jpg'), thumb: mine('b.jpg'), width: 1080, height: 1350 };
const video = { kind: 'video', path: mine('v.mp4'), thumb: mine('t.jpg'), width: 720, height: 1280, seconds: 12.345 };
const arrived = () => ({
  [photo.path]: { size: 200_000, type: 'image/jpeg' }, [photo.thumb]: { size: 20_000, type: 'image/jpeg' },
  [video.path]: { size: 9_000_000, type: 'video/mp4' }, [video.thumb]: { size: 40_000, type: 'image/jpeg' },
});

test('upload gives links only inside the person’s own folder, and notes them', async () => {
  const { run, calls } = setup();
  const { status, body } = await run({ action: 'upload', files: [{ role: 'image', type: 'image/jpeg', size: 1000 }, { role: 'video', type: 'video/quicktime', size: 1000 }] });
  assert.equal(status, 200);
  assert.deepEqual(body.files.map((f) => f.path), [mine('id1.jpg'), mine('id2.mov')]);
  assert.deepEqual(calls.at(-1), ['admin', 'note_post_uploads', { p_user: ME, p_files: [{ path: mine('id1.jpg'), type: 'image/jpeg' }, { path: mine('id2.mov'), type: 'video/quicktime' }] }]);
});

test('upload refuses other kinds of files, big files and too many', async () => {
  const { run, calls } = setup();
  const one = { role: 'image', type: 'image/jpeg', size: 1000 };
  for (const files of [
    undefined, [], Array(21).fill(one), [null], [{ ...one, type: 'image/svg+xml' }], [{ ...one, type: 'text/html' }], [{ ...one, role: 'constructor' }], [{ ...one, type: 'toString' }],
    [{ ...one, size: 11 * 1024 * 1024 }], [{ role: 'video', type: 'video/mp4', size: 51 * 1024 * 1024 }], [{ role: 'video', type: 'video/webm', size: 10 }], [{ ...one, size: -1 }], [{ ...one, size: '5' }],
  ]) assert.equal((await run({ action: 'upload', files })).status, 400);
  assert.equal(calls.length, 0);
});

test('upload erases leftovers, and still works when that fails', async () => {
  const good = setup({ stored: { old: {} }, results: { post_files_to_erase: ['old'] } });
  await good.run({ action: 'upload', files: [{ role: 'image', type: 'image/jpeg', size: 1 }] });
  assert.deepEqual([good.emptied, good.stored], [['old'], {}]);
  const bad = setup({ results: { post_files_to_erase: ['old'] }, eraseFails: true });
  assert.equal((await bad.run({ action: 'upload', files: [{ role: 'image', type: 'image/jpeg', size: 1 }] })).status, 200);
  assert.deepEqual(bad.emptied, []);
});

test('publish makes the post from files that really arrived, in order', async () => {
  const { run, calls } = setup({ stored: arrived(), results: { publish_post: POST } });
  assert.deepEqual(await run({ action: 'publish', caption: 'नमस्ते', media: [video, photo] }), { status: 200, body: { id: POST } });
  const [, , args] = calls.at(-1);
  assert.equal(args.p_author, ME);
  assert.deepEqual(args.p_media.map((m) => [m.kind, m.seconds]), [['video', 12.35], ['image', null]]);
});

test('publish refuses missing, foreign, oversized or wrong files and bad details', async () => {
  const cases = [
    [[photo], { [photo.path]: arrived()[photo.path] }],
    [[photo], { ...arrived(), [photo.path]: { size: 11 * 1024 * 1024, type: 'image/jpeg' } }],
    [[photo], { ...arrived(), [photo.path]: { size: 10, type: 'text/html' } }],
    [[video], { ...arrived(), [video.path]: { size: 60 * 1024 * 1024, type: 'video/mp4' } }],
    [[{ ...photo, path: `posts/${POST}/a.jpg` }], arrived()],
    [[{ ...video, seconds: 200 }], arrived()], [[{ ...video, seconds: undefined }], arrived()],
    [[{ ...photo, width: 0 }], arrived()], [[{ ...photo, kind: 'file' }], arrived()], [[], arrived()], [Array(11).fill(photo), arrived()], ['x', arrived()],
  ];
  for (const [media, stored] of cases) {
    const { run, calls } = setup({ stored });
    assert.equal((await run({ action: 'publish', media })).status, 400);
    assert.equal(calls.length, 0);
  }
  assert.equal((await setup({ stored: arrived() }).run({ action: 'publish', media: [photo], caption: 'x'.repeat(2201) })).status, 400);
});

test('the database’s own words reach the person, other errors don’t', async () => {
  const said = Object.assign(new Error('You have shared a lot today. Try again tomorrow.'), { code: 'P0001' });
  assert.deepEqual(await setup({ stored: arrived(), results: { publish_post: said } }).run({ action: 'publish', media: [photo] }), { status: 400, body: { error: said.message } });
  const hidden = Object.assign(new Error('relation "secret" does not exist'), { code: '42P01' });
  const { status, body } = await setup({ results: { posts_of: hidden } }).run({ action: 'list', user: POST });
  assert.equal(status, 500);
  assert.ok(!body.error.includes('secret'));
});

test('list asks as the person, swaps paths for links and says if there are more', async () => {
  const row = (i) => ({ id: `p${i}`, media: [{ kind: 'image', path: `x${i}.jpg`, thumb: `t${i}.jpg`, width: 1, height: 1, seconds: null }] });
  const { run, calls } = setup({ results: { posts_of: Array.from({ length: 31 }, (_, i) => row(i)) } });
  const { body } = await run({ action: 'list', user: POST });
  assert.deepEqual([body.posts.length, body.more, calls[0][0]], [30, true, 'user']);
  assert.deepEqual(body.posts[0].media[0], { kind: 'image', width: 1, height: 1, seconds: null, key: 'x0.jpg', url: 'get:x0.jpg', thumbKey: 't0.jpg', thumbUrl: 'get:t0.jpg' });
  assert.equal((await run({ action: 'list', user: "' or 1=1" })).status, 404);
  assert.deepEqual((await setup().run({ action: 'one', id: POST })).body, { post: null });
});

test('delete goes through even when the files can’t be erased yet', async () => {
  const good = setup({ stored: arrived(), results: { delete_post: [photo.path, photo.thumb] } });
  assert.equal((await good.run({ action: 'delete', id: POST })).status, 200);
  assert.deepEqual([good.calls[0][0], good.emptied, photo.path in good.stored], ['user', [photo.path, photo.thumb], false]);
  assert.equal((await setup({ results: { delete_post: ['x'] }, eraseFails: true }).run({ action: 'delete', id: POST })).status, 200);
});

const id = (n) => `${String(n).repeat(8)}-2222-4222-8222-222222222222`;
const bare = (n) => ({ id: id(n), author_id: `a${n % 2}`, media: [] });

test('home keeps the database’s order, says why each post is there and skips ones that can’t be seen', async () => {
  const picked = [3, 1, 2].map((n) => ({ id: id(n), suggested: n === 2, seen: false }));
  const { run, calls } = setup({ results: { home_feed: picked, post_rows: [bare(1), bare(2)] } });
  const { body } = await run({ action: 'home', skip: [id(9)], last: 'x' });
  assert.deepEqual(body.posts.map((p) => [p.id, p.suggested]), [[id(1), false], [id(2), true]]);
  assert.deepEqual([body.more, calls[0][0], calls[0][2]], [false, 'user', { p_skip: [id(9)], p_limit: 11 }]);
  assert.equal((await run({ action: 'home', skip: ['x'] })).status, 404);
  assert.deepEqual((await setup().run({ action: 'home' })).body, { posts: [], more: false });
});

test('two posts in a row from one person are avoided when possible, without mixing the kinds', () => {
  const post = (author_id, suggested = false) => ({ author_id, suggested, seen: false });
  const order = (posts, last) => spread(posts, last).map((p) => p.author_id + (p.suggested ? '*' : '')).join(' ');
  assert.equal(order([post('a'), post('a'), post('b'), post('a'), post('c', true)]), 'a b a a c*');
  assert.equal(order([post('a'), post('b')], 'a'), 'b a');
  assert.equal(order([post('a'), post('a')], 'a'), 'a a');
});

test('saved keeps the order things were saved in', async () => {
  const { run } = setup({ results: { saved_posts: [{ id: id(2) }, { id: id(1) }], post_rows: [bare(1), bare(2)] } });
  assert.deepEqual((await run({ action: 'saved' })).body.posts.map((p) => p.id), [id(2), id(1)]);
});

test('a place, a shape and people go with the post, inside their limits', async () => {
  const { run, calls } = setup({ stored: arrived(), results: { publish_post: POST } });
  await run({ action: 'publish', media: [photo], place: ' Patna ', frame: 0.8, tags: [POST] });
  assert.deepEqual([calls[0][2].p_place, calls[0][2].p_frame, calls[0][2].p_tags], ['Patna', 0.8, [POST]]);
  for (const change of [{ place: 'x'.repeat(81) }, { frame: 5 }, { frame: '1' }, { tags: ['bob'] }, { tags: Array(21).fill(POST) }]) {
    assert.equal((await setup({ stored: arrived() }).run({ action: 'publish', media: [photo], ...change })).status, 400);
  }
});

test('reels ask for reels, mix people I follow with others and keep watched ones last', async () => {
  const picked = [{ n: 2, suggested: true }, { n: 4, suggested: true }, { n: 1, suggested: false }, { n: 3, suggested: false, seen: true }].map(({ n, suggested, seen = false }) => ({ id: id(n), suggested, seen }));
  const { run, calls } = setup({ results: { reels_feed: picked, post_rows: [1, 2, 3, 4].map(bare) } });
  const { body } = await run({ action: 'reels', skip: [] });
  // 2 and 4 are by the same person, so 1 goes between them; 3 was watched and stays last.
  assert.deepEqual(body.posts.map((p) => [p.id, p.suggested, p.seen, 'was' in p]), [[id(2), true, false, false], [id(1), false, false, false], [id(4), true, false, false], [id(3), false, true, false]]);
  assert.deepEqual([calls[0][1], calls[0][2].p_limit], ['reels_feed', 9]);
});
