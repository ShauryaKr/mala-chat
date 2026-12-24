import { requireOptionalNativeModule } from 'expo';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Image, Platform, TurboModuleRegistry } from 'react-native';

import type { Crop } from '@/lib/crop-math';
import { supabase } from '@/lib/supabase';

const MB = 1024 * 1024;
/** What people may send. The server also refuses anything over 25 MB. */
export const LIMITS = {
  imageBytes: 10 * MB,
  videoBytes: 25 * MB,
  videoSeconds: 30,
  fileBytes: 20 * MB,
  voiceSeconds: 120,
};

export type VideoLimit = { seconds: number; bytes: number };
const CHAT_VIDEO: VideoLimit = { seconds: LIMITS.videoSeconds, bytes: LIMITS.videoBytes };
export const limitOf = (file: Attachment) => file.most ?? CHAT_VIDEO;

export type Attachment = {
  kind: 'image' | 'video' | 'file';
  uri: string;
  name: string;
  type: string;
  size: number;
  seconds?: number;
  /** Videos only: full length in milliseconds, the chosen part (milliseconds) and whether the sound is removed. */
  durationMs?: number;
  trimStart?: number;
  trimEnd?: number;
  muted?: boolean;
  /** The caption typed for this one item in the preview screen. */
  caption?: string;
  /** Videos only: how long and how big it may be, when that isn't the same as in a chat. */
  most?: VideoLimit;
  /** Photos only: the part of it that is shown, when it was moved or made bigger. See lib/crop-math.ts. */
  crop?: Crop;
  /** Videos only: the moment (milliseconds) whose picture is the cover. */
  cover?: number;
  /** Taken with the camera in the app just now. */
  shot?: boolean;
};

// Phone apps built before these were added don't have the native part. Check first,
// because loading a missing native module shows a red error in the dev app.
const native = (name: string) => Platform.OS === 'web' || !!requireOptionalNativeModule(name);
export const canPickFiles = native('ExpoDocumentPicker');
export const canRecord = native('ExpoAudio');
// A phone that can cut and shrink videos accepts long and big ones; they are cut to 30 s and made small before sending.
const canEditVideos =
  Platform.OS === 'web'
    ? typeof document !== 'undefined' && typeof MediaRecorder !== 'undefined' && 'captureStream' in HTMLVideoElement.prototype
    : !!TurboModuleRegistry.get('VideoTrim');
const PICK_VIDEO_BYTES = 400 * 1024 * 1024;

const megabytes = (bytes: number) => `${Math.round(bytes / MB)} MB`;
const extension = (name: string, fallback: string) => {
  const found = /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1]?.toLowerCase();
  return found ?? fallback;
};

/** The most items that can be sent in one go. */
export const MAX_AT_ONCE = 10;

export type Picked = { files: Attachment[]; skipped: string[] };

function photoOrVideo(asset: ImagePicker.ImagePickerAsset, most?: VideoLimit): Attachment | string {
  const limit = most ?? CHAT_VIDEO;
  const video = asset.type === 'video';
  const size = asset.fileSize ?? 0;
  // Phones give the length in milliseconds, browsers in seconds (or nothing useful for their own recordings).
  const length = asset.duration && Number.isFinite(asset.duration) ? Math.round(asset.duration * (Platform.OS === 'web' ? 1000 : 1)) : undefined;
  const seconds = length ? Math.round(length / 1000) : undefined;
  if (video && !canEditVideos && seconds !== undefined && seconds > limit.seconds) {
    return `A video is longer than ${limit.seconds} seconds.`;
  }
  if (video && size > (canEditVideos ? PICK_VIDEO_BYTES : limit.bytes)) return `A video is over ${megabytes(canEditVideos ? PICK_VIDEO_BYTES : limit.bytes)}.`;
  return {
    kind: video ? 'video' : 'image',
    uri: asset.uri,
    name: asset.fileName ?? `${video ? 'video' : 'photo'}.${extension(asset.uri, video ? 'mp4' : 'jpg')}`,
    type: asset.mimeType ?? (video ? 'video/mp4' : 'image/jpeg'),
    size,
    seconds,
    durationMs: video ? length : undefined,
    ...(video && most ? { most } : {}),
  };
}

const pickFrom = (types: ('images' | 'videos')[], most?: VideoLimit) => async (room: number): Promise<Picked> => {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: types,
    // Full quality here: the HD switch in the preview screen decides what is actually sent.
    quality: 1,
    allowsMultipleSelection: true,
    selectionLimit: room,
    // Photos stay in the order they were tapped.
    orderedSelection: true,
  });
  const out: Picked = { files: [], skipped: [] };
  if (result.canceled) return out;
  for (const asset of result.assets.slice(0, room)) {
    const item = photoOrVideo(asset, most);
    if (typeof item === 'string') out.skipped.push(item);
    else out.files.push(item);
  }
  return out;
};
/** Photos only. */
export const pickPhotos = pickFrom(['images']);
/** Videos only. */
export const pickVideos = pickFrom(['videos']);

