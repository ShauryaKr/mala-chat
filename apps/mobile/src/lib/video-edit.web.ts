import { estimateBytes, firstRange, isCut, type Range } from '@/lib/trim-math';
import { limitOf, type Attachment } from '@/lib/media';

// The website version of video editing. Browsers can't cut a video file directly, so the chosen part is played
// out of sight and recorded again (this takes as long as the chosen part, at most 30 seconds).
const MB = 1024 * 1024;

type Capturable = HTMLVideoElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream };

/** True in a browser that can record a playing video (Chrome, Edge, Firefox; not Safari). */
export const canEditVideo =
  typeof document !== 'undefined' &&
  typeof MediaRecorder !== 'undefined' &&
  typeof HTMLVideoElement !== 'undefined' &&
  ('captureStream' in HTMLVideoElement.prototype || 'mozCaptureStream' in HTMLVideoElement.prototype);

function load(uri: string): Promise<Capturable> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video') as Capturable;
    video.preload = 'auto';
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.onerror = () => reject(new Error('This video can’t be opened.'));
    video.onloadedmetadata = () => resolve(video);
    video.src = uri;
  });
}

function seekTo(video: HTMLVideoElement, seconds: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      video.removeEventListener('seeked', done);
      resolve();
    };
    video.addEventListener('seeked', done);
    video.currentTime = seconds;
  });
}

/** How long a video is, in milliseconds (0 if it can't be read). */
export async function videoLength(uri: string): Promise<number> {
  try {
    const video = await load(uri);
    if (!Number.isFinite(video.duration)) {
      // Recordings made by the browser have no length written in the file; jumping far ahead makes it work it out.
      await seekTo(video, 1e9);
      const length = Number.isFinite(video.duration) ? video.duration : video.currentTime;
      return Math.round(length * 1000);
    }
    return Math.round(video.duration * 1000);
  } catch {
    return 0;
  }
}

/** Little pictures spread along the video for the trim strip. They arrive one by one. */
export async function videoFrames(uri: string, total: number, count: number, onFrame: (index: number, picture: string) => void, alive: () => boolean) {
  if (total <= 0) return;
  try {
    const video = await load(uri);
    const canvas = document.createElement('canvas');
    const ratio = (video.videoWidth || 16) / (video.videoHeight || 9);
    canvas.height = 120;
    canvas.width = Math.round(120 * ratio);
    for (let index = 0; index < count && alive(); index++) {
      const time = Math.min(total - 100, Math.round(((index + 0.5) / count) * total));
      await seekTo(video, Math.max(time, 0) / 1000);
      canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
      if (alive()) onFrame(index, canvas.toDataURL('image/jpeg', 0.6));
    }
  } catch {
    // The strip stays plain.
  }
}

export function chosenRange(file: Attachment, total: number): Range {
  const fallback = firstRange(total, limitOf(file).seconds * 1000);
  return { start: file.trimStart ?? fallback.start, end: file.trimEnd ?? fallback.end };
}

export function estimateSend(file: Attachment, total: number, hd: boolean): number {
  return estimateBytes(file.size, chosenRange(file, total), total, hd);
}

/** Plays the chosen part out of sight and records it again: cut to the part, without sound if muted, lighter when HD is off. */
async function record(file: Attachment, range: Range, muted: boolean, hd: boolean): Promise<Blob> {
  const video = await load(file.uri);
  video.muted = false;
  await seekTo(video, range.start / 1000);
  const capture = video.captureStream ?? video.mozCaptureStream;
  if (!capture) throw new Error('This browser can’t prepare videos. Try Chrome.');
  const source = capture.call(video);
  const tracks: MediaStreamTrack[] = [...source.getVideoTracks()];
  let audio: AudioContext | undefined;
  if (!muted) {
    // Sound goes to the recording only, never to the speakers.
    audio = new AudioContext();
    const node = audio.createMediaElementSource(video);
    const sink = audio.createMediaStreamDestination();
    node.connect(sink);
    tracks.push(...sink.stream.getAudioTracks());
    await audio.resume().catch(() => undefined);
  }
  const type = ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(new MediaStream(tracks), { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: hd ? 5_000_000 : 1_800_000 });
  const parts: Blob[] = [];
  recorder.ondataavailable = (event) => event.data.size && parts.push(event.data);
  const finished = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(parts, { type: (recorder.mimeType || type || 'video/webm').split(';')[0] }));
  });
  const stop = () => {
    video.pause();
    if (recorder.state !== 'inactive') recorder.stop();
  };
  video.ontimeupdate = () => {
    if (video.currentTime * 1000 >= range.end - 30) stop();
  };
  video.onended = stop;
  recorder.start(250);
  await video.play();
  const blob = await finished;
  tracks.forEach((track) => track.stop());
  await audio?.close().catch(() => undefined);
  return blob;
}

/** Makes a video ready to send. A video that needs no change goes as it is. */
export async function prepareVideo(file: Attachment, hd: boolean): Promise<Attachment> {
  if (!canEditVideo) return file;
  const total = file.durationMs ?? 0;
  const range = chosenRange(file, total);
  if (range.end - range.start > limitOf(file).seconds * 1000 + 500) throw new Error(`A video can be up to ${limitOf(file).seconds} seconds. Trim it shorter.`);
  const cut = isCut(range, total);
  const muted = !!file.muted;
  const heavy = !hd && file.size > 6 * MB;
  if (!cut && !muted && !heavy) {
    if (file.size > limitOf(file).bytes) throw new Error(`This video is over ${Math.round(limitOf(file).bytes / MB)} MB. Trim it or turn HD off.`);
    return file;
  }
  const blob = await record(file, range, muted, hd);
  if (blob.size > limitOf(file).bytes) throw new Error(`This video is still over ${Math.round(limitOf(file).bytes / MB)} MB. Trim it or turn HD off.`);
  const mp4 = blob.type.includes('mp4');
  return {
    ...file,
    uri: URL.createObjectURL(blob),
    name: file.name.replace(/\.[A-Za-z0-9]+$/, '') + (mp4 ? '.mp4' : '.webm'),
    type: blob.type || 'video/webm',
    size: blob.size,
    seconds: Math.max(1, Math.round((range.end - range.start) / 1000)),
    trimStart: undefined,
    trimEnd: undefined,
    muted: false,
  };
}
