import * as ImagePicker from 'expo-image-picker';

import { rememberLocalPhoto } from '@/lib/avatar-cache';
import { supabase } from '@/lib/supabase';

export type Photo = { uri: string; type: string };

export async function pickPhoto(): Promise<Photo | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 0.5,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  return { uri: asset.uri, type: asset.mimeType ?? 'image/jpeg' };
}

/** Uploads to <user id>/<time> and returns the stored path. */
export async function uploadPhoto(userId: string, photo: Photo, bucket: 'avatars' | 'community-avatars' = 'avatars') {
  const file = await (await fetch(photo.uri)).arrayBuffer();
  const path = `${userId}/${Date.now()}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: photo.type });
  if (error) throw new Error('Could not upload the photo. Use a JPG, PNG or WebP under ' + (bucket === 'avatars' ? '5' : '2') + ' MB.');
  // Show the new photo everywhere straight away, from this device.
  rememberLocalPhoto(bucket, path, photo.uri);
  return path;
}