/** Photos and videos together, for a post. */
export const pickForPost = (room: number, most: VideoLimit) => pickFrom(['images', 'videos'], most)(room);

/** One video, for a reel. */
export const pickForReel = (most: VideoLimit) => pickFrom(['videos'], most)(1);

/** The phone's own camera, for a photo or a short video. */
export async function takeWithCamera(_room?: number, most?: VideoLimit): Promise<Picked> {
  const out: Picked = { files: [], skipped: [] };
  if (Platform.OS === 'web') {
    // Computers have no "take a photo" picker, so the website shows its own camera screen.
    const { openWebCamera } = require('@/lib/web-camera') as typeof import('@/lib/web-camera');
    const shot = await openWebCamera();
    if (shot.file) out.files.push(shot.file.kind === 'video' && most ? { ...shot.file, most } : shot.file);
    if (shot.problem) out.skipped.push(shot.problem);
    if (!shot.pickFile) return out;
  }
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    out.skipped.push('Allow the camera in your phone’s settings to take photos here.');
    return out;
  }
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images', 'videos'], quality: 1, videoMaxDuration: most?.seconds ?? LIMITS.videoSeconds });
  if (result.canceled) return out;
  for (const asset of result.assets) {
    const item = photoOrVideo(asset, most);
    if (typeof item === 'string') out.skipped.push(item);
    else out.files.push(item);
  }
  return out;
}

type Library = typeof import('expo-media-library/legacy');
const libraryModule = () => require('expo-media-library/legacy') as Library;
/** True on a phone build that has the photo library part. The website has no gallery grid. */
export const canBrowseGallery = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoMediaLibrary');

export type GalleryAsset = { id: string; uri: string; kind: 'image' | 'video'; seconds: number; name: string; asset: import('expo-media-library/legacy').Asset };

/** A page of the phone's photos and videos, newest first. */
export async function loadGallery(after?: string): Promise<{ items: GalleryAsset[]; next?: string; allowed: boolean }> {
  const Library = libraryModule();
  const permission = await Library.requestPermissionsAsync(false);
  if (!permission.granted) return { items: [], allowed: false };
  const page = await Library.getAssetsAsync({ first: 60, after, mediaType: ['photo', 'video'], sortBy: [[Library.SortBy.creationTime, false]] });
  return {
    allowed: true,
    next: page.hasNextPage ? page.endCursor : undefined,
    items: page.assets.map((asset) => ({
      id: asset.id,
      uri: asset.uri,
      kind: asset.mediaType === 'video' ? 'video' : 'image',
      seconds: Math.round(asset.duration || 0),
      name: asset.filename,
      asset,
    })),
  };
}

/** The newest photo on this phone, for the gallery button. Only if the app may already see the photos: it never asks. */
export async function newestPhoto(): Promise<string | undefined> {
  if (!canBrowseGallery) return undefined;
  try {
    const Library = libraryModule();
    if (!(await Library.getPermissionsAsync(false)).granted) return undefined;
    return (await Library.getAssetsAsync({ first: 1, mediaType: ['photo'], sortBy: [[Library.SortBy.creationTime, false]] })).assets[0]?.uri;
  } catch {
    return undefined;
  }
}

/** Turns chosen gallery items into things that can be sent. Ones that are too long or big are skipped with a reason. */
export async function resolveGallery(chosen: GalleryAsset[]): Promise<Picked> {
  const Library = libraryModule();
  const { File } = require('expo-file-system') as typeof import('expo-file-system');
  const out: Picked = { files: [], skipped: [] };
  for (const item of chosen) {
    try {
      const info = await Library.getAssetInfoAsync(item.asset, { shouldDownloadFromNetwork: true });
      const uri = info.localUri ?? info.uri;
      const size = new File(uri).size ?? 0;
      const video = item.kind === 'video';
      if (video && !canEditVideos && item.seconds > LIMITS.videoSeconds) {
        out.skipped.push(`A video is longer than ${LIMITS.videoSeconds} seconds.`);
        continue;
      }
      if (video && size > (canEditVideos ? PICK_VIDEO_BYTES : LIMITS.videoBytes)) {
        out.skipped.push(`A video is over ${megabytes(canEditVideos ? PICK_VIDEO_BYTES : LIMITS.videoBytes)}.`);
        continue;
      }
      out.files.push({
        kind: item.kind,
        uri,
        name: item.name || `${video ? 'video' : 'photo'}.${extension(uri, video ? 'mov' : 'jpg')}`,
        type: video ? (/\.mp4$/i.test(uri) ? 'video/mp4' : 'video/quicktime') : 'image/jpeg',
        size,
        seconds: video ? item.seconds : undefined,
        durationMs: video && item.seconds ? Math.round(item.seconds * 1000) : undefined,
      });
    } catch {
      out.skipped.push('One item could not be read from your photos.');
    }
  }
  return out;
}

