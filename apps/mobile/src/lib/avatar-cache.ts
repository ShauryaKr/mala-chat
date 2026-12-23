import { Image } from 'expo-image';
import { Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

/**
 * Profile photos, kept on this phone or browser so they show at once.
 *  - The picture itself is stored by the phone's image cache under the photo's file name (not under the temporary link).
 *  - The temporary link is remembered for a day (and kept across a refresh on the website), so the app doesn't ask for a new one each time.
 *  - A photo you just chose is shown straight from your own phone, before it has even finished uploading.
 */
export type AvatarBucket = 'avatars' | 'community-avatars' | 'group-avatars';
type Entry = { url: string; exp: number };

const DAY = 24 * 60 * 60 * 1000;
const REFRESH_BEFORE = 6 * 60 * 60 * 1000;
const STORE = 'mala-avatar-links';
const MAX_SAVED = 200;

export const cacheKeyFor = (bucket: AvatarBucket, path: string) => `${bucket}/${path}`;

const links = new Map<string, Entry>();
const local = new Map<string, string>();
const waiting = new Map<string, Promise<Entry | undefined>>();
const listeners = new Set<() => void>();
let loaded = false;

function load() {
  if (loaded) return;
  loaded = true;
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, Entry>;
    const now = Date.now();
    for (const [key, entry] of Object.entries(saved)) if (entry && typeof entry.url === 'string' && entry.exp > now) links.set(key, entry);
  } catch {
    // Nothing saved, or storage is blocked: links are only kept while the app is open.
  }
}

function persist() {
  if (Platform.OS !== 'web') return;
  try {
    const newest = [...links.entries()].sort((a, b) => b[1].exp - a[1].exp).slice(0, MAX_SAVED);
    localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(newest)));
  } catch {
    // Not kept across a refresh.
  }
}

const tell = () => listeners.forEach((listener) => listener());
export function subscribeAvatars(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** What can be shown right now without asking the server: a photo just chosen on this device, or a still-fresh link. */
export function knownAvatar(bucket: AvatarBucket, path: string): { uri: string; fresh: boolean; local: boolean } | undefined {
  load();
  const key = cacheKeyFor(bucket, path);
  const mine = local.get(key);
  if (mine) return { uri: mine, fresh: true, local: true };
  const entry = links.get(key);
  if (!entry) return undefined;
  return { uri: entry.url, fresh: entry.exp - Date.now() > REFRESH_BEFORE, local: false };
}

/** Gets a link for the photo (one request at a time per photo, even if many places ask at once). */
export function freshLink(bucket: AvatarBucket, path: string): Promise<Entry | undefined> {
  const key = cacheKeyFor(bucket, path);
  const running = waiting.get(key);
  if (running) return running;
  const request = (async () => {
    const { data } = await supabase.storage.from(bucket).createSignedUrl(path, DAY / 1000);
    if (!data) return undefined;
    const entry = { url: data.signedUrl, exp: Date.now() + DAY - 60_000 };
    load();
    links.set(key, entry);
    persist();
    tell();
    return entry;
  })().finally(() => waiting.delete(key));
  waiting.set(key, request);
  return request;
}

/** The photo as the phone's image cache already has it (a file on the phone), if it was ever shown here. */
export async function cachedFile(bucket: AvatarBucket, path: string): Promise<string | undefined> {
  if (Platform.OS === 'web') return undefined;
  try {
    const found = await Image.getCachePathAsync(cacheKeyFor(bucket, path));
    return found ? (found.startsWith('file://') ? found : `file://${found}`) : undefined;
  } catch {
    return undefined;
  }
}

/** A photo the person just chose: shown everywhere straight away from this device. */
export function rememberLocalPhoto(bucket: AvatarBucket, path: string, uri: string) {
  local.set(cacheKeyFor(bucket, path), uri);
  tell();
}
