import { createElement, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

/**
 * Website version of the preview video: a plain browser video that fills the screen, plays only the chosen part
 * (`start` to `end`), follows the mute button and jumps when `seek` changes.
 */
export function PreviewVideo({ uri, start, end, muted, playing, seek, cover, onTime, onEnded, onReady }: {
  uri: string;
  /** Fills the frame and cuts the edges, instead of showing all of it. */
  cover?: boolean;
  start: number;
  end: number;
  muted: boolean;
  playing: boolean;
  seek: { ms: number; n: number } | null;
  onTime: (ms: number) => void;
  onEnded: () => void;
  onReady: () => void;
}) {
  const element = useRef<HTMLVideoElement | null>(null);
  const live = useRef({ start, end, playing, onTime, onEnded });
  live.current = { start, end, playing, onTime, onEnded };
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (element.current) element.current.muted = muted;
  }, [muted]);

  // Report the position often while playing, and stop at the end of the chosen part.
  useEffect(() => {
    if (!playing) return;
    const video = element.current;
    if (!video) return;
    const at = video.currentTime * 1000;
    if (at < start - 100 || at >= end - 100) video.currentTime = start / 1000;
    video.play().catch(() => live.current.onEnded());
    let frame = 0;
    const tick = () => {
      const ms = video.currentTime * 1000;
      live.current.onTime(ms);
      if (ms >= live.current.end - 30 || video.ended) {
        video.pause();
        video.currentTime = live.current.start / 1000;
        live.current.onTime(live.current.start);
        live.current.onEnded();
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      video.pause();
    };
    // Only a play/pause change should start or stop it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  useEffect(() => {
    if (!seek || !element.current) return;
    element.current.currentTime = seek.ms / 1000;
    live.current.onTime(seek.ms);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seek?.n]);

  return (
    <View style={[StyleSheet.absoluteFill, !ready && styles.hidden]} pointerEvents="none">
      {createElement('video', {
        ref: element,
        src: uri,
        playsInline: true,
        preload: 'auto',
        muted,
        onLoadedData: () => {
          const video = element.current;
          if (video && live.current.start > 0) video.currentTime = live.current.start / 1000;
          live.current.onTime(live.current.start);
          setReady(true);
          onReady();
        },
        style: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: cover ? 'cover' : 'contain', backgroundColor: '#000' },
      })}
    </View>
  );
}

const styles = StyleSheet.create({ hidden: { opacity: 0 } });
