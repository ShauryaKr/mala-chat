import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { PageScroll } from '@/components/page-list';
import { Pressable } from '@/components/pressable';
import { SmallButton } from '@/components/small-button';
import { Brand, themed } from '@/constants/brand';
import { useCopy } from '@/lib/saved-copy';
import { keepSame } from '@/lib/lists';
import { useLiveReload } from '@/lib/live';
import { supabase } from '@/lib/supabase';
import { dayGroup, shortAgo } from '@/lib/time';

export type Item = {
  kind: 'request' | 'follow' | 'accepted' | 'like' | 'comment' | 'reply' | 'tag' | 'mention' | 'story_like';
  user_id: string;
  display_name: string;
  username: string | null;
  avatar_path: string | null;
  created_at: string;
  i_follow: boolean;
  i_requested?: boolean;
  is_new: boolean;
  /** For likes, comments and replies. */
  post_id?: string | null;
  /** How many more people liked the same post or story. */
  others?: number;
  /** For a mention, or likes on my story: opens for as long as the story lasts. */
  story_id?: string | null;
  /** The first words of the comment. */
  body?: string | null;
};
const SAYS: Record<Item['kind'], string> = {
  request: ' requested to follow you. ',
  accepted: ' accepted your follow request. ',
  follow: ' started following you. ',
  like: ' liked your post. ',
  comment: ' commented on your post: ',
  reply: ' replied to your comment: ',
  tag: ' tagged you in a post. ',
  mention: ' mentioned you in a story. ',
  story_like: ' liked your story. ',
};

type Invite = { conversation_id: string; name: string; inviter_id: string | null; inviter_name: string | null; created_at: string };
const GROUPS = ['Today', 'Yesterday', 'Last 7 days', 'Last 30 days'];

