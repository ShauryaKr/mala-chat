import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErrorText } from '@/components/form';
import { GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { Page, pageScroll } from '@/components/page';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

const MESSAGE_TONES = ['Default', 'Chime', 'Bell', 'Pop', 'Ripple', 'Silent'];
const CALL_TONES = ['Default', 'Classic', 'Gentle', 'Beacon'];
const toneKey = (me: string, chat: string, kind: 'message' | 'call') => `mala-tone-${kind}-${me}-${chat}`;
const read = (key: string, fallback: string) => {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
};

/** Mute this chat, and pick its message tone and call tone. */
export default function ChatSounds() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useSession();
  const me = profile!.id;
  const [muted, setMuted] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [message, setMessage] = useState(() => read(toneKey(me, id, 'message'), 'Default'));
  const [call, setCall] = useState(() => read(toneKey(me, id, 'call'), 'Default'));
  const [error, setError] = useState('');

  useFocusEffect(
    useCallback(() => {
      supabase.rpc('chat_list').then(({ data }) => {
        const mine = (data as { conversation_id: string; muted: boolean }[] | null)?.find((c) => c.conversation_id === id);
        if (mine) setMuted(mine.muted);
      });
    }, [id]),
  );

  async function mute(hours: number | null) {
    setSheet(false);
    const { error: failed } = await supabase.rpc('mute_chat', { p_conversation: id, p_hours: hours });
    if (failed) return setError('Couldn’t mute. Try again.');
    setMuted(true);
  }
  async function unmute() {
    const { error: failed } = await supabase.rpc('unmute_chat', { p_conversation: id });
    if (failed) return setError('Couldn’t unmute. Try again.');
    setMuted(false);
  }
  const choose = (kind: 'message' | 'call', tone: string) => {
    try {
      localStorage.setItem(toneKey(me, id, kind), tone);
    } catch {
      // Not saved if storage is blocked; the choice still shows until you leave.
    }
    (kind === 'message' ? setMessage : setCall)(tone);
  };

  const list = (kind: 'message' | 'call', tones: string[], current: string) =>
    tones.map((tone, index) => (
      <Pressable key={tone} accessibilityRole="radio" accessibilityState={{ checked: current === tone }} accessibilityLabel={`${kind === 'message' ? 'Message' : 'Call'} tone ${tone}`} style={[styles.row, index < tones.length - 1 && styles.line]} onPress={() => choose(kind, tone)}>
        <Text style={styles.label}>{tone}</Text>
        {current === tone ? <Ionicons name="checkmark" size={22} color={Brand.accent} /> : null}
      </Pressable>
    ));

  return (
    <Page title="Notifications" back>
      <ScrollView style={pageScroll.list} contentContainerStyle={[styles.content, pageScroll.sheet]}>
        <ErrorText message={error} />
        <View style={styles.card}>
          <Pressable accessibilityRole="button" accessibilityLabel={muted ? 'Unmute' : 'Mute'} style={styles.row} onPress={() => (muted ? unmute() : setSheet(true))}>
            <Ionicons name={muted ? 'notifications-outline' : 'notifications-off-outline'} size={24} color={Brand.text} />
            <Text style={[styles.label, styles.flex]}>{muted ? 'Muted. Tap to unmute' : 'Mute notifications'}</Text>
          </Pressable>
        </View>
        <Text style={styles.heading} accessibilityRole="header">Message tone</Text>
        <View style={styles.card}>{list('message', MESSAGE_TONES, message)}</View>
        <Text style={styles.heading} accessibilityRole="header">Call tone</Text>
        <View style={styles.card}>{list('call', CALL_TONES, call)}</View>
        <Text style={styles.hint}>Your choices are saved for this chat. The sounds start playing when notifications are switched on for the app.</Text>
      </ScrollView>
      <GlassModal visible={sheet} onClose={() => setSheet(false)}>
        <GlassPanel>
          <GlassItem icon="time-outline" label="For 8 hours" onPress={() => mute(8)} />
          <GlassItem icon="time-outline" label="For 1 week" onPress={() => mute(168)} />
          <GlassItem icon="notifications-off-outline" label="Always" onPress={() => mute(null)} />
          <GlassItem icon="close-outline" label="Cancel" onPress={() => setSheet(false)} />
        </GlassPanel>
      </GlassModal>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { gap: 12, paddingTop: 8, paddingBottom: 48 },
  flex: { flex: 1 },
  card: { backgroundColor: Brand.surface, borderRadius: 18, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, minHeight: 52, paddingVertical: 8 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Brand.raised },
  label: { color: Brand.text, fontSize: 16 },
  heading: { color: Brand.text, fontSize: 17, fontWeight: '700', paddingHorizontal: 4, marginTop: 8 },
  hint: { color: Brand.gray, fontSize: 13, paddingHorizontal: 4 },
}));
