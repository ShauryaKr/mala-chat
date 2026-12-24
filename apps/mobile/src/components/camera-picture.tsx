import { requireOptionalNativeModule } from 'expo';
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import type { Attachment, VideoLimit } from '@/lib/media';

type Lib = typeof import('expo-camera');
/** App builds made before the camera was added don't have its native part. */
const lib = requireOptionalNativeModule('ExpoCamera') ? (require('expo-camera') as Lib) : undefined;
export const hasCamera = !!lib;
export const hasFlash = true;

export type Facing = 'front' | 'back';
export type Flash = 'off' | 'on' | 'auto';
export type CameraHandle = {
  photo: () => Promise<Attachment>;
  /** Records until `stop` or the time is up. Nothing comes back when it was stopped before it really began. */
  record: (most: VideoLimit, onStart: () => void) => Promise<Attachment | undefined>;
  stop: () => void;
};
export type CameraState = 'starting' | 'ready' | 'denied' | 'broken';
export type CameraPictureProps = {
  ref: Ref<CameraHandle>;
  facing: Facing;
  flash: Flash;
  /** Ready to record at once (a reel). Otherwise it switches over when recording starts. */
  video: boolean;
  /** Website only: show all of the picture instead of filling the frame. */
  whole?: boolean;
  onState: (state: CameraState) => void;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Switching from photos to video takes the phone a moment. */
const SWITCH_MS = 2500;
export const openCameraSettings = () => void Linking.openSettings();

/** The phone's live camera picture. It draws no buttons. */
export function CameraPicture({ ref, facing, flash, video, onState }: CameraPictureProps) {
  const camera = useRef<InstanceType<Lib['CameraView']>>(null);
  const [allowed, setAllowed] = useState(false);
  const [sound, setSound] = useState(false);
  const [recording, setRecording] = useState(false);
  const wanted = useRef(false);
  const tell = useRef(onState);
  useEffect(() => {
    tell.current = onState;
  });

  useEffect(() => {
    if (!lib) return;
    let alive = true;
    (async () => {
      const seen = await lib.Camera.requestCameraPermissionsAsync();
      if (!alive) return;
      if (!seen.granted) return tell.current('denied');
      // Asked now, because a question in the middle of holding the button would stop the recording.
      const heard = await lib.Camera.requestMicrophonePermissionsAsync();
      if (!alive) return;
      setSound(heard.granted);
      setAllowed(true);
    })().catch(() => alive && tell.current('broken'));
    return () => {
      alive = false;
    };
  }, []);

  const stop = useCallback(() => {
    if (!wanted.current) return;
    wanted.current = false;
    camera.current?.stopRecording();
  }, []);
  useEffect(() => stop, [stop]);

  useImperativeHandle(ref, () => ({
    async photo() {
      const taken = await camera.current?.takePictureAsync({ quality: 0.92 });
      if (!taken) throw new Error('No picture');
      return { kind: 'image', uri: taken.uri, name: `photo-${Date.now()}.jpg`, type: 'image/jpeg', size: 0, shot: true };
    },
    async record(most, onStart) {
      wanted.current = true;
      setRecording(true);
      try {
        const until = Date.now() + SWITCH_MS;
        for (;;) {
          await wait(120);
          if (!wanted.current) return undefined;
          let from = 0;
          try {
            // It fails at once while the phone is still switching over; a real recording lasts.
            from = Date.now();
            const begun = setTimeout(onStart, 150);
            const made = await camera.current!.recordAsync({ maxDuration: most.seconds }).finally(() => clearTimeout(begun));
            if (!made) return undefined;
            const seconds = Math.min(most.seconds, Math.max(0.5, (Date.now() - from) / 1000));
            const mov = /\.mov$/i.test(made.uri);
            return { kind: 'video', uri: made.uri, name: `video-${Date.now()}.${mov ? 'mov' : 'mp4'}`, type: mov ? 'video/quicktime' : 'video/mp4', size: 0, seconds, durationMs: Math.round(seconds * 1000), most, shot: true };
          } catch (problem) {
            if (Date.now() - from > 400 || Date.now() > until) throw problem;
          }
        }
      } finally {
        wanted.current = false;
        setRecording(false);
      }
    },
    stop,
  }), [stop]);

  if (!lib || !allowed) return <View style={styles.black} />;
  return (
    <lib.CameraView
      ref={camera}
      style={StyleSheet.absoluteFill}
      facing={facing}
      // What you see is what you get: the front camera saves it the way the screen shows it.
      mirror={facing === 'front'}
      mode={video || recording ? 'video' : 'picture'}
      mute={!sound}
      flash={recording ? 'off' : flash}
      enableTorch={recording && flash === 'on' && facing === 'back'}
      videoQuality="1080p"
      onCameraReady={() => tell.current('ready')}
      onMountError={() => tell.current('broken')}
    />
  );
}

const styles = StyleSheet.create({ black: { ...StyleSheet.absoluteFill, backgroundColor: '#000' } });
