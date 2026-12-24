import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Avatar, GroupFace } from '@/components/avatar';
import { Button, ErrorText } from '@/components/form';
import { GlassModal, GlassPanel } from '@/components/glass';
import { Pressable } from '@/components/pressable';
import { Brand, ink, themed } from '@/constants/brand';
import { supabase } from '@/lib/supabase';

type Chat = { conversation_id: string; name: string; avatar_path: string | null; kind: string };
const MOST = 5;

/** Choose up to 5 chats to send something to. `send` gives back the chats it didn't work for; they stay chosen. */
export function ChatPicker({ visible, extra, note, send, onClose, onDone }: {
  visible: boolean;
  /** Something next to the title. */
  extra?: ReactNode;
  /** A line above the button. */
  note?: string;
  send: (chats: string[]) => Promise<string[]>;
  onClose: () => void;
  onDone: (words: string) => void;
}) {
  const [chats, setChats] = useState<Chat[]>();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setChosen([]);
    setSearch('');
    setError('');
    supabase.rpc('chat_list').then(({ data, error: failed }) => {
      if (!alive) return;
      if (failed) setError('Couldn’t load your chats. Check your internet.');
      setChats((data as Chat[] | null) ?? []);
    });
    return () => {
      alive = false;
    };
  }, [visible]);

  const toggle = (id: string) => {
    if (!chosen.includes(id) && chosen.length >= MOST) return setError(`You can send to ${MOST} chats at a time.`);
    setError('');
    setChosen(chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id]);
  };
  const go = async () => {
    setBusy(true);
    setError('');
    let failed: string[];
    try {
      failed = await send(chosen);
    } catch (problem) {
      setBusy(false);
      return setError((problem as Error).message);
    }
    setBusy(false);
    if (failed.length) {
      // Only the ones that didn't work stay chosen, so trying again doesn't send twice.
      setChosen(failed);
      return setError(failed.length === chosen.length ? 'You can’t send to those chats right now.' : `Couldn’t send to ${failed.length} of ${chosen.length} chats.`);
    }
    onDone(chosen.length === 1 ? 'Sent.' : `Sent to ${chosen.length} chats.`);
  };
  const shown = (chats ?? []).filter((chat) => chat.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <GlassModal visible={visible} onClose={() => (busy ? undefined : onClose())}>
      <GlassPanel>
        <View style={styles.head}>
          <Text style={styles.title} accessibilityRole="header">Send to</Text>
          {extra}
        </View>
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={Brand.gray} />
          <TextInput value={search} onChangeText={setSearch} placeholder="Search" placeholderTextColor={Brand.gray} accessibilityLabel="Search chats" testID="pill-input" autoCorrect={false} style={styles.input} />
        </View>
        <ScrollView keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" style={styles.list}>
          {!chats ? <Text style={styles.note}>Loading…</Text> : null}
          {chats && !chats.length && !error ? <Text style={styles.note}>You have no chats yet.</Text> : null}
          {chats?.length && !shown.length ? <Text style={styles.note}>No chat with that name.</Text> : null}
          {shown.map((chat) => {
            const on = chosen.includes(chat.conversation_id);
            return (
              <Pressable key={chat.conversation_id} accessibilityRole="checkbox" accessibilityLabel={chat.name} accessibilityState={{ checked: on }} style={styles.row} onPress={() => toggle(chat.conversation_id)}>
                {chat.kind === 'group' ? <GroupFace path={chat.avatar_path} name={chat.name} size={40} /> : <Avatar path={chat.avatar_path} name={chat.name} size={40} />}
                <Text style={styles.name} numberOfLines={1}>{chat.name}</Text>
                <View style={[styles.tick, on && styles.tickOn]}>{on ? <Ionicons name="checkmark" size={16} color={Brand.onSaffron} /> : null}</View>
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={styles.foot}>
          <ErrorText message={error} />
          {note ? <Text style={styles.small}>{note}</Text> : null}
          <Button label={chosen.length > 1 ? `Send to ${chosen.length} chats` : 'Send'} onPress={() => void go()} busy={busy} disabled={!chosen.length} />
        </View>
      </GlassPanel>
    </GlassModal>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingRight: 12, paddingTop: 10, minHeight: 54 },
  title: { color: Brand.text, fontSize: 18, fontWeight: '700' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 4, marginBottom: 6, paddingHorizontal: 14, minHeight: 44, borderRadius: 14, backgroundColor: ink(0.08) },
  input: { flex: 1, color: Brand.text, fontSize: 16, minHeight: 44 },
  list: { height: 300, flexGrow: 0, flexShrink: 1 },
  note: { color: Brand.silver, fontSize: 14, paddingHorizontal: 20, paddingVertical: 12 },
  small: { color: Brand.silver, fontSize: 13, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 20 },
  name: { flex: 1, color: Brand.text, fontSize: 16, fontWeight: '600' },
  tick: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: ink(0.4), alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: Brand.saffron, borderColor: Brand.saffron },
  foot: { padding: 16, gap: 8 },
}));