/**
 * Makes a photo ready to send. Always a JPEG (so it opens everywhere, not only on iPhones).
 * HD keeps the full size; otherwise it is shrunk to 1600 px wide and compressed, which is much smaller.
 */
export async function preparePhoto(file: Attachment, hd: boolean): Promise<Attachment> {
  // An older phone build can't resize; the picture goes as it is.
  if (Platform.OS !== 'web' && !requireOptionalNativeModule('ExpoImageManipulator')) return file;
  const Manipulator = require('expo-image-manipulator') as typeof import('expo-image-manipulator');
  // Only shrink pictures that are bigger than 1600 px wide; never blow a small one up.
  const wide = await new Promise<number>((resolve) => Image.getSize(file.uri, (w) => resolve(w), () => resolve(0)));
  const result = await Manipulator.manipulateAsync(file.uri, hd || wide <= 1600 ? [] : [{ resize: { width: 1600 } }], {
    compress: hd ? 0.95 : 0.6,
    format: Manipulator.SaveFormat.JPEG,
  });
  let size = file.size;
  try {
    const response = await fetch(result.uri);
    size = (await response.blob()).size;
  } catch {
    // Keep the old number.
  }
  if (size > LIMITS.imageBytes) throw new Error(`A photo is over ${megabytes(LIMITS.imageBytes)}. Turn HD off to send it smaller.`);
  return { ...file, uri: result.uri, type: 'image/jpeg', name: file.name.replace(/\.[A-Za-z0-9]+$/, '') + '.jpg', size };
}

/** Files from the phone, several at once, up to 20 MB each. */
export async function pickFiles(room: number): Promise<Picked> {
  const DocumentPicker = require('expo-document-picker') as typeof import('expo-document-picker');
  const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: true });
  const out: Picked = { files: [], skipped: [] };
  if (result.canceled) return out;
  for (const asset of result.assets.slice(0, room)) {
    const size = asset.size ?? 0;
    if (size > LIMITS.fileBytes) {
      out.skipped.push(`“${asset.name}” is over ${megabytes(LIMITS.fileBytes)}.`);
      continue;
    }
    out.files.push({ kind: 'file', uri: asset.uri, name: asset.name, type: asset.mimeType ?? 'application/octet-stream', size });
  }
  return out;
}

/** Uploads into the chat's own folder and returns the stored path. */
export async function uploadToChat(
  bucket: 'chat-media' | 'voice',
  conversation: string,
  file: { uri: string; name: string; type: string },
  fallbackExtension: string,
) {
  const body = await (await fetch(file.uri)).arrayBuffer();
  const random = Math.random().toString(36).slice(2, 8);
  const path = `${conversation}/${Date.now()}-${random}.${extension(file.name, fallbackExtension)}`;
  const { error } = await supabase.storage.from(bucket).upload(path, body, { contentType: file.type });
  if (error) throw new Error('Could not upload. Check your connection and try again.');
  return path;
}

const links = new Map<string, { url: string; until: number }>();
const asking = new Map<string, Promise<string | undefined>>();
const savedLink = (key: string) => {
  const found = links.get(key);
  return found && found.until > Date.now() ? found.url : undefined;
};
function signedLink(bucket: 'chat-media' | 'voice', path: string): Promise<string | undefined> {
  const key = `${bucket}/${path}`;
  const saved = savedLink(key);
  if (saved) return Promise.resolve(saved);
  const running = asking.get(key);
  if (running) return running;
  const request = supabase.storage
    .from(bucket)
    .createSignedUrl(path, 3600)
    .then(({ data }) => {
      if (data) links.set(key, { url: data.signedUrl, until: Date.now() + 50 * 60_000 });
      return data?.signedUrl;
    })
    .finally(() => asking.delete(key));
  asking.set(key, request);
  return request;
}

/** A link that works for an hour, for a file in a private bucket. Reused, so scrolling back to a photo shows it at once. */
export function useSignedUrl(bucket: 'chat-media' | 'voice', path: string | null) {
  const key = path ? `${bucket}/${path}` : '';
  const [got, setGot] = useState<{ key: string; url?: string }>(() => ({ key, url: savedLink(key) }));
  useEffect(() => {
    if (!path) return;
    let alive = true;
    signedLink(bucket, path).then(
      (url) => alive && setGot((old) => (old.key === key && old.url === url ? old : { key, url })),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [bucket, path, key]);
  return path && got.key === key ? got.url : undefined;
}

export const sizeText = (bytes: number | null) =>
  !bytes ? '' : bytes >= MB ? `${(bytes / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
