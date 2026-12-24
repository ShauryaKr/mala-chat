import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { Avatar, GroupFace } from '@/components/avatar';
import type { BlockKind } from '@/components/block-sheet';
import { ChatPeek } from '@/components/chat-peek';
import { ErrorText } from '@/components/form';
import { GlassDivider, GlassItem } from '@/components/glass';
import { Page, pageScroll } from '@/components/page';
import { PageList } from '@/components/page-list';
import { TAB_BAR_SPACE } from '@/components/floating-tab-bar';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { keepSame } from '@/lib/lists';
import { useLiveReload } from '@/lib/live';
import { useSession } from '@/lib/session';
import { tick } from '@/lib/haptics';
import { forgetMessages } from '@/lib/messages';
import { closeMini } from '@/lib/mini-chats';
import { withoutPostLink } from '@/lib/post-link';
import { useCopy } from '@/lib/saved-copy';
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
  pinned?: boolean;
  marked_unread?: boolean;
};
type Step = 'menu' | 'mute' | 'block' | 'clear' | 'delete' | 'exit';
const MAX_PINS = 5;

function ChatsList() {
  const [chats, setChats] = useCopy<Chat[]>('chats');
  const { refresh } = useUnread();
  const [requests = 0, setRequests] = useCopy<number>('chat-requests');
  const [restricted = 0, setRestricted] = useCopy<number>('chat-restricted');
  const [error, setError] = useState('');
  const [options, setOptions] = useState<{ chat: Chat; step: Step; note?: string } | null>(null);
  const { profile } = useSession();
  const openOptions = (chat: Chat) => {
    tick();
    setOptions({ chat, step: 'menu' });
  };
  const openChat = (chat: Chat) =>
    router.push({
      pathname: '/chat/[id]',
      params: chat.kind === 'group'
        ? { id: chat.conversation_id, name: chat.name, community: '1', group: '1' }
        : { id: chat.conversation_id, name: chat.name },
    });

  const load = useCallback(async () => {
    // The list shows as soon as it is here; the two counts are asked for at the same time.
    const counts = Promise.all([supabase.rpc('message_requests'), supabase.rpc('restricted_chats')]);
    const { data, error: failed } = await supabase.rpc('chat_list');
    setError(failed?.message ?? '');
    if (!failed) setChats(keepSame<Chat[] | undefined>(data as Chat[]));
    const [asked, held] = await counts;
    if (!asked.error) setRequests((asked.data as unknown[] | null)?.length ?? 0);
    if (!held.error) setRestricted((held.data as unknown[] | null)?.length ?? 0);
  }, [setChats, setRequests, setRestricted]);

  useLiveReload(load);

  /** Closes the menu, does one thing on the server, then loads the list and the badge again. */
  async function act(rpc: string, args: Record<string, unknown>, problem: string) {
    setOptions(null);
    setError('');
    const { error: failed } = await supabase.rpc(rpc, args);
    if (failed) return void setError(/pin up to/.test(failed.message) ? failed.message : `${problem} Try again.`);
    load();
    refresh();
    return true;
  }
  const mute = (chat: Chat, hours: number | null) => act('mute_chat', { p_conversation: chat.conversation_id, p_hours: hours }, 'Couldn’t mute.');
  const unmute = (chat: Chat) => act('unmute_chat', { p_conversation: chat.conversation_id }, 'Couldn’t unmute.');
  const mark = (chat: Chat, asUnread: boolean) => act('mark_chat', { p_conversation: chat.conversation_id, p_unread: asUnread }, 'Couldn’t change that.');
  function pin(chat: Chat) {
    if (!chat.pinned && (chats ?? []).filter((c) => c.pinned).length >= MAX_PINS) {
      return setOptions({ chat, step: 'menu', note: `You can pin up to ${MAX_PINS} chats. Unpin one first.` });
    }
    act('pin_chat', { p_conversation: chat.conversation_id, p_on: !chat.pinned }, 'Couldn’t pin.');
  }
  async function clearChat(chat: Chat) {
    if (await act('clear_chat', { p_conversation: chat.conversation_id }, 'Couldn’t clear the chat.')) forgetMessages(chat.conversation_id);
  }
  const drop = (chat: Chat) => {
    closeMini(chat.conversation_id);
    forgetMessages(chat.conversation_id);
    setChats((current) => current?.filter((c) => c.conversation_id !== chat.conversation_id));
  };
  async function deleteChat(chat: Chat) {
    if (await act('delete_chat', { p_conversation: chat.conversation_id }, 'Couldn’t delete the chat.')) drop(chat);
  }
  async function exitGroup(chat: Chat) {
    if (await act('leave_group', { p_conversation: chat.conversation_id }, 'Couldn’t exit the group.')) drop(chat);
  }
  async function block(chat: Chat, kind: BlockKind) {
    setOptions(null);
    const { data } = await supabase.rpc('chat_person', { p_conversation: chat.conversation_id });
    if (!data) return setError('Couldn’t block. Try again.');
    if (await act('block_user', { p_user: data, p_kind: kind }, 'Couldn’t block.')) {
      closeMini(chat.conversation_id);
      setChats((current) => current?.filter((c) => c.conversation_id !== chat.conversation_id));
    }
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
      {options && profile ? (
        <ChatPeek
          key={options.chat.conversation_id}
          id={options.chat.conversation_id}
          name={options.chat.name}
          group={options.chat.kind === 'group'}
          me={profile.id}
          language={profile.language}
          fit={options.step}
          onClose={() => setOptions(null)}
          onOpen={() => {
            setOptions(null);
            openChat(options.chat);
          }}>
          {options.step === 'menu' ? (
            <>
              {options.note ? <Text style={[styles.cardText, styles.note]} accessibilityRole="alert">{options.note}</Text> : null}
              {options.chat.unread > 0 || options.chat.marked_unread ? (
                <GlassItem icon="checkmark-done-outline" label="Mark as read" onPress={() => mark(options.chat, false)} />
              ) : (
                <GlassItem icon="mail-unread-outline" label="Mark as unread" onPress={() => mark(options.chat, true)} />
              )}
              {options.chat.muted ? (
                <GlassItem icon="notifications-outline" label="Unmute" onPress={() => unmute(options.chat)} />
              ) : (
                <GlassItem icon="notifications-off-outline" label="Mute" onPress={() => setOptions({ chat: options.chat, step: 'mute' })} />
              )}
              <GlassItem icon={options.chat.pinned ? 'pin' : 'pin-outline'} label={options.chat.pinned ? 'Unpin chat' : 'Pin chat'} onPress={() => pin(options.chat)} />
              {options.chat.kind === 'group' ? (
                <GlassItem icon="exit-outline" label="Exit group" onPress={() => setOptions({ chat: options.chat, step: 'exit' })} />
              ) : (
                <GlassItem icon="ban-outline" label="Block" onPress={() => setOptions({ chat: options.chat, step: 'block' })} />
              )}
              <GlassItem icon="close-circle-outline" label="Clear chat" onPress={() => setOptions({ chat: options.chat, step: 'clear' })} />
              <GlassDivider />
              <GlassItem icon="trash-outline" label="Delete chat" danger onPress={() => setOptions({ chat: options.chat, step: 'delete' })} />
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
          {options.step === 'block' ? (
            <>
              <Text style={styles.cardText}>They won’t be told. They can’t message, call or follow you, or see your posts.</Text>
              <GlassItem icon="remove-circle-outline" label="Personal block" sub="In shared groups you still see each other’s messages." onPress={() => block(options.chat, 'personal')} />
              <GlassItem icon="ban-outline" label="Complete block" danger sub="In shared groups you stop seeing each other’s messages too." onPress={() => block(options.chat, 'complete')} />
            </>
          ) : null}
          {options.step === 'clear' ? (
            <>
              <Text style={styles.cardText}>This removes all messages for you only. The chat stays in your list, and {options.chat.kind === 'group' ? 'the others keep' : 'they keep'} their messages.</Text>
              <GlassItem icon="close-circle-outline" label="Clear chat" danger onPress={() => clearChat(options.chat)} />
            </>
          ) : null}
          {options.step === 'delete' ? (
            <>
              <Text style={styles.cardText}>
                {options.chat.kind === 'group'
                  ? 'This removes the messages for you and takes the group out of your list. You stay a member, and the group comes back when someone writes.'
                  : 'This removes the chat for you only. They keep theirs. If they message you again, the chat comes back with only the new messages.'}
              </Text>
              <GlassItem icon="trash-outline" label="Delete chat" danger onPress={() => deleteChat(options.chat)} />
            </>
          ) : null}
          {options.step === 'exit' ? (
            <>
              <Text style={styles.cardText}>You leave this group and stop getting its messages. Someone in it has to add you again if you want to return.</Text>
              <GlassItem icon="exit-outline" label="Exit group" danger onPress={() => exitGroup(options.chat)} />
            </>
          ) : null}
          {options.step === 'menu' ? null : <GlassItem icon="chevron-back" label="Back" onPress={() => setOptions({ chat: options.chat, step: 'menu' })} />}
        </ChatPeek>
      ) : null}
      <PageList onRefresh={load} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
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
            onPress={() => openChat(item)}>
            {item.kind === 'group' ? (
              <GroupFace path={item.avatar_path} name={item.name} />
            ) : (
              <Avatar path={item.avatar_path} name={item.name} />
            )}
            <View style={styles.words}>
              <Text style={styles.name}>{item.name}</Text>
              <Text style={[styles.muted, (item.unread > 0 || item.marked_unread) && styles.unreadText]} numberOfLines={1}>
                {item.last_message ? withoutPostLink(item.last_message) : 'Say hello'}
              </Text>
            </View>
            {item.pinned ? <MaterialCommunityIcons name="pin" size={18} color={Brand.gray} style={styles.pin} accessibilityLabel="Pinned" /> : null}
            {item.muted ? <Ionicons name="notifications-off-outline" size={18} color={Brand.gray} accessibilityLabel="Muted" /> : null}
            {item.unread > 0 ? (
              <View style={styles.badge} accessibilityLabel={`${item.unread} unread`}>
                <Text style={styles.badgeText}>{badgeText(item.unread)}</Text>
              </View>
            ) : item.marked_unread ? <View style={styles.dot} accessibilityLabel="Marked as unread" /> : null}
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
  note: { color: Brand.accent, paddingBottom: 8 },
  pin: { transform: [{ rotate: '35deg' }] },
  dot: { width: 14, height: 14, borderRadius: 7, backgroundColor: Brand.green, marginHorizontal: 4 },
  cardText: { color: Brand.silver, fontSize: 14, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 4 },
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
