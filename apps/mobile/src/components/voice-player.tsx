import Ionicons from '@expo/vector-icons/Ionicons';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand } from '@/constants/brand';
import { supabase } from '@/lib/supabase';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Play and pause for one voice note. Loaded only where expo-audio exists. */
export function VoicePlayer({ path, seconds, mine }: { path: string; seconds: number | null; mine: boolean }) {
  const player = useRef<AudioPlayer>(null);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const color = mine ? Brand.onSaffron : Brand.accent;

  useEffect(
    () => () => {
      try {
        player.current?.remove();
      } catch {
        // Already gone.
      }
    },
    [],
  );

  async function toggle() {
    if (busy) return;
    if (player.current) {
      if (playing) {
        player.current.pause();
        setPlaying(false);
      } else {
        player.current.play();
      }
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      const { data } = await supabase.storage.from('voice').createSignedUrl(path, 3600);
      if (!data) throw new Error('No link');
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const created = createAudioPlayer({ uri: data.signedUrl });
      created.addListener('playbackStatusUpdate', (status) => {
        setPlaying(status.playing);
        if (status.didJustFinish) {
          created.seekTo(0).catch(() => {});
          setPlaying(false);
        }
      });
      player.current = created;
      created.play();
    } catch {
      setFailed(true);
    }
    setBusy(false);
  }

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={playing ? 'Pause voice note' : 'Play voice note'} onPress={toggle} style={styles.row}>
      <Ionicons name={playing ? 'pause-circle' : 'play-circle'} size={40} color={color} />
      <View style={styles.words}>
        <Text style={[styles.title, { color: mine ? Brand.onSaffron : Brand.text }]}>Voice note</Text>
        <Text style={[styles.sub, { color: mine ? Brand.onSaffron : Brand.silver }]}>
          {failed ? 'Couldn’t play · Tap to retry' : seconds !== null ? clock(seconds) : ''}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 180, minHeight: 44 },
  words: { gap: 2 },
  title: { fontSize: 16, fontWeight: '600' },
  sub: { fontSize: 13 },
});