/** Follow requests on top, then what happened in the last 30 days. */
export default function Notifications() {
  // Shows what was here last time at once, then the news.
  const [items, setItems] = useCopy<Item[]>('notifications');
  const [invites = [], setInvites] = useCopy<Invite[]>('invites');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [cancelAsk, setCancelAsk] = useState('');

  const load = useCallback(async () => {
    const [{ data, error: failed }, groups] = await Promise.all([supabase.rpc('my_notifications'), supabase.rpc('my_group_invites')]);
    if (groups.data) setInvites(keepSame<Invite[] | undefined>(groups.data as Invite[]));
    if (failed) return setError('Couldn’t load your notifications. Check your internet.');
    setError('');
    setItems(keepSame<Item[] | undefined>(data as Item[]));
    supabase.rpc('mark_notifications_seen').then(() => undefined);
  }, [setInvites, setItems]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useLiveReload(load);

  async function act(item: Item, run: () => PromiseLike<{ error: unknown }>) {
    setBusy(item.user_id);
    setError('');
    const { error: failed } = await run();
    setBusy('');
    if (failed) return setError('Couldn’t do that. Check your internet and try again.');
    load();
  }

  async function answer(invite: Invite, accept: boolean) {
    setBusy(invite.conversation_id);
    setError('');
    const { error: failed } = await supabase.rpc('respond_group_invite', { p_conversation: invite.conversation_id, p_accept: accept });
    setBusy('');
    if (failed) {
      load();
      return setError(failed.message);
    }
    if (accept) router.push({ pathname: '/chat/[id]', params: { id: invite.conversation_id, name: invite.name, community: '1', group: '1' } });
    load();
  }

  const requests = (items ?? []).filter((item) => item.kind === 'request');
  const anyNew = (items ?? []).some((item) => item.is_new);
  const open = (item: Item) => router.push(item.story_id ? { pathname: '/story/[id]', params: { id: item.story_id } } : item.post_id ? { pathname: '/post/[id]', params: { id: item.post_id } } : { pathname: '/person/[id]', params: { id: item.user_id } });

  return (
    <Page title="Notifications" back>
      <PageScroll onRefresh={load} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.sheet]}>
        <ErrorText message={error} />
        {items === undefined ? (
          error ? null : <ActivityIndicator color={Brand.accent} style={styles.wait} />
        ) : (
          <>
            {requests.length > 0 ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`Follow requests, ${requests.length}`} style={styles.requests} onPress={() => router.push('/follow-requests')}>
                <View style={styles.stack}>
                  {requests.slice(0, 2).map((item, index) => (
                    <View key={item.user_id} style={[styles.stacked, index === 1 && styles.stackedBack]}>
                      <Avatar path={item.avatar_path} name={item.display_name} size={40} />
                    </View>
                  ))}
                </View>
                <View style={styles.flex}>
                  <Text style={styles.title}>Follow requests</Text>
                  <Text style={styles.sub} numberOfLines={1}>
                    {requests[0].username ?? requests[0].display_name}{requests.length > 1 ? ` + ${requests.length - 1} other${requests.length > 2 ? 's' : ''}` : ''}
                  </Text>
                </View>
                {requests.some((item) => item.is_new) ? <View style={styles.dot} accessibilityLabel="New" /> : null}
                <Ionicons name="chevron-forward" size={20} color={Brand.silver} />
              </Pressable>
            ) : null}

            {invites.length > 0 ? (
              <View style={styles.group}>
                <Text style={styles.heading} accessibilityRole="header">Group invitations</Text>
                {invites.map((invite) => (
                  <View key={invite.conversation_id} style={styles.row}>
                    <View style={styles.groupIcon}><Ionicons name="people" size={24} color={Brand.accent} /></View>
                    <Text style={styles.text}>
                      <Text style={styles.bold}>{invite.inviter_name ?? 'Someone'}</Text> invited you to <Text style={styles.bold}>{invite.name}</Text>. <Text style={styles.time}>{shortAgo(invite.created_at)}</Text>
                    </Text>
                    <View style={styles.buttons}>
                      <SmallButton label="Join" accessibilityLabel={`Join ${invite.name}`} disabled={busy === invite.conversation_id} onPress={() => answer(invite, true)} />
                      <Pressable accessibilityRole="button" accessibilityLabel={`Decline ${invite.name}`} style={styles.cross} disabled={busy === invite.conversation_id} onPress={() => answer(invite, false)}>
                        <Ionicons name="close" size={20} color={Brand.silver} />
                      </Pressable>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}

            {!anyNew && invites.length === 0 ? (
              <View style={styles.caught}>
                <Ionicons name="checkmark-circle-outline" size={36} color={Brand.silver} />
                <View style={styles.flex}>
                  <Text style={styles.title}>You’re all caught up</Text>
                  <Text style={styles.sub}>New likes, comments and followers show here.</Text>
                </View>
              </View>
            ) : null}

            {GROUPS.map((group) => {
              const rows = items.filter((item) => dayGroup(item.created_at) === group);
              if (rows.length === 0) return null;
              return (
                <View key={group} style={styles.group}>
                  <Text style={styles.heading} accessibilityRole="header">{group}</Text>
                  {rows.map((item) => (
                    <View key={`${item.kind}-${item.user_id}-${item.post_id ?? item.story_id ?? ''}-${item.created_at}`} style={styles.row}>
                      <Pressable accessibilityRole="button" accessibilityLabel={item.post_id ? `Open the post ${item.display_name} reacted to` : item.story_id ? `Open the story by ${item.display_name}` : `Open ${item.display_name}’s profile`} style={styles.who} onPress={() => open(item)}>
                        <Avatar path={item.avatar_path} name={item.display_name} size={48} />
                        <Text style={styles.text}>
                          <Text style={styles.bold}>{item.username ?? item.display_name}</Text>
                          {item.others ? <Text> and <Text style={styles.bold}>{item.others === 1 ? '1 other' : `${item.others} others`}</Text></Text> : null}
                          {SAYS[item.kind]}{item.body ? `“${item.body}” ` : ''}
                          <Text style={styles.time}>{shortAgo(item.created_at)}</Text>
                        </Text>
                      </Pressable>
                      {item.kind === 'request' ? (
                        <View style={styles.buttons}>
                          <SmallButton label="Confirm" accessibilityLabel={`Confirm ${item.display_name}`} disabled={busy === item.user_id} onPress={() => act(item, () => supabase.rpc('respond_follow_requests', { p_requesters: [item.user_id], p_action: 'confirm' }))} />
                          <Pressable accessibilityRole="button" accessibilityLabel={`Delete request from ${item.display_name}`} style={styles.cross} disabled={busy === item.user_id} onPress={() => act(item, () => supabase.rpc('respond_follow_requests', { p_requesters: [item.user_id], p_action: 'delete' }))}>
                            <Ionicons name="close" size={20} color={Brand.silver} />
                          </Pressable>
                        </View>
                      ) : item.post_id || item.story_id ? null : item.i_follow ? (
                        <SmallButton quiet label="Message" accessibilityLabel={`Message ${item.display_name}`} onPress={() => open(item)} />
                      ) : item.i_requested ? (
                        <SmallButton
                          quiet
                          label={cancelAsk === item.user_id ? 'Cancel request?' : 'Requested'}
                          accessibilityLabel={cancelAsk === item.user_id ? `Cancel request to ${item.display_name}` : `Requested ${item.display_name}`}
                          disabled={busy === item.user_id}
                          onPress={() => {
                            if (cancelAsk !== item.user_id) return setCancelAsk(item.user_id);
                            setCancelAsk('');
                            act(item, () => supabase.rpc('unfollow_user', { p_user: item.user_id }));
                          }}
                        />
                      ) : (
                        <SmallButton label="Follow back" accessibilityLabel={`Follow back ${item.display_name}`} disabled={busy === item.user_id} onPress={() => act(item, () => supabase.rpc('follow_user', { p_user: item.user_id }))} />
                      )}
                    </View>
                  ))}
                </View>
              );
            })}
          </>
        )}
      </PageScroll>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: 12, paddingTop: 8, paddingBottom: 48 },
  wait: { marginTop: 32 },
  requests: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64 },
  stack: { width: 56, height: 56 },
  stacked: { position: 'absolute', right: 0, bottom: 0, borderRadius: 24, borderWidth: 2, borderColor: Brand.page },
  stackedBack: { left: 0, top: 0, right: undefined, bottom: undefined },
  title: { color: Brand.text, fontSize: 16, fontWeight: '700' },
  sub: { color: Brand.gray, fontSize: 14 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: Brand.saffron },
  caught: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64 },
  group: { gap: 10, marginTop: 8 },
  heading: { color: Brand.text, fontSize: 18, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60 },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1, color: Brand.text, fontSize: 15, lineHeight: 21 },
  bold: { fontWeight: '700' },
  time: { color: Brand.gray },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  groupIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: Brand.surface, alignItems: 'center', justifyContent: 'center' },
  cross: { width: 40, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
}));
