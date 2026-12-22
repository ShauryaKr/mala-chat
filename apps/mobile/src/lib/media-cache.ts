import { requireOptionalNativeModule } from 'expo';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Linking, Platform } from 'react-native';

import { supabase } from '@/lib/supabase';

/**
 * Media kept on this phone, per chat. Three ways a chat can treat received media:
 *  - save:   downloaded automatically, and also saved to Photos (iPhone) or Gallery (Android)
 *  - view:   nothing kept; shown from the server each time (the website always works like this)
 *  - manual: blurred with a download button; downloaded when tapped (the default)
 */
export type MediaMode = 'save' | 'view' | 'manual';
export const MEDIA_MODES: { mode: MediaMode; title: string; text: string }[] = [
  { mode: 'save', title: 'Save on device', text: 'Photos and videos you receive here download by themselves and are saved to your gallery.' },
  { mode: 'view', title: 'View media in app only', text: 'Nothing is kept on your phone. Media loads from the internet each time you open it.' },
  { mode: 'manual', title: 'Manual download', text: 'Media stays blurred with a download button. It downloads when you tap it.' },
];

// Older phone builds don't have these native parts yet. Check first so nothing shows a red error.
export const canCache = Platform.OS !== 'web' && !!requireOptionalNativeModule('FileSystem');
export const canSaveToGallery = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoMediaLibrary');

const modeKey = (me: string, chat: string) => `mala-media-mode-${me}-${chat}`;
export function getMode(me: string, chat: string): MediaMode {
  if (!canCache) return 'view';
  try {
    const saved = localStorage.getItem(modeKey(me, chat));
    return saved === 'save' || saved === 'view' || saved === 'manual' ? saved : 'manual';
  } catch {
    return 'manual';
  }
}
export function setMode(me: string, chat: string, mode: MediaMode) {
  try {
    localStorage.setItem(modeKey(me, chat), mode);
  } catch {
    // Not remembered if storage is blocked.
  }
}

// Messages already saved to the gallery once, so deleting the copy later doesn't save it a second time.
const savedKey = (me: string) => `mala-autosaved-${me}`;
const readSaved = (me: string): string[] => {
  try {
    return JSON.parse(localStorage.getItem(savedKey(me)) ?? '[]') as string[];
  } catch {
    return [];
  }
};
export const wasAutoSaved = (me: string, id: string) => readSaved(me).includes(id);
function markAutoSaved(me: string, id: string) {
  try {
    localStorage.setItem(savedKey(me), JSON.stringify([...readSaved(me).slice(-2000), id]));
  } catch {
    // Fine: worst case it is saved again.
  }
}

type Fs = typeof import('expo-file-system');
const fs = () => require('expo-file-system') as Fs;
const extension = (path: string) => /\.([A-Za-z0-9]{1,8})$/.exec(path)?.[1]?.toLowerCase() ?? 'bin';
const folder = (chat: string) => {
  const { Directory, Paths } = fs();
  return new Directory(Paths.document, 'chat-media', chat);
};
const fileFor = (chat: string, id: string, path: string) => new (fs().File)(folder(chat), `${id}.${extension(path)}`);

/** Where on the phone this message's media is kept, if it has been downloaded. */
export function cachedUri(chat: string, id: string, path: string | null): string | undefined {
  if (!canCache || !path) return undefined;
  try {
    const file = fileFor(chat, id, path);
    return file.exists ? file.uri : undefined;
  } catch {
    return undefined;
  }
}
export function cachedBytes(chat: string, id: string, path: string | null): number {
  if (!canCache || !path) return 0;
  try {
    const file = fileFor(chat, id, path);
    return file.exists ? file.size : 0;
  } catch {
    return 0;
  }
}

// Screens listen to this so a bubble goes back to "tap to download" the moment its copy is removed.
let version = 0;
const listeners = new Set<() => void>();
const bump = () => {
  version++;
  listeners.forEach((listener) => listener());
};
export const useCacheVersion = () =>
  useSyncExternalStore(
    (callback) => {
      listeners.add(callback);
      return () => listeners.delete(callback);
    },
    () => version,
    () => 0,
  );

export async function downloadMedia(chat: string, id: string, path: string): Promise<string> {
  const existing = cachedUri(chat, id, path);
  if (existing) return existing;
  const { data, error } = await supabase.storage.from('chat-media').createSignedUrl(path, 600);
  if (error || !data) throw new Error('Couldn’t download. Check your internet.');
  folder(chat).create({ intermediates: true, idempotent: true });
  const file = await fs().File.downloadFileAsync(data.signedUrl, fileFor(chat, id, path));
  bump();
  return file.uri;
}

export function removeDownloaded(chat: string, id: string, path: string | null) {
  if (!canCache || !path) return;
  try {
    const file = fileFor(chat, id, path);
    if (file.exists) file.delete();
  } catch {
    // Already gone.
  }
  bump();
}

