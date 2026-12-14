// Translates one call. While translation is on, it hears only the person whose
// turn it is and speaks to the other person in their language.
// The room's metadata (written by the call-token function) says what to do:
//   { translate, speaker, until, languages: { userId: languageCode } }

// Gemini wants "zh-Hans" for Mandarin; the other app codes match as they are.
export const targetCode = (code) => (code === 'zh' ? 'zh-Hans' : code);

const CHUNK = 1600; // 100 ms of 16 kHz audio
const QUIET_CHUNKS = 10; // 1 second of silence, so the last words come out

export function parseState(metadata) {
  try {
    const state = JSON.parse(metadata);
    return state?.translate && state.until > Date.now() ? state : null;
  } catch {
    return null;
  }
}

const isLoud = (samples) => samples.some((s) => Math.abs(s) > 1000);

/**
 * openSession(languageCode, onAudio, onClose) -> { send(Int16Array), close() }
 * createOutput(listenerId) -> Promise<{ play(Int16Array), close() }>
 */
export class CallTranslator {
  constructor({ openSession, createOutput, onDelay }) {
    this.onDelay = onDelay;
    this.timing = new Map(); // listenerId -> when the current speech started
    this.openSession = openSession;
    this.createOutput = createOutput;
    this.state = null;
    this.outputs = new Map(); // listenerId -> output
    this.sessions = new Map(); // listenerId -> Promise<session>
    this.pending = new Map(); // speakerId -> samples not yet sent
  }

  async update(metadata) {
    const before = this.state;
    this.state = parseState(metadata);
    if (!this.state) return this.close();
    const { speaker } = this.state;
    if (before && before.speaker !== speaker) this.finish(before);
    // Publish a track for each person right away, so the app knows we're here.
    for (const id of Object.keys(this.state.languages)) {
      if (!this.outputs.has(id)) this.outputs.set(id, this.createOutput(id));
    }
    await Promise.all(this.outputs.values());
    // Connect as soon as the turn starts, not when the first words arrive.
    if (before?.speaker !== speaker) {
      const listenerId = this.listenerFor(this.state, speaker);
      if (listenerId) this.session(listenerId, this.state.languages[listenerId]);
    }
  }

  listenerFor(state, speakerId) {
    return speakerId && Object.keys(state.languages).find((id) => id !== speakerId);
  }

  /** The turn moved on: send what's left of it, then a little silence. */
  finish(state) {
    const listenerId = this.listenerFor(state, state.speaker);
    const session = this.sessions.get(listenerId);
    const rest = this.pending.get(state.speaker) ?? [];
    this.pending.delete(state.speaker);
    session?.then((live) => {
      if (!live) return;
      if (rest.length) live.send(Int16Array.from(rest));
      for (let i = 0; i < QUIET_CHUNKS; i++) live.send(new Int16Array(CHUNK));
    });
  }

  /** Audio from a person, as 16 kHz mono samples. */
  async hear(speakerId, samples) {
    const state = this.state;
    if (!state || state.speaker !== speakerId || state.until <= Date.now()) return;
    const before = this.pending.get(speakerId) ?? [];
    const joined = before.concat(Array.from(samples));
    if (joined.length < CHUNK) return void this.pending.set(speakerId, joined);
    this.pending.set(speakerId, []);
    const listenerId = this.listenerFor(state, speakerId);
    if (!listenerId) return;
    const chunk = Int16Array.from(joined);
    this.time(listenerId, chunk);
    // Not awaited: waiting here would hold back the audio behind this piece.
    this.session(listenerId, state.languages[listenerId]).then((live) => live?.send(chunk));
  }

  /** Notes when someone starts speaking after a pause, to measure the delay. */
  time(listenerId, samples) {
    if (!isLoud(samples)) return;
    const last = this.timing.get(listenerId);
    const now = Date.now();
    this.timing.set(listenerId, {
      start: !last || now - last.heard > 2000 ? now : last.start,
      heard: now,
    });
  }

  async play(listenerId, samples) {
    const timing = this.timing.get(listenerId);
    if (timing?.start && isLoud(samples)) {
      this.onDelay?.((Date.now() - timing.start) / 1000);
      timing.start = 0; // report once for each stretch of speech
    }
    await (await this.outputs.get(listenerId))?.play(samples);
  }

  session(listenerId, language) {
    let session = this.sessions.get(listenerId);
    if (!session) {
      let opened = false;
      // Only forget this attempt, never a newer one that replaced it.
      const forget = () => this.sessions.get(listenerId) === session && this.sessions.delete(listenerId);
      session = this.openSession(
        targetCode(language),
        (samples) => this.play(listenerId, samples),
        // Google closes long sessions; the next audio opens a new one.
        () => opened && forget(),
      )
        .then((live) => {
          opened = true;
          return live;
        })
        .catch((error) => {
          console.error('Could not start translation:', error.message);
          setTimeout(forget, 3000); // wait before trying again
          return null;
        });
      this.sessions.set(listenerId, session);
    }
    return session;
  }

  async close() {
    this.state = null;
    const sessions = [...this.sessions.values()];
    const outputs = [...this.outputs.values()];
    this.sessions.clear();
    this.outputs.clear();
    this.pending.clear();
    this.timing.clear();
    for (const session of await Promise.all(sessions)) session?.close();
    for (const output of await Promise.all(outputs)) await output.close();
  }
}
