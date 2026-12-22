import Ionicons from '@expo/vector-icons/Ionicons';
import { createElement, useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { Brand } from '@/constants/brand';
import type { Attachment } from '@/lib/media';
import { registerWebCamera } from '@/lib/web-camera';

type Result = { file?: Attachment; problem?: string; pickFile?: boolean };

/**
 * Website only. Camera in the attach panel opens this screen: it asks the browser for the computer's camera,
 * shows the live picture and takes a photo or records a video (up to 30 s). Render it once in the chat screen.
 */
export function WebCamera() {
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState('');
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const finish = useRef<((r: Result) => void) | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  const stopStream = () => {
    clearInterval(timer.current);
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  };
  const done = useCallback((result: Result) => {
    stopStream();
    setOpen(false);
    setRecording(false);
    setSeconds(0);
    finish.current?.(result);
    finish.current = null;
  }, []);

  useEffect(() => {
    registerWebCamera(
      () =>
        new Promise<Result>((resolve) => {
          if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
            resolve({ pickFile: true });
            return;
          }
          finish.current = resolve;
          setProblem('');
          setOpen(true);
        }),
    );
    return () => registerWebCamera(undefined);
  }, []);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user' }, audio: true })
      .catch(() => navigator.mediaDevices.getUserMedia({ video: true }))
      .then((media) => {
        if (!alive) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = media;
        const element = video.current;
        if (element) {
          element.srcObject = media;
          element.play().catch(() => undefined);
        }
      })
      .catch((error: unknown) => {
        if (!alive) return;
        const name = error instanceof Error ? error.name : 'Error';
        const policy = (document as unknown as { permissionsPolicy?: { allowsFeature: (f: string) => boolean } }).permissionsPolicy;
        let why = 'Mala.chat can’t use the camera.';
        if (policy && !policy.allowsFeature('camera')) why = 'This page is not allowed to use the camera (site setting). Refresh with Cmd+Shift+R after the latest update.';
        else if (name === 'NotAllowedError' || name === 'SecurityError') why = 'The camera is blocked for this site. Click the icon at the left of the address bar, set Camera to Allow, then reload the page.';
        else if (name === 'NotFoundError' || name === 'OverconstrainedError') why = 'No camera was found on this computer.';
        else if (name === 'NotReadableError' || name === 'AbortError') why = 'The camera is busy. Close other apps or tabs using it (Zoom, Meet, FaceTime) and try again.';
        setProblem(`${why} (${name})`);
      });
    return () => {
      alive = false;
      stopStream();
    };
  }, [open]);

  const photo = () => {
    const element = video.current;
    if (!element || !element.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    canvas.getContext('2d')?.drawImage(element, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) return setProblem('Couldn’t take the photo. Try again.');
        done({ file: { kind: 'image', uri: URL.createObjectURL(blob), name: `photo-${Date.now()}.jpg`, type: 'image/jpeg', size: blob.size } });
      },
      'image/jpeg',
      0.92,
    );
  };

  const startVideo = () => {
    if (!stream.current || typeof MediaRecorder === 'undefined') return setProblem('This browser can’t record video. Take a photo instead.');
    const type = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    chunks.current = [];
    const made = new MediaRecorder(stream.current, type ? { mimeType: type } : undefined);
    made.ondataavailable = (event) => event.data.size && chunks.current.push(event.data);
    made.onstop = () => {
      const kind = made.mimeType || type || 'video/webm';
      const blob = new Blob(chunks.current, { type: kind });
      const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
      done({
        file: {
          kind: 'video',
          uri: URL.createObjectURL(blob),
          name: `video-${Date.now()}.${kind.includes('mp4') ? 'mp4' : 'webm'}`,
          type: kind.split(';')[0],
          size: blob.size,
          seconds,
          durationMs: seconds * 1000,
        },
      });
    };
    const started = Date.now();
    recorder.current = made;
    made.start();
    setRecording(true);
    setSeconds(0);
    timer.current = setInterval(() => {
      const passed = Math.round((Date.now() - started) / 1000);
      setSeconds(passed);
      if (passed >= 30) made.stop();
    }, 250);
  };

  const shutter = () => {
    if (recording) recorder.current?.stop();
    else photo();
  };

  if (!open) return null;
  return (
    <Modal visible animationType="fade" onRequestClose={() => done({})}>
      <View style={styles.screen}>
        <View style={styles.stage}>
          {createElement('video', {
            ref: video,
            muted: true,
            playsInline: true,
            autoPlay: true,
            'aria-label': 'Camera',
            style: { width: '100%', height: '100%', objectFit: 'contain', transform: 'scaleX(-1)', background: '#000' },
          })}
          {problem ? (
            <View style={styles.problemBox}>
              <Text style={styles.problem}>{problem}</Text>
              <Pressable accessibilityRole="button" onPress={() => done({ pickFile: true })} style={styles.fileButton}>
                <Text style={styles.fileText}>Choose a file instead</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close camera" onPress={() => done({})} style={styles.close}>
          <Ionicons name="close" size={26} color={Brand.white} />
        </Pressable>
        {recording ? <Text style={styles.timer}>● {String(Math.floor(seconds / 60))}:{String(seconds % 60).padStart(2, '0')} / 0:30</Text> : null}
        {!problem ? (
          <View style={styles.bar}>
            <Pressable accessibilityRole="button" accessibilityLabel={recording ? 'Stop recording' : 'Take a photo'} onPress={shutter} style={[styles.shutter, recording && styles.shutterOn]}>
              {recording ? <View style={styles.stop} /> : null}
            </Pressable>
            {!recording ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Record a video" onPress={startVideo} style={styles.record}>
                <Ionicons name="videocam" size={24} color={Brand.white} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  stage: { flex: 1 },
  close: { position: 'absolute', top: 24, left: 24, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(60,60,66,0.8)', alignItems: 'center', justifyContent: 'center' },
  timer: { position: 'absolute', top: 34, alignSelf: 'center', color: Brand.white, fontSize: 16, fontWeight: '700' },
  bar: { position: 'absolute', bottom: 32, left: 0, right: 0, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 5, borderColor: Brand.white, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  shutterOn: { backgroundColor: '#D32F2F' },
  stop: { width: 24, height: 24, borderRadius: 4, backgroundColor: Brand.white },
  record: { position: 'absolute', left: '50%', marginLeft: 70, width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(60,60,66,0.8)', alignItems: 'center', justifyContent: 'center' },
  problemBox: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  problem: { color: Brand.white, fontSize: 16, textAlign: 'center', maxWidth: 420 },
  fileButton: { backgroundColor: Brand.saffron, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 22 },
  fileText: { color: Brand.onSaffron, fontWeight: '700', fontSize: 15 },
});
