// Phones. Real-phone calling needs a development build and is added later;
// the web version is in call-audio.web.ts.
export type CallAudio = {
  setMuted: (muted: boolean) => Promise<void>;
  /** Plays the translator's voice instead of the other person's. */
  setTranslating: (on: boolean) => void;
  leave: () => Promise<void>;
};
export type CallOptions = {
  url: string;
  token: string;
  onPeerLeft: () => void;
  /** The translator has joined and can speak to me. */
  onTranslator: (here: boolean) => void;
  onTranslatorSpeaking: (speaking: boolean) => void;
};

export async function joinCall(_options: CallOptions): Promise<CallAudio> {
  throw new Error('Calls work in the web version for now.');
}
