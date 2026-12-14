// Translates one call. While translation is on, it hears only the person whose
// turn it is and speaks to the other person in their language.
// The room's metadata (written by the call-token function) says what to do:
//   { translate, speaker, until, languages: { userId: languageCode } }

// Gemini wants "zh-Hans" for Mandarin; the other app codes match as they are.
export const targetCode = (code) => (code === 'zh' ? 'zh-Hans' : code);

const CHUNK = 1600; // 100 ms of 16 kHz audio

export function parseState(metadata) {
  try {
    const state = JSON.parse(metadata);
    return state?.translate && state.until > Date.now() ? state : null;
  } catch {
    return null;
  }
}

/**
 * openSession(languageCode, onAudio, onClose) -> { send(Int16Array), close() }
 * createOutput(listenerId) -> Promise<{ play(Int16Array), close() }>
 */
export class CallTranslator {
  constructor({ openSession, createOutput }) {
    this.openSession = openSession;
    this.createOutput = createOutput;
    this.state = null;
    this.outputs = new Map(); // listenerId -> output
    this.sessions = new Map(); // listenerId -> Promise<session>
    this.pending = new Map(); // speakerId -> samples not yet sent
  }

  async update(metadata) {
    this.state = parseState(metadata);
    if (!this.state) return this.close();
    // Publish a track for each person right away, so the app knows we're here.
    for (const id of Object.keys(this.state.languages)) {
      if (!this.outputs.has(id)) this.outputs.set(id, this.createOutput(id));
    }
    await Promise.all(this.outputs.values());
  }

  /** Audio from a person, as 16 kHz mono samples. */
  async hear(speakerId, samples) {
    const state = this.state;
    if (!state || state.speaker !== speakerId || state.until <= Date.now()) return;
    const before = this.pending.get(speakerId) ?? [];
    const joined = before.concat(Array.from(samples));
    if (joined.length < CHUNK) return void this.pending.set(speakerId, joined);
    this.pending.set(speakerId, []);
    const listenerId = Object.keys(state.languages).find((id) => id !== speakerId);
    if (!listenerId) return;
    const session = await this.session(listenerId, state.languages[listenerId]);
    session?.send(Int16Array.from(joined));
  }

  session(listenerId, language) {
    let session = this.sessions.get(listenerId);
    if (!session) {
      let opened = false;
      // Only forget this attempt, never a newer one that replaced it.
      const forget = () => this.sessions.get(listenerId) === session && this.sessions.delete(listenerId);
      session = this.openSession(
        targetCode(language),
        async (samples) => (await this.outputs.get(listenerId))?.play(samples),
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
    for (const session of await Promise.all(sessions)) session?.close();
    for (const output of await Promise.all(outputs)) await output.close();
  }
}
