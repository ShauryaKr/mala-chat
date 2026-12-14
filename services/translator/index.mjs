// The translator program. Run it next to the app:  npm start
// It joins a call only while both people have agreed to translation.
import { GoogleGenAI, Modality } from '@google/genai';
import {
  AudioFrame, AudioSource, AudioStream, LocalAudioTrack, Room, RoomEvent,
  TrackKind, TrackPublishOptions, TrackSource,
} from '@livekit/rtc-node';
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';

import { CallTranslator, parseState } from './translator.mjs';

const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, GEMINI_API_KEY } = process.env;
if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET || !GEMINI_API_KEY) {
  console.error('Fill in services/translator/.env first (see .env.example).');
  process.exit(1);
}
const MODEL = process.env.TRANSLATE_MODEL || 'gemini-4-live-translate';
// One fixed voice, so it never changes between male and female mid-call.
// "Kore" is a female voice, "Puck" a male one.
const VOICE = process.env.TRANSLATE_VOICE || 'Kore';
let useInstruction = true;
// Live audio is only served on v1beta; the library's default (v1) answers 404.
const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY, apiVersion: 'v1beta' });
const rooms = new RoomServiceClient(LIVEKIT_URL.replace(/^ws/, 'http'), LIVEKIT_API_KEY, LIVEKIT_API_SECRET);
const active = new Set();

const instruction = (language) =>
  `You are interpreting a phone call into the language with code "${language}". ` +
  'Translate completely and faithfully, in natural everyday speech with native pronunciation. ' +
  'Keep names, numbers, dates and money amounts exact.';

async function openSession(language, onAudio, onClose) {
  let queue = Promise.resolve();
  let open = true;
  const connect = ai.live.connect({
    model: MODEL,
    config: {
      responseModalities: [Modality.AUDIO],
      // Echo: words already in the listener's language are spoken too.
      translationConfig: { targetLanguageCode: language, echoTargetLanguage: true },
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } },
      ...(useInstruction && { systemInstruction: instruction(language) }),
    },
    callbacks: {
      onmessage: (message) => {
        for (const part of message.serverContent?.modelTurn?.parts ?? []) {
          if (!part.inlineData?.data) continue;
          const bytes = Buffer.from(part.inlineData.data, 'base64');
          const samples = new Int16Array(bytes.length >> 1);
          for (let i = 0; i < samples.length; i++) samples[i] = bytes.readInt16LE(i * 2);
          queue = queue.then(() => onAudio(samples)).catch(() => {});
        }
      },
      onerror: (event) => console.error('Gemini error:', event.message),
      onclose: (event) => {
        if (open) console.log('Translation session closed', event?.reason ?? '');
        open = false;
        onClose();
      },
    },
  });
  const session = await connect.catch((error) => {
    // If Google refuses the extra guidance, translate without it next time.
    useInstruction = false;
    throw error;
  });
  console.log(`Translating into ${language}`);
  return {
    send: (samples) => {
      if (!open) return;
      const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength).toString('base64');
      session.sendRealtimeInput({ audio: { data, mimeType: 'audio/pcm;rate=16000' } });
    },
    close: () => {
      open = false;
      session.close();
    },
  };
}

async function join(name) {
  active.add(name);
  const room = new Room();
  const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, { identity: 'translator', ttl: '15m' });
  token.addGrant({ roomJoin: true, room: name, canPublish: true, canSubscribe: true });

  const translator = new CallTranslator({
    openSession,
    onDelay: (seconds) => console.log(`Translation started ${seconds.toFixed(1)} s after speech`),
    async createOutput(listenerId) {
      const source = new AudioSource(24000, 1);
      const track = LocalAudioTrack.createAudioTrack(`to:${listenerId}`, source);
      const options = new TrackPublishOptions();
      options.source = TrackSource.SOURCE_MICROPHONE;
      const publication = await room.localParticipant.publishTrack(track, options);
      return {
        play: (samples) => source.captureFrame(new AudioFrame(samples, 24000, 1, samples.length)),
        close: async () => {
          await room.localParticipant.unpublishTrack(publication.sid).catch(() => {});
          await source.close();
        },
      };
    },
  });

  let timer;
  let leaving = false;
  async function leave() {
    if (leaving) return;
    leaving = true;
    clearInterval(timer);
    await translator.close();
    await room.disconnect();
    active.delete(name);
    console.log('Left a call');
  }
  async function sync() {
    if (leaving) return;
    if (!parseState(room.metadata)) return leave();
    await translator.update(room.metadata);
  }

  const listen = async (track, participant) => {
    if (track.kind !== TrackKind.KIND_AUDIO) return;
    for await (const frame of new AudioStream(track, 16000, 1)) {
      if (leaving) break;
      await translator.hear(participant.identity, frame.data);
    }
  };

  room.on(RoomEvent.TrackSubscribed, (track, _publication, participant) => {
    listen(track, participant).catch((error) => console.error('Audio error:', error.message));
  });
  room.on(RoomEvent.RoomMetadataChanged, () => sync().catch((error) => console.error(error.message)));
  room.on(RoomEvent.ParticipantDisconnected, () => leave());
  room.on(RoomEvent.Disconnected, () => leave());

  try {
    await room.connect(LIVEKIT_URL, await token.toJwt(), { autoSubscribe: true });
    console.log('Joined a call');
    await sync();
    // Stops on time when the free minutes run out.
    timer = setInterval(() => sync().catch(() => {}), 1000);
  } catch (error) {
    console.error('Could not join the call:', error.message);
    await leave();
  }
}

console.log(`Translator ready (model ${MODEL}). Waiting for calls. Ctrl+C to stop.`);
let failing = false;
for (;;) {
  try {
    for (const room of await rooms.listRooms()) {
      if (!active.has(room.name) && parseState(room.metadata)) join(room.name);
    }
    failing = false;
  } catch (error) {
    if (!failing) console.error('Cannot reach LiveKit:', error.message);
    failing = true;
  }
  await new Promise((done) => setTimeout(done, 1500));
}
