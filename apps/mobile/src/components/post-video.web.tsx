import { createElement, useEffect, useRef } from 'react';

import type { PostVideoProps } from './post-video';

/** Website version of a post's video. */
export function PostVideo({ uri, playing, muted, cover, onTime, onReady, onFail, onSilenced, onEnd }: PostVideoProps) {
  const element = useRef<HTMLVideoElement | null>(null);
  const latest = useRef(onSilenced);
  useEffect(() => {
    latest.current = onSilenced;
  });
  useEffect(() => {
    if (element.current) element.current.muted = muted;
  }, [muted]);
  useEffect(() => {
    const video = element.current;
    if (!video) return;
    if (!playing) return video.pause();
    video.play().catch((problem: Error) => {
      // Browsers only allow sound after you have clicked something on the page.
      if (problem.name !== 'NotAllowedError' || video.muted) return;
      video.muted = true;
      latest.current?.();
      video.play().catch(() => undefined);
    });
  }, [playing]);
  return createElement('video', {
    ref: element,
    src: uri,
    playsInline: true,
    loop: !onEnd,
    onEnded: onEnd,
    preload: 'auto',
    onTimeUpdate: () => element.current && onTime(element.current.duration > 0 ? element.current.currentTime / element.current.duration : 0),
    onLoadedData: onReady,
    onError: onFail,
    style: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: cover ? 'cover' : 'contain', pointerEvents: 'none' },
  });
}
