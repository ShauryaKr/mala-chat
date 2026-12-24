import * as Manipulator from 'expo-image-manipulator';
import { Image } from 'react-native';

import { makePoster } from '@/components/video-poster';
import type { Attachment, VideoLimit } from '@/lib/media';
import { askPosts } from '@/lib/posts';
import { fileSize, hidePlace, sendFile } from '@/lib/send-file';
import { prepareVideo } from '@/lib/video-edit';

const MB = 1024 * 1024;
export const POST_MAX = 10;
export const POST_VIDEO: VideoLimit = { seconds: 90, bytes: 50 * MB };

/** One photo or video that has been uploaded, ready to be part of a post. */
export type Uploaded = { kind: 'image' | 'video'; path: string; thumb: string; width: number; height: number; seconds?: number };
type Ready = { kind: 'image' | 'video'; file: { uri: string; type: string; size: number }; thumb: { uri: string; type: string; size: number }; width: number; height: number; seconds?: number };

export const pictureSize = (uri: string) => new Promise<{ width: number; height: number }>((resolve, reject) => Image.getSize(uri, (width, height) => resolve({ width, height }), reject));

/** Saves a picture again as a JPEG no bigger than `side` (its long or short side). This also drops where it was taken. */
async function shrink(uri: string, side: number, by: 'long' | 'short', quality: number) {
  const { width, height } = await pictureSize(uri);
  const across = by === 'long' ? width >= height : width < height;
  const now = across ? width : height;
  const result = await Manipulator.manipulateAsync(uri, now > side ? [{ resize: across ? { width: side } : { height: side } }] : [], { compress: quality, format: Manipulator.SaveFormat.JPEG });
  return { uri: result.uri, type: 'image/jpeg', size: await fileSize(result.uri), width: result.width, height: result.height };
}

async function makeReady(item: Attachment): Promise<Ready> {
  if (item.kind === 'image') {
    const file = await shrink(item.uri, 1920, 'long', 0.8);
    if (file.size > 10 * MB) throw new Error('A photo is too big.');
    return { kind: 'image', file, thumb: await shrink(file.uri, 480, 'short', 0.7), width: file.width, height: file.height };
  }
  const video = await prepareVideo(item, false);
  const type = video.type === 'video/quicktime' || /\.mov$/i.test(video.name) ? 'video/quicktime' : 'video/mp4';
  // Some browsers can only make WebM videos, which iPhones can't play.
  if (video.type.includes('webm') || /\.webm$/i.test(video.name)) throw new Error('This browser can’t prepare that video for every phone. Use Chrome, or share it from the app.');
  const uri = await hidePlace(video.uri, type);
  const size = await fileSize(uri);
  if (size > POST_VIDEO.bytes) throw new Error(`A video is over ${POST_VIDEO.bytes / MB} MB. Trim it shorter.`);
  const poster = await makePoster(uri).catch(() => {
    throw new Error('A video can’t be read. Try another one.');
  });
  // The still has the video's own shape, already turned the right way up.
  const { width, height } = await pictureSize(poster);
  const cut = item.trimStart !== undefined && item.trimEnd !== undefined ? (item.trimEnd - item.trimStart) / 1000 : undefined;
  const whole = item.durationMs ? item.durationMs / 1000 : item.seconds;
  const seconds = Math.min(cut ?? whole ?? video.seconds ?? 1, POST_VIDEO.seconds);
  return { kind: 'video', file: { uri, type, size }, thumb: await shrink(poster, 720, 'short', 0.7), width, height, seconds: Math.max(seconds, 0.1) };
}

/** The same photo or video with the same trim and sound is only uploaded once, also when sharing is tried again. */
const mark = (item: Attachment) => [item.uri, item.trimStart, item.trimEnd, item.muted].join('|');

/**
 * Makes everything ready, uploads it and publishes the post. Returns its id. `done` remembers what was uploaded, so
 * after a lost connection only the rest is sent. `onStep` gets the words to show and how far it is (0 to 1).
 */
export async function sharePost(items: Attachment[], caption: string, done: Map<string, Uploaded>, onStep: (words: string, share: number) => void): Promise<string> {
  const many = items.length > 1;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (done.has(mark(item))) continue;
    const what = item.kind === 'video' ? 'video' : 'photo';
    const step = (part: number) => (i + part) / items.length;
    onStep(many ? `Getting ${i + 1} of ${items.length} ready…` : `Getting your ${what} ready…`, step(0));
    const ready = await makeReady(item);
    const words = many ? `Uploading ${i + 1} of ${items.length}…` : `Uploading your ${what}…`;
    onStep(words, step(0.2));
    const { files } = await askPosts<{ files: { path: string; url: string }[] }>({
      action: 'upload',
      files: [
        { role: ready.kind, type: ready.file.type, size: ready.file.size },
        { role: 'thumb', type: ready.thumb.type, size: ready.thumb.size },
      ],
    });
    const total = ready.file.size + ready.thumb.size;
    try {
      await sendFile(files[1].url, ready.thumb, () => undefined);
      await sendFile(files[0].url, ready.file, (sent) => onStep(words, step(0.2 + 0.8 * Math.min(1, (sent + ready.thumb.size) / total))));
    } catch (problem) {
      console.warn('Upload failed', problem);
      throw new Error('The upload stopped. Check your internet and tap Share again. What’s already uploaded is kept.');
    }
    done.set(mark(item), { kind: ready.kind, path: files[0].path, thumb: files[1].path, width: ready.width, height: ready.height, seconds: ready.seconds });
  }
  onStep('Sharing…', 1);
  try {
    const { id } = await askPosts<{ id: string }>({ action: 'publish', caption: caption.trim() || null, media: items.map((item) => done.get(mark(item))) });
    return id;
  } catch (problem) {
    // A file went missing on the server, so the next try uploads everything again.
    if (/missing|finish uploading/.test((problem as Error).message)) done.clear();
    throw problem;
  }
}
