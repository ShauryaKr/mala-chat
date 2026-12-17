// Calls on iPhone and Android. The web version is in call-audio.web.ts.
import {
  AndroidAudioTypePresets,
  AudioSession,
  registerGlobals,
  setupIOSAudioManagement,
} from '@livekit/react-native';
import { type RemoteAudioTrack, type RemoteParticipant, Room, RoomEvent, Track } from 'livekit-client';
import { Platform } from 'react-native';

// Must run before any call. Like a phone call, sound starts at the earpiece.
registerGlobals({ autoConfigureAudioSession: false });
setupIOSAudioManagement(false);

const TRANSLATOR = 'translator';

/** Phones have an earpiece and a loudspeaker to choose between. */
export const canUseSpeaker = true;

export type CallAudio = {
  setMuted: (muted: boolean) => Promise<void>;
  /** Plays the translator's voice instead of the other person's. */
  setTranslating: (on: boolean) => void;
  setSpeaker: (on: boolean) => Promise<void>;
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

async function setSpeaker(on: boolean) {
  if (Platform.OS === 'ios') return AudioSession.selectAudioOutput(on ? 'force_speaker' : 'default');
  if (on) return AudioSession.selectAudioOutput('speaker');
  const outputs = await AudioSession.getAudioOutputs();
  const quiet = ['bluetooth', 'headset', 'earpiece'].find((output) => outputs.includes(output));
  if (quiet) await AudioSession.selectAudioOutput(quiet);
}

export async function joinCall({ url, token, onPeerLeft, onTranslator, onTranslatorSpeaking }: CallOptions): Promise<CallAudio> {
  await AudioSession.configureAudio({
    android: {
      preferredOutputList: ['bluetooth', 'headset', 'earpiece', 'speaker'],
      audioTypeOptions: AndroidAudioTypePresets.communication,
    },
  });
  await AudioSession.startAudioSession();

  // Same as the web: send sound continuously so word starts aren't clipped.
  // The "backup copy" of audio (red) is off: on Android it made setting up the call log an error.
  const room = new Room({ publishDefaults: { dtx: false, red: false } });
  const tracks = new Map<RemoteAudioTrack, { translator: boolean; forMe: boolean }>();
  let translating = false;
  let left = false;

  // Hear the other person directly, or only their translation.
  function route() {
    const here = [...tracks.values()].some((t) => t.translator && t.forMe);
    for (const [track, t] of tracks) {
      const heard = t.translator ? translating && t.forMe : !(translating && here);
      track.setVolume(heard ? 1 : 0);
    }
    onTranslator(here);
  }

  room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
    if (track.kind !== Track.Kind.Audio) return;
    tracks.set(track as RemoteAudioTrack, {
      translator: participant.identity === TRANSLATOR,
      forMe: publication.trackName === `to:${room.localParticipant.identity}`,
    });
    route();
  });
  room.on(RoomEvent.TrackUnsubscribed, (track) => {
    if (tracks.delete(track as RemoteAudioTrack)) route();
  });
  room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
    onTranslatorSpeaking(speakers.some((s) => s.identity === TRANSLATOR));
  });
  const peerLeft = (participant: RemoteParticipant) => {
    if (participant.identity !== TRANSLATOR) onPeerLeft();
  };
  room.on(RoomEvent.ParticipantDisconnected, peerLeft);

  async function leave() {
    if (left) return;
    left = true;
    room.off(RoomEvent.ParticipantDisconnected, peerLeft);
    await room.disconnect();
    await AudioSession.stopAudioSession();
  }

  try {
    await room.connect(url, token);
    await room.localParticipant.setMicrophoneEnabled(true);
  } catch (error) {
    await leave();
    const name = (error as Error).name;
    throw new Error(
      name === 'NotAllowedError' || name === 'SecurityError'
        ? 'Allow the microphone for Mala.chat in your phone’s Settings, then call again.'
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
    setSpeaker,
    leave,
  };
}
