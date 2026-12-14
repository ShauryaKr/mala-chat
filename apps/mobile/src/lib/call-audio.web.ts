import { Room, RoomEvent, Track } from 'livekit-client';

import type { CallAudio } from './call-audio';

export async function joinCall({ url, token, onPeerLeft }: {
  url: string;
  token: string;
  onPeerLeft: () => void;
}): Promise<CallAudio> {
  const room = new Room();
  const players = new Set<HTMLMediaElement>();

  room.on(RoomEvent.TrackSubscribed, (track) => {
    if (track.kind !== Track.Kind.Audio) return;
    const player = track.attach();
    players.add(player);
    document.body.appendChild(player);
  });
  room.on(RoomEvent.TrackUnsubscribed, (track) => {
    track.detach().forEach((player) => {
      players.delete(player);
      player.remove();
    });
  });
  room.on(RoomEvent.ParticipantDisconnected, onPeerLeft);

  async function leave() {
    room.off(RoomEvent.ParticipantDisconnected, onPeerLeft);
    await room.disconnect();
    players.forEach((player) => player.remove());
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
    leave,
  };
}
