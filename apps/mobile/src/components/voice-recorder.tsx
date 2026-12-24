import Ionicons from '@expo/vector-icons/Ionicons';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { LIMITS } from '@/lib/media';

type Props = {
  onSend: (recording: { uri: string; seconds: number }) => void;
  onCancel: () => void;
  onError: (message: string) => void;
};

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** Records right away. Shown in place of the message bar. Loaded only where expo-audio exists. */
export function VoiceRecorder({ onSend, onCancel, onError }: Props) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [seconds, setSeconds] = useState(0);
  const startedAt = useRef(0);
  const finished = useRef(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const permission = await AudioModule.requestRecordingPermissionsAsync();
        if (!permission.granted) {
          onError('Allow the microphone to send voice notes.');
          return onCancel();
        }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        if (!alive) return;
        recorder.record();
        startedAt.current = Date.now();
      } catch {
        onError('Could not start recording.');
        onCancel();
      }
    })();
    return () => {
      alive = false;
      // Playing sound afterwards (voice notes, ringing) needs recording mode off.
      setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function finish(send: boolean) {
    if (finished.current) return;
    finished.current = true;
    const length = startedAt.current ? Math.round((Date.now() - startedAt.current) / 1000) : 0;
    try {
      if (recorder.isRecording) await recorder.stop();
    } catch {
      // Already stopped.
    }
    const uri = recorder.uri;
    if (!send || !uri || length < 1) return onCancel();
    onSend({ uri, seconds: Math.min(length, LIMITS.voiceSeconds) });
  }

  useEffect(() => {
    const tick = setInterval(() => {
      if (!startedAt.current) return;
      const now = Math.floor((Date.now() - startedAt.current) / 1000);
      setSeconds(now);
      if (now >= LIMITS.voiceSeconds) finish(true);
    }, 250);
    return () => clearInterval(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={styles.bar}>
      <Pressable accessibilityRole="button" accessibilityLabel="Cancel recording" onPress={() => finish(false)} style={styles.round}>
        <Ionicons name="trash-outline" size={22} color={Brand.danger} />
      </Pressable>
      <View style={styles.middle}>
        <View style={styles.dot} />
        <Text style={styles.time}>{clock(seconds)}</Text>
        <Text style={styles.hint}>Recording</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Send voice note" onPress={() => finish(true)} style={[styles.round, styles.send]}>
        <Ionicons name="arrow-up" size={22} color={Brand.onSaffron} />
      </Pressable>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.bubble },
  send: { backgroundColor: Brand.saffron },
  middle: { flex: 1, minHeight: 48, borderRadius: 24, backgroundColor: Brand.bubble, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: Brand.danger },
  time: { color: Brand.text, fontSize: 16, fontWeight: '600' },
  hint: { color: Brand.gray, fontSize: 14 },
}));
