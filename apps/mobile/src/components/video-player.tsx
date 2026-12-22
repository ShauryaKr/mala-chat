import { useVideoPlayer, VideoView } from 'expo-video';
import { StyleSheet } from 'react-native';

/** Plays a video full screen on a phone. Kept in its own file so old app builds without expo-video never load it. */
export function VideoPlayer({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (created) => {
    created.play();
  });
  return <VideoView player={player} style={styles.video} nativeControls contentFit="contain" />;
}

const styles = StyleSheet.create({ video: { flex: 1, width: '100%' } });
