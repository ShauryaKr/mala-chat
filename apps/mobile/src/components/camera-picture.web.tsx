import { createElement, useCallback, useEffect, useImperativeHandle, useRef } from 'react';

import type { Attachment } from '@/lib/media';
import type { CameraPictureProps } from './camera-picture';

export type { CameraHandle, CameraPictureProps, CameraState, Facing, Flash } from './camera-picture';

export const hasCamera = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
/** Browsers can't use the flash. */
export const hasFlash = false;
export const openCameraSettings = undefined;

/** The website's live camera picture. It draws no buttons. */
export function CameraPicture({ ref, facing, whole, onState }: CameraPictureProps) {
  const video = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  /** The picture is shown like a mirror, unless it is a phone's back camera. */
  const mirror = facing === 'front';
  const tell = useRef(onState);
  useEffect(() => {
    tell.current = onState;
  });

  useEffect(() => {
    let alive = true;
    const look = { facingMode: facing === 'front' ? 'user' : 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } };
    tell.current('starting');
    navigator.mediaDevices
      .getUserMedia({ video: look, audio: true })
      .catch(() => navigator.mediaDevices.getUserMedia({ video: look }))
      .then((media) => {
        if (!alive) return media.getTracks().forEach((track) => track.stop());
        stream.current = media;
        const element = video.current;
        if (!element) return;
        element.srcObject = media;
        element.play().catch(() => undefined);
      })
      .catch((problem: DOMException) => alive && tell.current(problem?.name === 'NotAllowedError' ? 'denied' : 'broken'));
    return () => {
      alive = false;
      if (recorder.current?.state === 'recording') recorder.current.stop();
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
    };
  }, [facing]);

  const stop = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);

  useImperativeHandle(ref, () => ({
    async photo() {
      const element = video.current;
      if (!element?.videoWidth) throw new Error('No picture');
      const canvas = document.createElement('canvas');
      canvas.width = element.videoWidth;
      canvas.height = element.videoHeight;
      const draw = canvas.getContext('2d')!;
      if (mirror) {
        draw.translate(canvas.width, 0);
        draw.scale(-1, 1);
      }
      draw.drawImage(element, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
      if (!blob) throw new Error('No picture');
      return { kind: 'image', uri: URL.createObjectURL(blob), name: `photo-${Date.now()}.jpg`, type: 'image/jpeg', size: blob.size, shot: true };
    },
    async record(most, onStart) {
      if (!stream.current || typeof MediaRecorder === 'undefined') throw new Error('No recorder');
      const type = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((one) => MediaRecorder.isTypeSupported(one));
      const parts: Blob[] = [];
      const made = new MediaRecorder(stream.current, type ? { mimeType: type } : undefined);
      recorder.current = made;
      const from = Date.now();
      return new Promise<Attachment>((resolve, reject) => {
        const limit = setTimeout(stop, most.seconds * 1000);
        made.ondataavailable = (event) => event.data.size && parts.push(event.data);
        made.onerror = () => reject(new Error('Recording failed'));
        made.onstop = () => {
          clearTimeout(limit);
          const kind = (made.mimeType || type || 'video/webm').split(';')[0];
          const blob = new Blob(parts, { type: kind });
          const ms = Math.min(most.seconds * 1000, Math.max(500, Date.now() - from));
          resolve({ kind: 'video', uri: URL.createObjectURL(blob), name: `video-${Date.now()}.${kind.includes('mp4') ? 'mp4' : 'webm'}`, type: kind, size: blob.size, seconds: ms / 1000, durationMs: ms, most, shot: true });
        };
        made.start();
        onStart();
      });
    },
    stop,
  }), [mirror, stop]);

  return createElement('video', {
    ref: video,
    muted: true,
    playsInline: true,
    autoPlay: true,
    'aria-label': 'Camera',
    onLoadedData: () => tell.current('ready'),
    style: { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: whole ? 'contain' : 'cover', transform: mirror ? 'scaleX(-1)' : undefined, background: '#000' },
  });
}