/** Saves a downloaded photo or video into Photos (iPhone) or Gallery (Android). */
export async function saveToGallery(uri: string): Promise<'saved' | 'denied' | 'unavailable'> {
  if (!canSaveToGallery) return 'unavailable';
  try {
    const Library = require('expo-media-library/legacy') as typeof import('expo-media-library/legacy');
    const permission = await Library.requestPermissionsAsync(true);
    if (!permission.granted) return 'denied';
    await Library.saveToLibraryAsync(uri);
    return 'saved';
  } catch {
    return 'unavailable';
  }
}

/** What to show or play for a photo or video: the copy on this phone, or a one-hour link from the server. */
export async function sourceFor(chat: string, id: string, path: string): Promise<string | undefined> {
  const local = cachedUri(chat, id, path);
  if (local) return local;
  const { data } = await supabase.storage.from('chat-media').createSignedUrl(path, 3600);
  return data?.signedUrl;
}

const canShare = Platform.OS !== 'web' && canCache && !!requireOptionalNativeModule('ExpoSharing');

/**
 * Opens a document. On a phone it is downloaded (or taken from the copy already on the phone) and handed to the
 * phone's own "Open in…" sheet. On the website it opens in a new tab. Returns a message if it could not be opened.
 */
export async function fetchDocument(chat: string, id: string, path: string, name: string): Promise<{ uri?: string; problem?: string }> {
  try {
    let uri = cachedUri(chat, id, path);
    if (!uri) {
      const { data, error } = await supabase.storage.from('chat-media').createSignedUrl(path, 600);
      if (error || !data) return { problem: 'Couldn’t open. Check your internet.' };
      const { Directory, File, Paths } = fs();
      const folderForOpen = new Directory(Paths.cache, 'open');
      folderForOpen.create({ intermediates: true, idempotent: true });
      const safe = name.replace(/[^\w.\- ]/g, '_') || `file.${extension(path)}`;
      const target = new File(folderForOpen, `${id}-${safe}`);
      if (target.exists) target.delete();
      uri = (await File.downloadFileAsync(data.signedUrl, target)).uri;
    }
    return { uri };
  } catch {
    return { problem: 'Couldn’t open this file.' };
  }
}

/** Hands a file on the phone to the "Open in…" sheet. */
export async function shareFile(uri: string, name: string): Promise<string | undefined> {
  try {
    const Sharing = require('expo-sharing') as typeof import('expo-sharing');
    await Sharing.shareAsync(uri, { dialogTitle: name });
    return undefined;
  } catch {
    return 'Couldn’t open this file.';
  }
}

export async function openDocument(chat: string, id: string, path: string, name: string): Promise<string | undefined> {
  if (!canShare) {
    try {
      const { data } = await supabase.storage.from('chat-media').createSignedUrl(path, 600);
      if (!data) return 'Couldn’t open. Check your internet.';
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
      else Linking.openURL(data.signedUrl);
      return undefined;
    } catch {
      return 'Couldn’t open this file.';
    }
  }
  const got = await fetchDocument(chat, id, path, name);
  if (!got.uri) return got.problem;
  return shareFile(got.uri, name);
}

/** The website can't keep files, so it offers a normal browser download instead. */
export async function downloadInBrowser(path: string, name: string) {
  const { data } = await supabase.storage.from('chat-media').createSignedUrl(path, 120, { download: name });
  if (data && typeof window !== 'undefined') window.location.href = data.signedUrl;
}

/** State of one message's media on this phone, and what to do about it. */
export function useChatMedia(args: { chat: string; id: string; path: string | null; kind: 'image' | 'video' | 'file'; mode: MediaMode; me: string }) {
  const { chat, id, path, kind, mode, me } = args;
  const tick = useCacheVersion();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const uri = tick >= 0 ? cachedUri(chat, id, path) : undefined;

  const download = useCallback(async () => {
    if (!path) return;
    setBusy(true);
    setError('');
    try {
      const saved = await downloadMedia(chat, id, path);
      if (mode === 'save' && kind !== 'file' && !wasAutoSaved(me, id)) {
        await saveToGallery(saved);
      }
      markAutoSaved(me, id);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Couldn’t download.');
    }
    setBusy(false);
  }, [chat, id, path, mode, kind, me]);

  // "Save on device": new media downloads by itself, once.
  useEffect(() => {
    if (mode === 'save' && canCache && path && !uri && !busy && !error && !wasAutoSaved(me, id)) download();
  }, [mode, path, uri, busy, error, me, id, download]);

  const managed = canCache && mode !== 'view';
  const autoPending = mode === 'save' && !error && !wasAutoSaved(me, id);
  return { uri, busy: busy || (!uri && autoPending && managed), error, download, hidden: managed && !uri && !autoPending };
}
