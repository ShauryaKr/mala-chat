// Checks who gets heard and who gets the translation, with stand-ins for
// LiveKit and Gemini.  Run:  npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CallTranslator, parseState } from './translator.mjs';

function setup() {
  const opened = [];
  const played = [];
  const closed = [];
  const translator = new CallTranslator({
    async openSession(language, onAudio) {
      const sent = [];
      opened.push({ language, sent, onAudio });
      return { send: (s) => sent.push(s.length), close: () => closed.push(language) };
    },
    async createOutput(id) {
      return { play: (s) => played.push([id, s.length]), close: async () => closed.push(id) };
    },
  });
  return { translator, opened, played, closed };
}
const meta = (changes) =>
  JSON.stringify({ translate: true, speaker: 'a', until: Date.now() + 60000, languages: { a: 'en', b: 'zh' }, ...changes });
const audio = new Int16Array(1600);
const tick = () => new Promise((done) => setImmediate(done));
const sent = (session) => session.sent.length;

test('only the speaker is translated, into the other language', async () => {
  const { translator, opened, played } = setup();
  await translator.update(meta());
  await translator.hear('b', audio);
  await translator.hear('a', audio);
  await tick();
  assert.equal(opened.length, 1);
  assert.equal(opened[0].language, 'zh-Hans');
  assert.deepEqual(opened[0].sent, [1600]);
  await opened[0].onAudio(new Int16Array(240));
  assert.deepEqual(played, [['b', 240]]);
});

test('connects when the turn starts, before anyone speaks', async () => {
  const { translator, opened } = setup();
  await translator.update(meta());
  await translator.update(meta());
  assert.equal(opened.length, 1);
  assert.equal(sent(opened[0]), 0);
});

test('audio is sent in 100 ms pieces', async () => {
  const { translator, opened } = setup();
  await translator.update(meta());
  for (let i = 0; i < 9; i++) await translator.hear('a', new Int16Array(160));
  await tick();
  assert.equal(sent(opened[0]), 0);
  await translator.hear('a', new Int16Array(160));
  await tick();
  assert.deepEqual(opened[0].sent, [1600]);
});

test('taking the turn switches direction and finishes the last words', async () => {
  const { translator, opened } = setup();
  await translator.update(meta());
  await translator.hear('a', audio);
  await translator.hear('a', new Int16Array(160));
  await translator.update(meta({ speaker: 'b' }));
  await translator.hear('a', audio);
  await translator.hear('b', audio);
  await tick();
  assert.deepEqual(opened[0].sent, [1600, 160, ...Array(10).fill(1600)]);
  assert.equal(opened[1].language, 'en');
  assert.deepEqual(opened[1].sent, [1600]);
});

test('reports the delay once for each stretch of speech', async () => {
  const delays = [];
  const { translator } = setup();
  translator.onDelay = (seconds) => delays.push(seconds);
  await translator.update(meta());
  const speech = new Int16Array(1600).fill(5000);
  await translator.hear('a', speech);
  await translator.play('b', speech);
  await translator.play('b', speech);
  assert.equal(delays.length, 1);
});

test('nothing is sent when off or out of time', async () => {
  const { translator, opened, closed } = setup();
  await translator.update(meta());
  await translator.hear('a', audio);
  await translator.update(meta({ translate: false }));
  await translator.hear('a', audio);
  await tick();
  assert.deepEqual(opened[0].sent, [1600]);
  assert.deepEqual(closed.sort(), ['a', 'b', 'zh-Hans']);
  assert.equal(parseState(meta({ until: Date.now() - 1 })), null);
  assert.equal(parseState(''), null);
});

test('a failed start waits before trying again', async (t) => {
  t.mock.method(console, 'error', () => {});
  let tries = 0;
  const translator = new CallTranslator({
    async openSession(_language, _onAudio, onClose) {
      tries++;
      onClose(); // Google closes the connection before refusing it
      throw new Error('404');
    },
    createOutput: async () => ({ play() {}, close: async () => {} }),
  });
  await translator.update(meta());
  await translator.hear('a', audio);
  await translator.hear('a', audio);
  assert.equal(tries, 1);
});
