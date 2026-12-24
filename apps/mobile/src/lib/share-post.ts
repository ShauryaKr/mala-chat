import * as Manipulator from 'expo-image-manipulator';
import { Image } from 'react-native';

import { makePoster } from '@/components/video-poster';
import { cropBox } from '@/lib/crop-math';
import type { Attachment, VideoLimit } from '@/lib/media';
import { askPosts } from '@/lib/posts';
import { fileSize, hidePlace, sendFile } from '@/lib/send-file';
import { chosenRange, prepareVideo } from '@/lib/video-edit';

const MB = 1024 * 1024;
export const POST_MAX = 10;
export const POST_VIDEO: VideoLimit = { seconds: 90, bytes: 50 * MB };
export const STORY_VIDEO: VideoLimit = { seconds: 60, bytes: 50 * MB };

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

/** Cuts a photo to the part that is in the frame. */
async function cut(uri: string, crop: Attachment['crop'], frame: number) {
  // Saved once first, so a photo taken sideways is the right way up before anything is measured.
  const upright = await Manipulator.manipulateAsync(uri, [], { compress: 1, format: Manipulator.SaveFormat.JPEG });
  const box = cropBox(crop, upright.width / upright.height, frame);
  const originX = Math.round(box.x * upright.width);
  const originY = Math.round(box.y * upright.height);
  const width = Math.max(1, Math.min(Math.round(box.width * upright.width), upright.width - originX));
  const height = Math.max(1, Math.min(Math.round(box.height * upright.height), upright.height - originY));
  if (width >= upright.width && height >= upright.height) return upright.uri;
  return (await Manipulator.manipulateAsync(upright.uri, [{ crop: { originX, originY, width, height } }], { compress: 0.95, format: Manipulator.SaveFormat.JPEG })).uri;
}

/** `frame` is the shape to cut photos to; without it they stay whole. */
async function makeReady(item: Attachment, frame?: number): Promise<Ready> {
  if (item.kind === 'image') {
    const file = await shrink(frame ? await cut(item.uri, item.crop, frame) : item.uri, 1920, 'long', 0.8);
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
  // The chosen cover, counted from where the video now begins.
  const cover = item.cover === undefined ? undefined : Math.max(0, item.cover - (video.uri === item.uri ? 0 : chosenRange(item, item.durationMs ?? 0).start));
  const poster = await makePoster(uri, cover).catch(() => {
    throw new Error('A video can’t be read. Try another one.');
  });
  // The still has the video's own shape, already turned the right way up.
  const { width, height } = await pictureSize(poster);
  const part = item.trimStart !== undefined && item.trimEnd !== undefined ? (item.trimEnd - item.trimStart) / 1000 : undefined;
  const whole = item.durationMs ? item.durationMs / 1000 : item.seconds;
  const seconds = Math.min(part ?? whole ?? video.seconds ?? 1, (item.most ?? POST_VIDEO).seconds);
  return { kind: 'video', file: { uri, type, size }, thumb: await shrink(poster, 720, 'short', 0.7), width, height, seconds: Math.max(seconds, 0.1) };
}

/** The same photo or video with the same changes is only uploaded once, also when sharing is tried again. */
const mark = (item: Attachment, frame?: number) => [item.uri, item.trimStart, item.trimEnd, item.muted, item.cover, item.crop?.zoom, item.crop?.x, item.crop?.y, item.kind === 'image' ? frame : ''].join('|');

type Step = (words: string, share: number) => void;

/** Makes everything ready and uploads it. `done` remembers what was uploaded, so after a lost connection only the rest is sent. */
export async function uploadAll(items: Attachment[], frameOf: (item: Attachment) => number | undefined, done: Map<string, Uploaded>, onStep: Step): Promise<Uploaded[]> {
  const many = items.length > 1;
  const out: Uploaded[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const frame = frameOf(item);
    const known = done.get(mark(item, frame));
    if (known) {
      out.push(known);
      continue;
    }
    const what = item.kind === 'video' ? 'video' : 'photo';
    const step = (part: number) => (i + part) / items.length;
    onStep(many ? `Getting ${i + 1} of ${items.length} ready…` : `Getting your ${what} ready…`, step(0));
    const ready = await makeReady(item, frame);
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
      throw new Error('The upload stopped. Check your internet and try again. What’s already uploaded is kept.');
    }
    const uploaded: Uploaded = { kind: ready.kind, path: files[0].path, thumb: files[1].path, width: ready.width, height: ready.height, seconds: ready.seconds };
    done.set(mark(item, frame), uploaded);
    out.push(uploaded);
  }
  onStep('Sharing…', 1);
  return out;
}
/** A file went missing on the server, so the next try has to upload everything again. */
export const lostFiles = (problem: unknown) => /missing|finish uploading/.test((problem as Error).message);

export type PostDetails = {
  caption: string;
  place: string;
  /** People in the post (their ids). */
  tags: string[];
  /** The shape chosen for the whole post, or nothing for the shape of its first photo or video. */
  frame?: number;
  /** The shape it really has: photos that were moved or made bigger are cut to this. */
  shape: number;
};

/** Uploads everything and publishes the post. Returns its id. `onStep` gets the words to show and how far it is (0 to 1). */
export async function sharePost(items: Attachment[], details: PostDetails, done: Map<string, Uploaded>, onStep: Step): Promise<string> {
  // A photo stays whole unless a shape was chosen or it was made bigger. Full screen then shows all of it.
  const media = await uploadAll(items, (item) => details.frame ?? (item.crop && item.crop.zoom > 1 ? details.shape : undefined), done, onStep);
  try {
    const { id } = await askPosts<{ id: string }>({ action: 'publish', caption: details.caption.trim() || null, media, place: details.place.trim() || null, frame: details.frame ? Math.round(details.frame * 10000) / 10000 : null, tags: details.tags });
    return id;
  } catch (problem) {
    if (lostFiles(problem)) done.clear();
    throw problem;
  }
}
