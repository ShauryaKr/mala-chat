import { requireOptionalNativeModule } from 'expo';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

// Older phone builds don't have the thumbnail part, and the website can't make one.
const canMakePoster = Platform.OS !== 'web' && !!requireOptionalNativeModule('ExpoVideoThumbnails');
const made = new Map<string, string>();

/** A still picture from a video (about half a second in), to show instead of a blank tile. `key` stays the same for the same video. */
export function useVideoPoster(key: string, uri: string | undefined | null): string | undefined {
  const [poster, setPoster] = useState<string | undefined>(made.get(key));
  useEffect(() => {
    if (!canMakePoster || !uri || made.has(key)) return;
    let alive = true;
    (async () => {
      try {
        const Thumbnails = require('expo-video-thumbnails') as typeof import('expo-video-thumbnails');
        const result = await Thumbnails.getThumbnailAsync(uri, { time: 500, quality: 0.6 });
        made.set(key, result.uri);
        if (alive) setPoster(result.uri);
      } catch {
        // No picture: the tile keeps its plain look.
      }
    })();
    return () => {
      alive = false;
    };
  }, [key, uri]);
  return poster ?? made.get(key);
}
