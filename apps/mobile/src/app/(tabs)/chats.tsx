import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText } from '@/components/form';
import { Page } from '@/components/page';
import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Brand } from '@/constants/brand';
import { useLiveReload } from '@/lib/live';
import { supabase } from '@/lib/supabase';
import { CallsList } from '@/components/calls-list';
import { badgeText, useUnread } from '@/lib/unread';

type Chat = {
  conversation_id: string;
  name: string;
  avatar_path: string | null;
  last_message: string | null;
  unread: number;
};

function ChatsList() {
  const [chats, setChats] = useState<Chat[]>();
  const [requests, setRequests] = useState(0);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: failed } = await supabase.rpc('chat_list');
    setError(failed?.message ?? '');
    if (!failed) setChats(data as Chat[]);
    const asked = await supabase.rpc('message_requests');
    if (!asked.error) setRequests((asked.data as unknown[] | null)?.length ?? 0);
  }, []);

  useLiveReload(load);
  useFocusEffect(
    useCallback(() => {
      load();
      const channel = supabase
        .channel(`list-${Math.random()}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, load)
        .subscribe();
      return () => {
        supabase.removeChannel(channel);
      };
    }, [load]),
  );

  return (
    <>
      <ErrorText message={error} />
      <FlatList
        data={chats ?? []}
        contentContainerStyle={{ paddingBottom: TAB_BAR_SPACE }}
        keyExtractor={(chat) => chat.conversation_id}
        ListHeaderComponent={
          requests > 0 ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Message requests, ${requests}`} style={styles.requests} onPress={() => router.push('/requests')}>
              <Ionicons name="mail-unread-outline" size={22} color={Brand.saffron} />
              <Text style={styles.requestsText}>Message requests</Text>
              <View style={styles.badge}><Text style={styles.badgeText}>{badgeText(requests)}</Text></View>
            </Pressable>
          ) : undefined
        }
        ListEmptyComponent={
          <Text style={styles.muted}>{chats ? 'No chats yet. Tap New chat.' : 'Loading…'}</Text>
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            style={styles.row}
            onPress={() =>
              router.push({ pathname: '/chat/[id]', params: { id: item.conversation_id, name: item.name } })
            }>
            <Avatar path={item.avatar_path} name={item.name} />
            <View style={styles.words}>
              <Text style={styles.name}>{item.name}</Text>
              <Text style={[styles.muted, item.unread > 0 && styles.unreadText]} numberOfLines={1}>
                {item.last_message ?? 'Say hello'}
              </Text>
            </View>
            {item.unread > 0 ? (
              <View style={styles.badge} accessibilityLabel={`${item.unread} unread`}>
                <Text style={styles.badgeText}>{badgeText(item.unread)}</Text>
              </View>
            ) : null}
          </Pressable>
        )}
      />
    </>
  );
}

/** Chats and Calls share the first tab, with a switch at the top. */
export default function Chats() {
  const [mode, setMode] = useState<'chats' | 'calls'>('chats');
  const unread = useUnread();
  return (
    <Page title="">
      <View style={styles.switch} accessibilityRole="tablist">
        {(['chats', 'calls'] as const).map((value) => {
          const count = value === 'chats' ? unread.messages : unread.missedCalls;
          const on = mode === value;
          return (
            <Pressable
              key={value}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={count > 0 ? `${value === 'chats' ? 'Chats' : 'Calls'}, ${count} unread` : undefined}
              style={[styles.option, on && styles.optionOn]}
              onPress={() => setMode(value)}>
              <Text style={[styles.optionText, on && styles.optionTextOn]}>{value === 'chats' ? 'Chats' : 'Calls'}</Text>
              {count > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{badgeText(count)}</Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      {mode === 'chats' ? (
        <Pressable accessibilityRole="button" accessibilityLabel="New chat" style={styles.newChat} onPress={() => router.push('/new')}>
          <Ionicons name="add" size={22} color={Brand.saffron} />
          <Text style={styles.newChatText}>New chat</Text>
        </Pressable>
      ) : null}
      {mode === 'chats' ? <ChatsList /> : <CallsList />}
    </Page>
  );
}

const styles = StyleSheet.create({
  newChat: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 4 },
  requests: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: Brand.surface },
  requestsText: { flex: 1, color: Brand.white, fontSize: 16, fontWeight: '600' },
  newChatText: { color: Brand.saffron, fontSize: 16, fontWeight: '600' },
  switch: { flexDirection: 'row', backgroundColor: Brand.surface, borderRadius: 12, padding: 3, marginTop: 4, marginBottom: 8 },
  option: { flex: 1, minHeight: 40, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  optionOn: { backgroundColor: Brand.raised },
  optionText: { color: Brand.silver, fontSize: 15, fontWeight: '600' },
  optionTextOn: { color: Brand.saffron },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: Brand.surface, gap: 12 },
  words: { flex: 1, gap: 4 },
  name: { color: Brand.white, fontSize: 17, fontWeight: '600' },
  muted: { color: Brand.gray, fontSize: 14 },
  unreadText: { color: Brand.white, fontWeight: '600' },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: Brand.green, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: Brand.onSaffron, fontSize: 12, fontWeight: '800' },
});
