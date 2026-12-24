import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

/**
 * The video inside the preview screen, played right there: only the chosen part (from `start` to `end`), with the sound
 * following the mute button. `seek` jumps to a moment (used while dragging the trim handles). Kept in its own file so
 * old app builds without expo-video never load it.
 */
export function PreviewVideo({ uri, start, end, muted, playing, seek, cover, onTime, onEnded, onReady }: {
  uri: string;
  /** Fills the frame and cuts the edges, instead of showing all of it. */
  cover?: boolean;
  /** The chosen part, in milliseconds. */
  start: number;
  end: number;
  muted: boolean;
  playing: boolean;
  /** Jump to this moment (milliseconds). `n` changes with every request so the same time can be asked twice. */
  seek: { ms: number; n: number } | null;
  onTime: (ms: number) => void;
  onEnded: () => void;
  onReady: () => void;
}) {
  const player = useVideoPlayer(uri, (created) => {
    created.loop = false;
    created.timeUpdateEventInterval = 0.05;
  });
  const live = useRef({ start, end, playing, onTime, onEnded });
  live.current = { start, end, playing, onTime, onEnded };
  const [ready, setReady] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);

  useEffect(() => {
    const time = player.addListener('timeUpdate', ({ currentTime }) => {
      const ms = currentTime * 1000;
      const { end: stop, start: begin, playing: on, onTime: tell, onEnded: done } = live.current;
      tell(ms);
      // At the end of the chosen part: stop and go back to its beginning.
      if (on && ms >= stop - 30) {
        player.pause();
        player.currentTime = begin / 1000;
        tell(begin);
        done();
      }
    });
    const status = player.addListener('statusChange', ({ status: now }) => {
      if (now === 'readyToPlay') {
        // Show the picture at the start of the chosen part.
        if (!started.current) {
          started.current = true;
          if (live.current.start > 0) player.currentTime = live.current.start / 1000;
          live.current.onTime(live.current.start);
        }
        setReady(true);
        onReady();
      }
    });
    return () => {
      time.remove();
      status.remove();
    };
  }, [player, onReady]);

  useEffect(() => {
    if (playing) {
      const at = player.currentTime * 1000;
      if (at < start - 100 || at >= end - 100) player.currentTime = start / 1000;
      player.play();
    } else {
      player.pause();
    }
    // Only a play/pause change should start or stop it; range changes while paused just move the handles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, player]);

  useEffect(() => {
    if (!seek) return;
    player.currentTime = seek.ms / 1000;
    live.current.onTime(seek.ms);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seek?.n]);

  return (
    <View style={[StyleSheet.absoluteFill, !ready && styles.hidden]} pointerEvents="none">
      <VideoView player={player} nativeControls={false} contentFit={cover ? 'cover' : 'contain'} style={StyleSheet.absoluteFill} />
    </View>
  );
}

const styles = StyleSheet.create({ hidden: { opacity: 0 } });
