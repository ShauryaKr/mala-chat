// Run with:  node --test supabase/functions/post-ai/handler.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { answer, readCheck } from './handler.mjs';

const ME = '11111111-1111-4111-8111-111111111111';
const id = (n) => `${String(n).repeat(8)}-2222-4222-8222-222222222222`;
const NOW = Date.parse('2026-12-24T15:00:00Z');
const says = (text, more = {}) => ({ candidates: [{ content: { parts: [{ text }] }, ...more }] });
const translated = (text) => says(JSON.stringify({ meaning: 'x', translation: text }));
const pages = { groundingMetadata: { groundingChunks: [{ web: { uri: 'https://a.example/x', title: 'a.example' } }, { web: { uri: 'javascript:alert(1)', title: 'bad' } }, { web: { uri: 'https://a.example/y', title: 'a.example' } }], webSearchQueries: ['q'] } };

function setup({ posts = [], comments = [], kept, gemini = () => null, used = 0, files = {}, language = 'en' } = {}) {
  const usage = { translate: 0, ask: used };
  const saved = [];
  const asked = [];
  const admin = {
    rpc: async (name, a) => {
      if (name === 'use_post_ai') {
        const got = Math.min(a.p_want ?? 1, Math.max(0, a.p_limit - usage[a.p_what]));
        usage[a.p_what] += got;
        return { data: got };
      }
      if (name === 'refund_post_ai') usage[a.p_what] -= a.p_count ?? 1;
      return { data: null };
    },
    from: (table) => {
      const query = { select: () => query, eq: () => query, upsert: async (row) => (saved.push([table, row]), {}) };
      query.single = query.maybeSingle = async () => ({ data: table === 'profiles' ? { language } : table === 'post_ai_usage' ? { used: usage.ask } : kept ?? null });
      return query;
    },
  };
  const asUser = { rpc: async (name, { p_ids }) => ({ data: (name === 'post_rows' ? posts : comments).filter((row) => p_ids.includes(row.id)) }) };
  const ask = async (request) => (asked.push(request), gemini(request));
  const load = async (path, room) => (files[path] && files[path].size <= room ? { type: 'image/jpeg', base64: path, ...files[path] } : null);
  return { usage, saved, asked, run: (body) => answer({ body, userId: ME, asUser, admin, ask, load, now: () => NOW }) };
}
const photo = (n) => ({ kind: 'image', path: `p${n}`, thumb: `t${n}` });
const post = { id: id(1), caption: 'नमस्ते', translation: null, created_at: '2026-12-24T00:00:00Z', media: [photo(1)] };

test('translates only what is visible and not known yet, saves it and counts it', async () => {
  const t = setup({ posts: [post, { ...post, id: id(2), translation: 'Known' }], comments: [{ id: id(3), body: '😂😂', translation: null }], gemini: () => translated('Hello') });
  const { body } = await t.run({ action: 'translate', posts: [id(1), id(2), id(7)], comments: [id(3)] });
  assert.deepEqual(body, { posts: { [id(1)]: 'Hello', [id(2)]: 'Known' }, comments: { [id(3)]: '😂😂' } });
  assert.deepEqual([t.asked.length, t.usage.translate, t.saved], [1, 1, [['post_translations', { post_id: id(1), language: 'en', body: 'Hello' }]]]);
});

test('a failed or unneeded translation is not counted', async () => {
  const failed = setup({ posts: [post] });
  assert.deepEqual((await failed.run({ action: 'translate', posts: [id(1)] })).body, { posts: {}, comments: {} });
  const same = setup({ posts: [{ ...post, caption: 'Hello!' }], gemini: () => translated('hello') });
  await same.run({ action: 'translate', posts: [id(1)] });
  assert.deepEqual([failed.usage.translate, failed.saved.length, same.usage.translate, same.saved.length], [0, 0, 0, 1]);
});

test('bad requests are refused', async () => {
  for (const body of [{}, { action: 'translate' }, { action: 'translate', posts: ['x'] }, { action: 'translate', posts: Array(21).fill(id(1)) }, { action: 'ask', id: id(1), what: 'write a poem' }, { action: 'ask', id: 'x', what: 'check' }]) {
    assert.equal((await setup({ posts: [post] }).run(body)).status, 400);
  }
  assert.equal((await setup().run({ action: 'ask', id: id(1), what: 'check' })).status, 404);
});

