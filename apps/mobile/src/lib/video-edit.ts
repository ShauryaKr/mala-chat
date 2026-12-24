import { Platform, TurboModuleRegistry } from 'react-native';

import { estimateBytes, firstRange, isCut, type Range } from '@/lib/trim-math';
import { limitOf, type Attachment } from '@/lib/media';

/** True on a phone build that has the video-editing part. Older builds and the website can't cut videos. */
export const canEditVideo = Platform.OS !== 'web' && TurboModuleRegistry.get('VideoTrim') != null;

type Lib = typeof import('react-native-video-trim');
const lib = () => require('react-native-video-trim') as Lib;
const MB = 1024 * 1024;
const withScheme = (path: string) => (path.startsWith('/') ? `file://${path}` : path);

/** How long a video is, in milliseconds (0 if it can't be read). */
export async function videoLength(uri: string): Promise<number> {
  if (!canEditVideo) return 0;
  try {
    const result = await lib().isValidFile(uri);
    return result.isValid && result.duration > 0 ? result.duration : 0;
  } catch {
    return 0;
  }
}

/** Little pictures spread along the video for the trim strip. They arrive one by one. */
export async function videoFrames(uri: string, total: number, count: number, onFrame: (index: number, picture: string) => void, alive: () => boolean) {
  if (!canEditVideo || total <= 0) return;
  const { getFrameAt } = lib();
  for (let index = 0; index < count && alive(); index++) {
    try {
      const time = Math.min(total - 100, Math.round(((index + 0.5) / count) * total));
      const frame = await getFrameAt(uri, { time: Math.max(time, 0), maxWidth: 160, quality: 50 });
      if (alive()) onFrame(index, withScheme(frame.outputPath));
    } catch {
      // That tile stays plain.
    }
  }
}

/** What will be sent for this video: its chosen part, with or without sound. */
export function chosenRange(file: Attachment, total: number): Range {
  const fallback = firstRange(total, limitOf(file).seconds * 1000);
  return { start: file.trimStart ?? fallback.start, end: file.trimEnd ?? fallback.end };
}

export function estimateSend(file: Attachment, total: number, hd: boolean): number {
  return estimateBytes(file.size, chosenRange(file, total), total, hd);
}

/**
 * Makes a video ready to send: cuts it to the chosen part, removes the sound if muted, and shrinks it when HD is off.
 * HD with no changes sends the original as it is.
 */
export async function prepareVideo(file: Attachment, hd: boolean): Promise<Attachment> {
  if (!canEditVideo) return file;
  const { trim, compress } = lib();
  const { File } = require('expo-file-system') as typeof import('expo-file-system');
  const total = file.durationMs ?? 0;
  const range = chosenRange(file, total);
  if (range.end - range.start > limitOf(file).seconds * 1000 + 500) throw new Error(`A video can be up to ${limitOf(file).seconds} seconds. Trim it shorter.`);
  const cut = isCut(range, total);
  const muted = !!file.muted;

  let path = file.uri;
  if (cut) {
    path = (await trim(path, { startTime: range.start, endTime: range.end, enablePreciseTrimming: true, removeAudio: muted, outputExt: 'mp4' })).outputPath;
  }
  if (!hd) {
    path = (await compress(path, { quality: 'medium', removeAudio: muted, outputExt: 'mp4' })).outputPath;
  } else if (muted && !cut) {
    path = (await trim(path, { startTime: 0, endTime: total > 0 ? total : range.end, removeAudio: true, outputExt: 'mp4' })).outputPath;
  }
  const uri = withScheme(path);
  const edited = path !== file.uri;
  const size = edited ? (new File(uri).size ?? file.size) : file.size;
  if (size > limitOf(file).bytes) throw new Error(`This video is still over ${Math.round(limitOf(file).bytes / MB)} MB. Trim it or turn HD off.`);
  if (!edited) return file;
  return {
    ...file,
    uri,
    name: file.name.replace(/\.[A-Za-z0-9]+$/, '') + '.mp4',
    type: 'video/mp4',
    size,
    seconds: Math.round((range.end - range.start) / 1000),
  };
}
