import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText } from '@/components/form';
import { GlassDivider, GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { Page, pageScroll } from '@/components/page';
import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Brand, themed, ink } from '@/constants/brand';
import { keepSame, SMOOTH } from '@/lib/lists';
import { useLiveReload } from '@/lib/live';
import { useSession } from '@/lib/session';
import { closeMini } from '@/lib/mini-chats';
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
  kind?: 'direct' | 'group';
};

function ChatsList() {
  const [chats, setChats] = useState<Chat[]>();
  const [requests, setRequests] = useState(0);
  const [restricted, setRestricted] = useState(0);
  const [error, setError] = useState('');
  const [options, setOptions] = useState<{ chat: Chat; step: 'menu' | 'mute' | 'delete' } | null>(null);
  const [preview, setPreview] = useState<{ sender_id: string; kind: string; original_text: string | null; deleted_at: string | null }[]>();
  const me = useSession().profile?.id;
  const openOptions = (chat: Chat) => {
    setPreview(undefined);
    setOptions({ chat, step: 'menu' });
    supabase.from('messages').select('sender_id, kind, original_text, deleted_at').eq('conversation_id', chat.conversation_id)
      .order('created_at', { ascending: false }).limit(4).then(({ data }) => { if (Array.isArray(data)) setPreview(data); });
  };

  const load = useCallback(async () => {
    const { data, error: failed } = await supabase.rpc('chat_list');
    setError(failed?.message ?? '');
    if (!failed) setChats(keepSame<Chat[] | undefined>(data as Chat[]));
    const asked = await supabase.rpc('message_requests');
    if (!asked.error) setRequests((asked.data as unknown[] | null)?.length ?? 0);
    const held = await supabase.rpc('restricted_chats');
    if (!held.error) setRestricted((held.data as unknown[] | null)?.length ?? 0);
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
    closeMini(chat.conversation_id);
    setChats((current) => current?.filter((c) => c.conversation_id !== chat.conversation_id));
    load();
  }
  const webMenu = (chat: Chat) =>
    (Platform.OS === 'web'
      ? { onContextMenu: (event: { preventDefault: () => void }) => { event.preventDefault(); openOptions(chat); } }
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
      <GlassModal visible={!!options} onClose={() => setOptions(null)}>
        {options ? (
          <>
            <GlassPanel style={styles.preview}>
              <Text style={styles.previewName} numberOfLines={1}>{options.chat.name}</Text>
              {(preview ?? []).slice().reverse().map((m, index) => (
                <View key={index} style={[styles.previewBubble, m.sender_id === me ? styles.previewMine : styles.previewTheirs]}>
                  <Text style={[styles.previewText, m.sender_id === me && styles.previewTextMine]} numberOfLines={2}>
                    {m.deleted_at ? 'This message was deleted' : m.original_text ?? (m.kind === 'voice' ? 'Voice message' : m.kind === 'image' ? 'Photo' : m.kind === 'video' ? 'Video' : 'File')}
                  </Text>
                </View>
              ))}
            </GlassPanel>
            <GlassPanel>
              {options.step === 'menu' ? (
                <>
                  {options.chat.muted ? (
                    <GlassItem icon="notifications-outline" label="Unmute" onPress={() => unmute(options.chat)} />
                  ) : (
                    <GlassItem icon="notifications-off-outline" label="Mute" onPress={() => setOptions({ chat: options.chat, step: 'mute' })} />
                  )}
                  {options.chat.kind === 'group' ? null : <GlassDivider />}
                  {options.chat.kind === 'group' ? null : (
                    <GlassItem icon="trash-outline" label="Delete chat" danger onPress={() => setOptions({ chat: options.chat, step: 'delete' })} />
                  )}
                </>
              ) : null}
              {options.step === 'mute' ? (
                <>
                  <Text style={styles.cardText}>You won’t see a number for new messages while it’s muted.</Text>
                  <GlassItem icon="time-outline" label="8 hours" onPress={() => mute(options.chat, 8)} />
                  <GlassItem icon="calendar-outline" label="1 week" onPress={() => mute(options.chat, 168)} />
                  <GlassItem icon="infinite-outline" label="Always" onPress={() => mute(options.chat, null)} />
                </>
              ) : null}
              {options.step === 'delete' ? (
                <>
                  <Text style={styles.cardText}>
                    This clears the chat for you only. They keep theirs. If they message you again, the chat comes back with only the new messages.
                  </Text>
                  <GlassItem icon="trash-outline" label="Delete chat" danger onPress={() => deleteChat(options.chat)} />
                </>
              ) : null}
            </GlassPanel>
          </>
        ) : null}
      </GlassModal>
      <FlatList {...SMOOTH} style={pageScroll.list} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
        data={chats ?? []}
        contentContainerStyle={[{ paddingBottom: TAB_BAR_SPACE }, pageScroll.tabSheet]}
        keyExtractor={(chat) => chat.conversation_id}
        ListHeaderComponent={
          requests > 0 || restricted > 0 ? (
            <View>
              {requests > 0 ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Message requests, ${requests}`} style={styles.requests} onPress={() => router.push('/requests')}>
                  <Ionicons name="mail-unread-outline" size={22} color={Brand.accent} />
                  <Text style={styles.requestsText}>Message requests</Text>
                  <View style={styles.badge}><Text style={styles.badgeText}>{badgeText(requests)}</Text></View>
                </Pressable>
              ) : null}
              {restricted > 0 ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`Restricted, ${restricted}`} style={styles.requests} onPress={() => router.push('/restricted')}>
                  <Ionicons name="eye-off-outline" size={22} color={Brand.accent} />
                  <Text style={styles.requestsText}>Restricted</Text>
                  <Text style={styles.restrictedCount}>{restricted}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <Text style={styles.muted}>{chats ? 'No chats yet. Find someone in Search.' : 'Loading…'}</Text>
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            style={styles.row}
            onLongPress={() => openOptions(item)}
            delayLongPress={350}
            {...webMenu(item)}
            onPress={() =>
              router.push({
                pathname: '/chat/[id]',
                params: item.kind === 'group'
                  ? { id: item.conversation_id, name: item.name, community: '1', group: '1' }
                  : { id: item.conversation_id, name: item.name },
              })
            }>
            {item.kind === 'group' ? (
              <View style={styles.groupIcon} accessibilityLabel="Group"><Ionicons name="people" size={24} color={Brand.accent} /></View>
            ) : (
              <Avatar path={item.avatar_path} name={item.name} />
            )}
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
        <Pressable accessibilityRole="button" accessibilityLabel="New group" style={[styles.newGroup, pageScroll.strip]} onPress={() => router.push('/group/new')}>
          <Ionicons name="people-outline" size={22} color={Brand.accent} />
          <Text style={styles.newGroupText}>New group</Text>
        </Pressable>
      ) : null}
      {mode === 'chats' ? <ChatsList /> : <CallsList />}
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  preview: { padding: 14, gap: 6 },
  previewName: { color: Brand.text, fontSize: 17, fontWeight: '700', textAlign: 'center', marginBottom: 4 },
  previewBubble: { maxWidth: '85%', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
  previewMine: { alignSelf: 'flex-end', backgroundColor: Brand.saffron },
  previewTheirs: { alignSelf: 'flex-start', backgroundColor: ink(0.14) },
  previewText: { color: Brand.text, fontSize: 14 },
  previewTextMine: { color: Brand.onSaffron },
  cardText: { color: Brand.silver, fontSize: 14, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 4 },
  groupIcon: { width: 44, height: 44, borderRadius: 13, backgroundColor: Brand.surface, alignItems: 'center', justifyContent: 'center' },
  newGroup: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 4 },
  newGroupText: { color: Brand.accent, fontSize: 16, fontWeight: '600' },
  requests: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: Brand.surface },
  requestsText: { flex: 1, color: Brand.text, fontSize: 16, fontWeight: '600' },
  restrictedCount: { color: Brand.silver, fontSize: 15 },
  switch: { flexDirection: 'row', backgroundColor: Brand.surface, borderRadius: 12, padding: 3, marginTop: 4, marginBottom: 8 },
  option: { flex: 1, minHeight: 40, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  optionOn: { backgroundColor: Brand.raised },
  optionText: { color: Brand.silver, fontSize: 15, fontWeight: '600' },
  optionTextOn: { color: Brand.accent },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: Brand.surface, gap: 12 },
  words: { flex: 1, gap: 4 },
  name: { color: Brand.text, fontSize: 17, fontWeight: '600' },
  muted: { color: Brand.gray, fontSize: 14 },
  unreadText: { color: Brand.text, fontWeight: '600' },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: Brand.green, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: Brand.onSaffron, fontSize: 12, fontWeight: '800' },
}));