test('a fact check searches, gives its verdict and only safe, different sources', async () => {
  const t = setup({ posts: [post], files: { p1: { size: 10 } }, gemini: () => says('MOSTLY TRUE\nIt opened in 2020.', pages) });
  const { body } = await t.run({ action: 'ask', id: id(1), what: 'check' });
  assert.deepEqual(body, { verdict: 'mostly_true', text: 'It opened in 2020.', sources: [{ title: 'a.example', url: 'https://a.example/x' }], searches: ['q'], partly: false, left: 9 });
  assert.deepEqual([t.asked[0].tools, t.asked[0].contents[0].parts[0].inlineData.data, t.saved[0][0]], [[{ google_search: {} }], 'p1', 'post_answers']);
});

test('no source, no verdict', async () => {
  const t = setup({ posts: [post], files: { p1: { size: 10 } }, gemini: () => says('FALSE\nI think not.') });
  assert.equal((await t.run({ action: 'ask', id: id(1), what: 'check' })).body.verdict, 'unclear');
  assert.deepEqual(readCheck('Hmm, hard to say'), { verdict: 'unclear', text: 'Hmm, hard to say' });
});

test('a big video is judged by its still, and the person is told', async () => {
  const t = setup({ posts: [{ ...post, media: [{ kind: 'video', path: 'v', thumb: 'tv' }] }], files: { v: { size: 40e6 }, tv: { size: 5 } }, gemini: () => says('A beach.') });
  const { body } = await t.run({ action: 'ask', id: id(1), what: 'explain' });
  assert.deepEqual([body.partly, body.text, t.asked[0].contents[0].parts[0].inlineData.data, t.asked[0].tools], [true, 'A beach.', 'tv', undefined]);
});

test('saved answers are free, old fact checks are made again, and the limit holds', async () => {
  const old = { answer: { text: 'Old' }, created_at: '2026-12-01T00:00:00Z' };
  const options = { posts: [post], kept: old, files: { p1: { size: 1 } }, gemini: () => says('UNCLEAR\nNew') };
  const free = setup({ ...options, used: 10 });
  assert.deepEqual([(await free.run({ action: 'ask', id: id(1), what: 'explain' })).body, free.asked.length], [{ text: 'Old', left: 0 }, 0]);
  assert.equal((await free.run({ action: 'ask', id: id(1), what: 'check' })).body.limit_reached, true);
  assert.equal((await setup(options).run({ action: 'ask', id: id(1), what: 'check' })).body.text, 'New');
});

test('a failure gives the question back', async () => {
  const t = setup({ posts: [post], files: { p1: { size: 1 } } });
  const { status } = await t.run({ action: 'ask', id: id(1), what: 'explain' });
  assert.deepEqual([status, t.usage.ask, t.saved.length], [502, 0, 0]);
});

test('a story’s words are translated together: names stay, nothing is counted if it fails', async () => {
  const story = { id: id(4), caption: null, texts: [{ text: 'नमस्ते' }, { text: '@ravi', user: ME }, { text: '123' }], translation: null };
  const good = setup({ comments: [story], gemini: () => translated('Hello') });
  assert.deepEqual((await good.run({ action: 'story', id: id(4) })).body, { words: ['', 'Hello', '@ravi', '123'] });
  assert.deepEqual([good.asked.length, good.usage.translate, good.saved[0][0]], [1, 1, 'story_translations']);
  const bad = setup({ comments: [story] });
  assert.equal((await bad.run({ action: 'story', id: id(4) })).status, 502);
  assert.deepEqual([bad.usage.translate, bad.saved.length], [0, 0]);
  const known = setup({ comments: [{ ...story, translation: ['', 'Hi', '@ravi', '123'] }] });
  assert.deepEqual([(await known.run({ action: 'story', id: id(4) })).body.words[1], known.asked.length], ['Hi', 0]);
  assert.equal((await setup().run({ action: 'story', id: id(4) })).status, 404);
});
