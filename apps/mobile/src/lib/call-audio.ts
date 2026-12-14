// Phones. Real-phone calling needs a development build and is added later;
// the web version is in call-audio.web.ts.
export type CallAudio = { setMuted: (muted: boolean) => Promise<void>; leave: () => Promise<void> };

export async function joinCall(_options: {
  url: string;
  token: string;
  onPeerLeft: () => void;
}): Promise<CallAudio> {
  throw new Error('Calls work in the web version for now.');
}
