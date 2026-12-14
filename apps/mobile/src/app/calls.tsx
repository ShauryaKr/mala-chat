import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText } from '@/components/form';
import { Page } from '@/components/page';
import { TabBar } from '@/components/tab-bar';
import { Brand } from '@/constants/brand';
import { clock, type Call } from '@/lib/calls';
import { supabase } from '@/lib/supabase';

function describe(call: Call) {
  if (call.status === 'declined') return { label: 'Rejected', color: Brand.amber };
  if (call.status === 'missed') {
    return call.outgoing ? { label: 'Dialled · No answer', color: Brand.silver } : { label: 'Missed', color: Brand.redBright };
  }
  return call.outgoing ? { label: 'Dialled', color: Brand.silver } : { label: 'Received', color: Brand.green };
}

export default function Calls() {
  const [calls, setCalls] = useState<Call[]>();
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: failed } = await supabase.rpc('call_list');
    setError(failed?.message ?? '');
    if (!failed) setCalls(data as Call[]);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const channel = supabase
        .channel(`calls-${Math.random()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'calls' }, load)
        .subscribe();
      return () => {
        supabase.removeChannel(channel);
      };
    }, [load]),
  );

  async function callBack(conversation: string) {
    const { data, error: failed } = await supabase.rpc('start_call', { p_conversation: conversation });
    if (failed) return setError(failed.message);
    router.push({ pathname: '/call/[id]', params: { id: data as string } });
  }

  return (
    <Page title="Calls">
      <ErrorText message={error} />
      <FlatList
        data={calls ?? []}
        keyExtractor={(call) => call.call_id}
        ListEmptyComponent={
          <Text style={styles.muted}>{calls ? 'No calls yet. Open a chat and tap the phone icon.' : 'Loading…'}</Text>
        }
        renderItem={({ item }) => {
          const { label, color } = describe(item);
          const when = new Date(item.started_at).toLocaleString(undefined, {
            day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
          });
          return (
            <View style={styles.row}>
              <Pressable
                accessibilityRole="button"
                style={styles.open}
                onPress={() =>
                  router.push({ pathname: '/chat/[id]', params: { id: item.conversation_id, name: item.name } })
                }>
                <Avatar path={item.avatar_path} name={item.name} />
                <View style={styles.words}>
                  <Text style={[styles.name, label === 'Missed' && { color }]}>{item.name}</Text>
                  <View style={styles.detail}>
                    <Ionicons name={item.outgoing ? 'arrow-up' : 'arrow-down'} size={14} color={color} />
                    <Text style={[styles.status, { color }]}>{label}</Text>
                  </View>
                  <Text style={styles.muted}>
                    {when}
                    {item.status === 'ended' && item.seconds !== null ? ` · ${clock(item.seconds)}` : ''}
                  </Text>
                </View>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Call ${item.name}`}
                style={styles.call}
                onPress={() => callBack(item.conversation_id)}>
                <Ionicons name="call-outline" size={24} color={Brand.white} />
              </Pressable>
            </View>
          );
        }}
      />
      <TabBar current="calls" />
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: Brand.surface },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.white, fontSize: 17, fontWeight: '600' },
  detail: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  status: { fontSize: 14 },
  muted: { color: Brand.gray, fontSize: 13 },
  call: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
});
