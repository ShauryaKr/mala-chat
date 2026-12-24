import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText } from '@/components/form';
import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { pageScroll } from '@/components/page';
import { PageList } from '@/components/page-list';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { keepSame } from '@/lib/lists';
import { clock, type Call } from '@/lib/calls';
import { useStartCall } from '@/lib/start-call';
import { useCopy } from '@/lib/saved-copy';
import { supabase } from '@/lib/supabase';
import { useUnread } from '@/lib/unread';

function describe(call: Call) {
  if (call.status === 'declined') return { label: 'Rejected', color: Brand.warning };
  if (call.status === 'missed') {
    return call.outgoing ? { label: 'Dialled · No answer', color: Brand.silver } : { label: 'Missed', color: Brand.danger };
  }
  return call.outgoing ? { label: 'Dialled', color: Brand.silver } : { label: 'Received', color: Brand.green };
}

export function CallsList() {
  const [calls, setCalls] = useCopy<Call[]>('calls');
  const [error, setError] = useState('');
  const startCall = useStartCall(setError);
  const unread = useUnread();
  const [free, setFree] = useState<{ seconds_left: number; can_reset: boolean }>();

  const loadFree = useCallback(async (action: 'call_status' | 'call_reset') => {
    const { data, error: failed } = await supabase.functions.invoke('translate', { body: { action } });
    if (data?.seconds_left !== undefined) setFree(data);
    else if (failed && action === 'call_reset') setError('Couldn’t reset. Try again.');
  }, []);

  const load = useCallback(async () => {
    const { data, error: failed } = await supabase.rpc('call_list');
    setError(failed?.message ?? '');
    if (!failed) setCalls(keepSame<Call[] | undefined>(data as Call[]));
  }, [setCalls]);

  const reload = () => Promise.all([load(), loadFree('call_status')]);

  useFocusEffect(
    useCallback(() => {
      load();
      loadFree('call_status');
      // Opening the list counts as seeing the missed calls.
      supabase.rpc('mark_calls_seen').then(() => unread.refresh());
      const channel = supabase
        .channel(`calls-${Math.random()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'calls' }, load)
        .subscribe();
      return () => {
        supabase.removeChannel(channel);
      };
    }, [load, loadFree, unread]),
  );

  return (
    <>
      <ErrorText message={error} />
      {free ? (
        <View style={styles.free}>
          <Text style={styles.freeText}>Free translated call time left today: {clock(free.seconds_left)}</Text>
          {free.can_reset ? (
            <Pressable accessibilityRole="button" style={styles.tap} onPress={() => loadFree('call_reset')}>
              <Text style={styles.reset}>Reset (test)</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <PageList onRefresh={reload} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
        data={calls ?? []}
        contentContainerStyle={[{ paddingBottom: TAB_BAR_SPACE }, pageScroll.tabSheet]}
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
                accessibilityLabel={`Call ${item.name}`}
                style={styles.open}
                onPress={() => startCall.start(item.conversation_id)}>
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
                onPress={() => startCall.start(item.conversation_id)}>
                <Ionicons name="call-outline" size={24} color={Brand.text} />
              </Pressable>
            </View>
          );
        }}
      />
      {startCall.modal}
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  free: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  freeText: { flex: 1, color: Brand.gray, fontSize: 13 },
  tap: { minHeight: 44, justifyContent: 'center' },
  reset: { color: Brand.text, fontSize: 13, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: Brand.surface },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.text, fontSize: 17, fontWeight: '600' },
  detail: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  status: { fontSize: 14 },
  muted: { color: Brand.gray, fontSize: 13 },
  call: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
}));
