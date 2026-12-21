import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { Button, ErrorText, LinkButton } from '@/components/form';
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
  muted: boolean;
};

function ChatsList() {
  const [chats, setChats] = useState<Chat[]>();
  const [requests, setRequests] = useState(0);
  const [error, setError] = useState('');
  const [options, setOptions] = useState<{ chat: Chat; step: 'menu' | 'mute' | 'delete' } | null>(null);

  const load = useCallback(async () => {
    const { data, error: failed } = await supabase.rpc('chat_list');
    setError(failed?.message ?? '');
    if (!failed) setChats(data as Chat[]);
    const asked = await supabase.rpc('message_requests');
    if (!asked.error) setRequests((asked.data as unknown[] | null)?.length ?? 0);
  }, []);

  useLiveReload(load);

  async function mute(chat: Chat, hours: number | null) {
    setOptions(null);
    const { error: problem } = await supabase.rpc('mute_chat', { p_conversation: chat.conversation_id, p_hours: hours });
    if (problem) return setError('Couldn’t mute. Try again.');
    load();
  }
  async function unmute(chat: Chat) {
    setOptions(null);
    const { error: problem } = await supabase.rpc('unmute_chat', { p_conversation: chat.conversation_id });
    if (problem) return setError('Couldn’t unmute. Try again.');
    load();
  }
  async function deleteChat(chat: Chat) {
    setOptions(null);
    const { error: problem } = await supabase.rpc('delete_chat', { p_conversation: chat.conversation_id });
    if (problem) return setError('Couldn’t delete the chat. Try again.');
    setChats((current) => current?.filter((c) => c.conversation_id !== chat.conversation_id));
    load();
  }
  const webMenu = (chat: Chat) =>
    (Platform.OS === 'web'
      ? { onContextMenu: (event: { preventDefault: () => void }) => { event.preventDefault(); setOptions({ chat, step: 'menu' }); } }
      : {}) as object;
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
      <Modal visible={!!options} transparent animationType="fade" onRequestClose={() => setOptions(null)}>
        <Pressable style={styles.shade} onPress={() => setOptions(null)}>
          {options ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{options.chat.name}</Text>
              {options.step === 'menu' ? (
                <>
                  {options.chat.muted ? (
                    <Button label="Unmute" onPress={() => unmute(options.chat)} />
                  ) : (
                    <Button label="Mute" onPress={() => setOptions({ chat: options.chat, step: 'mute' })} />
                  )}
                  <Button label="Delete chat" onPress={() => setOptions({ chat: options.chat, step: 'delete' })} />
                </>
              ) : null}
              {options.step === 'mute' ? (
                <>
                  <Text style={styles.cardText}>You won’t see a number for new messages while it’s muted.</Text>
                  <Button label="8 hours" onPress={() => mute(options.chat, 8)} />
                  <Button label="1 week" onPress={() => mute(options.chat, 168)} />
                  <Button label="Always" onPress={() => mute(options.chat, null)} />
                </>
              ) : null}
              {options.step === 'delete' ? (
                <>
                  <Text style={styles.cardText}>
                    This clears the chat for you only. They keep theirs. If they message you again, the chat comes back with only the new messages.
                  </Text>
                  <Button label="Delete chat" onPress={() => deleteChat(options.chat)} />
                </>
              ) : null}
              <LinkButton label="Cancel" onPress={() => setOptions(null)} />
            </View>
          ) : null}
        </Pressable>
      </Modal>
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
            onLongPress={() => setOptions({ chat: item, step: 'menu' })}
            delayLongPress={350}
            {...webMenu(item)}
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
            {item.muted ? <Ionicons name="notifications-off-outline" size={18} color={Brand.gray} accessibilityLabel="Muted" /> : null}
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
  shade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: Brand.surface, borderRadius: 16, padding: 20, gap: 12, width: '100%', maxWidth: 420, alignSelf: 'center' },
  cardTitle: { color: Brand.white, fontSize: 20, fontWeight: '700' },
  cardText: { color: Brand.silver, fontSize: 14 },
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
