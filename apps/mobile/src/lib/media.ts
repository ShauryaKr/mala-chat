import { requireOptionalNativeModule } from 'expo';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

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

export type Attachment = {
  kind: 'image' | 'video' | 'file';
  uri: string;
  name: string;
  type: string;
  size: number;
  seconds?: number;
};

// Phone apps built before these were added don't have the native part. Check first,
// because loading a missing native module shows a red error in the dev app.
const native = (name: string) => Platform.OS === 'web' || !!requireOptionalNativeModule(name);
export const canPickFiles = native('ExpoDocumentPicker');
export const canRecord = native('ExpoAudio');

const megabytes = (bytes: number) => `${Math.round(bytes / MB)} MB`;
const extension = (name: string, fallback: string) => {
  const found = /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1]?.toLowerCase();
  return found ?? fallback;
};

/** A photo or a short video from the gallery. Throws a readable message if it is too big. */
export async function pickPhotoOrVideo(): Promise<Attachment | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'],
    quality: 0.6,
    allowsMultipleSelection: false,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  const video = asset.type === 'video';
  const size = asset.fileSize ?? 0;
  const seconds = asset.duration ? Math.round(asset.duration / 1000) : undefined;
  if (video && seconds !== undefined && seconds > LIMITS.videoSeconds) {
    throw new Error(`Videos can be up to ${LIMITS.videoSeconds} seconds.`);
  }
  const max = video ? LIMITS.videoBytes : LIMITS.imageBytes;
  if (size > max) throw new Error(`That ${video ? 'video' : 'photo'} is over ${megabytes(max)}.`);
  const type = asset.mimeType ?? (video ? 'video/mp4' : 'image/jpeg');
  return {
    kind: video ? 'video' : 'image',
    uri: asset.uri,
    name: asset.fileName ?? `${video ? 'video' : 'photo'}.${extension(asset.uri, video ? 'mp4' : 'jpg')}`,
    type,
    size,
    seconds,
  };
}

/** Any file from the phone, up to 20 MB. */
export async function pickFile(): Promise<Attachment | null> {
  const DocumentPicker = require('expo-document-picker') as typeof import('expo-document-picker');
  const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
  if (result.canceled) return null;
  const asset = result.assets[0];
  const size = asset.size ?? 0;
  if (size > LIMITS.fileBytes) throw new Error(`That file is over ${megabytes(LIMITS.fileBytes)}.`);
  return { kind: 'file', uri: asset.uri, name: asset.name, type: asset.mimeType ?? 'application/octet-stream', size };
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

/** A link that works for an hour, for a file in a private bucket. */
export function useSignedUrl(bucket: 'chat-media' | 'voice', path: string | null) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!path) return;
    let alive = true;
    supabase.storage
      .from(bucket)
      .createSignedUrl(path, 3600)
      .then(({ data }) => {
        if (alive) setUrl(data?.signedUrl);
      });
    return () => {
      alive = false;
    };
  }, [bucket, path]);
  return url;
}

export const sizeText = (bytes: number | null) =>
  !bytes ? '' : bytes >= MB ? `${(bytes / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
