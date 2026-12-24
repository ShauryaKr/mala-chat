import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';

export type PostVideoProps = {
  uri: string;
  playing: boolean;
  muted: boolean;
  /** Fills its box, cutting off the edges, instead of showing all of it. */
  cover?: boolean;
  /** How far it is, from 0 to 1. */
  onTime: (share: number) => void;
  onReady: () => void;
  onFail: () => void;
  /** Website only: the browser refused to start with sound, so it plays without. */
  onSilenced?: () => void;
  /** Plays once and tells when it is over, instead of playing over and over. */
  onEnd?: () => void;
};

/** A post's video: plays over and over, all of it visible. In its own file so old app builds without expo-video never load it. */
export function PostVideo({ uri, playing, muted, cover, onTime, onReady, onFail, onEnd }: PostVideoProps) {
  const player = useVideoPlayer({ uri, useCaching: true }, (created) => {
    created.loop = !onEnd;
    created.timeUpdateEventInterval = 0.25;
  });
  const latest = useRef({ onTime, onReady, onFail, onEnd });
  useEffect(() => {
    latest.current = { onTime, onReady, onFail, onEnd };
  });
  useEffect(() => {
    player.muted = muted;
  }, [player, muted]);
  useEffect(() => {
    if (playing) player.play();
    else player.pause();
  }, [player, playing]);
  useEffect(() => {
    const time = player.addListener('timeUpdate', ({ currentTime }) => latest.current.onTime(player.duration > 0 ? currentTime / player.duration : 0));
    const status = player.addListener('statusChange', ({ status: now }) => {
      if (now === 'readyToPlay') latest.current.onReady();
      if (now === 'error') latest.current.onFail();
    });
    const end = player.addListener('playToEnd', () => latest.current.onEnd?.());
    return () => {
      end.remove();
      time.remove();
      status.remove();
    };
  }, [player]);
  return <VideoView player={player} nativeControls={false} contentFit={cover ? 'cover' : 'contain'} style={StyleSheet.absoluteFill} pointerEvents="none" />;
}
