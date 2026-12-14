import { type RemoteParticipant, Room, RoomEvent, Track } from 'livekit-client';

import type { CallAudio, CallOptions } from './call-audio';

const TRANSLATOR = 'translator';

/** The browser and computer decide where sound plays. */
export const canUseSpeaker = false;

export async function joinCall({ url, token, onPeerLeft, onTranslator, onTranslatorSpeaking }: CallOptions): Promise<CallAudio> {
  // Send sound continuously. Skipping "silent" parts can clip the start of words,
  // which the translator then gets wrong.
  const room = new Room({ publishDefaults: { dtx: false } });
  const players = new Map<HTMLMediaElement, { translator: boolean; forMe: boolean }>();
  let translating = false;

  // Hear the other person directly, or only their translation.
  function route() {
    const here = [...players.values()].some((p) => p.translator && p.forMe);
    for (const [player, p] of players) {
      player.muted = p.translator ? !(translating && p.forMe) : translating && here;
    }
    onTranslator(here);
  }

  room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
    if (track.kind !== Track.Kind.Audio) return;
    const player = track.attach();
    players.set(player, {
      translator: participant.identity === TRANSLATOR,
      forMe: publication.trackName === `to:${room.localParticipant.identity}`,
    });
    document.body.appendChild(player);
    route();
  });
  room.on(RoomEvent.TrackUnsubscribed, (track) => {
    track.detach().forEach((player) => {
      players.delete(player);
      player.remove();
    });
    route();
  });
  room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
    onTranslatorSpeaking(speakers.some((s) => s.identity === TRANSLATOR));
  });
  const left = (participant: RemoteParticipant) => {
    if (participant.identity !== TRANSLATOR) onPeerLeft();
  };
  room.on(RoomEvent.ParticipantDisconnected, left);

  async function leave() {
    room.off(RoomEvent.ParticipantDisconnected, left);
    await room.disconnect();
    players.forEach((_, player) => player.remove());
  }

  try {
    await room.connect(url, token);
    await room.localParticipant.setMicrophoneEnabled(true);
    await room.startAudio();
  } catch (error) {
    await leave();
    const name = (error as Error).name;
    throw new Error(
      name === 'NotAllowedError'
        ? 'Allow the microphone in your browser, then call again.'
        : name === 'NotFoundError'
          ? 'No microphone found.'
          : 'Couldn’t connect the call. Check your internet.',
    );
  }
  return {
    setMuted: async (muted) => {
      await room.localParticipant.setMicrophoneEnabled(!muted);
    },
    setTranslating: (on) => {
      translating = on;
      route();
    },
    setSpeaker: async () => {},
    leave,
  };
}
