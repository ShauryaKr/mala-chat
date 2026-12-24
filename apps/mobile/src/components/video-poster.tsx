import { requireOptionalNativeModule } from 'expo';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

// Older phone builds don't have the thumbnail part. The website makes the picture itself from the video.
const canMakePoster = Platform.OS === 'web' || !!requireOptionalNativeModule('ExpoVideoThumbnails');

/** Website: draws one frame of the video onto a canvas. */
function webFrame(uri: string, ms?: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    const fail = () => reject(new Error('no frame'));
    video.onerror = fail;
    video.onloadeddata = () => {
      // Some recordings have no length in the file, so a seek far past the start makes the browser work it out.
      video.currentTime = ms !== undefined ? ms / 1000 : Math.min(0.5, Number.isFinite(video.duration) ? video.duration / 2 : 0.5);
    };
    video.onseeked = () => {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 360;
      canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.7));
    };
    video.src = uri;
  });
}
const made = new Map<string, string>();

/** A still from a video, as a picture file: from about half a second in, or from the moment `ms`. */
export async function makePoster(uri: string, ms?: number): Promise<string> {
  if (!canMakePoster) throw new Error('Update the app to post videos.');
  if (Platform.OS === 'web') return webFrame(uri, ms);
  const Thumbnails = require('expo-video-thumbnails') as typeof import('expo-video-thumbnails');
  return (await Thumbnails.getThumbnailAsync(uri, { time: ms ?? 500, quality: 0.8 })).uri;
}

/** A still picture from a video (about half a second in), to show instead of a blank tile. `key` stays the same for the same video. */
export function useVideoPoster(key: string, uri: string | undefined | null): string | undefined {
  const [poster, setPoster] = useState<string | undefined>(made.get(key));
  useEffect(() => {
    if (!canMakePoster || !uri || made.has(key)) return;
    let alive = true;
    (async () => {
      try {
        const picture = await makePoster(uri);
        made.set(key, picture);
        if (alive) setPoster(picture);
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
