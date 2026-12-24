import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { ErrorText } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { PageList } from '@/components/page-list';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { languageName } from '@/lib/calls';
import { useSession } from '@/lib/session';
import { closeMini } from '@/lib/mini-chats';
import { supabase } from '@/lib/supabase';

type Member = { user_id: string; display_name: string; avatar_path: string | null; language: string | null; role: string };
type Info = { name: string; description: string | null; avatar_path: string | null; locality_id: string | null };

export default function CommunityInfo() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const { profile } = useSession();
  const [info, setInfo] = useState<Info>();
  const [members, setMembers] = useState<Member[]>([]);
  // Leave, remove and delete ask twice: the first tap turns the button into "Tap again to confirm".
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const owner = members.find((m) => m.user_id === profile!.id)?.role === 'owner';

  const load = useCallback(async () => {
    const [about, list] = await Promise.all([
      supabase.from('conversations').select('name, description, avatar_path, locality_id').eq('id', id).maybeSingle(),
      supabase.rpc('community_members_list', { p_conversation: id }),
    ]);
    if (about.data) setInfo(about.data as Info);
    if (list.data) setMembers(list.data as Member[]);
    setError(about.error?.message ?? list.error?.message ?? '');
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const goToList = () => router.replace('/communities');

  async function act(key: string, run: () => Promise<string | undefined>) {
    if (confirm !== key) return setConfirm(key);
    setConfirm('');
    setBusy(true);
    setError('');
    const problem = await run();
    setBusy(false);
    if (problem) setError(problem);
  }

  const leave = () =>
    act('leave', async () => {
      const { error: failed } = await supabase.rpc('leave_community', { p_conversation: id });
      if (failed) return failed.message;
      closeMini(id);
      goToList();
    });

  const removeMember = (member: Member) =>
    act(`remove-${member.user_id}`, async () => {
      const { error: failed } = await supabase.rpc('remove_member', { p_conversation: id, p_user: member.user_id });
      if (failed) return failed.message;
      setMembers((current) => current.filter((m) => m.user_id !== member.user_id));
    });

  const deleteCommunity = () =>
    act('delete', async () => {
      // Remove the stored photos, videos, files and voice notes first, while the creator can still reach them.
      for (const bucket of ['chat-media', 'voice']) {
        const { data } = await supabase.storage.from(bucket).list(id, { limit: 1000 });
        if (data?.length) await supabase.storage.from(bucket).remove(data.map((file) => `${id}/${file.name}`));
      }
      if (info?.avatar_path) await supabase.storage.from('community-avatars').remove([info.avatar_path]);
      const { error: failed } = await supabase.rpc('delete_community', { p_conversation: id });
      if (failed) return failed.message;
      goToList();
    });

  const title = info?.name ?? name ?? 'Community';
  return (
    <Page title="Community" back>
      <PageList onRefresh={load} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
        data={members}
        keyExtractor={(m) => m.user_id}
        contentContainerStyle={[styles.list, pageScroll.sheet]}
        ListHeaderComponent={
          <View style={styles.head}>
            <Avatar path={info?.avatar_path} name={title} size={88} bucket="community-avatars" />
            <Text style={styles.title}>{title}</Text>
            {info?.description ? <Text style={styles.about}>{info.description}</Text> : null}
            {info?.locality_id ? <Text style={styles.about}>Everyone here is anonymous. Messages show “User-” and a number.</Text> : null}
            <Text style={styles.count}>{members.length} {members.length === 1 ? 'member' : 'members'}</Text>
            <ErrorText message={error} />
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${item.display_name}’s profile`}
              disabled={!!info?.locality_id || item.user_id === profile!.id}
              style={styles.who}
              onPress={() => router.push({ pathname: '/person/[id]', params: { id: item.user_id } })}>
            <Avatar path={item.avatar_path} name={item.display_name} />
            <View style={styles.words}>
              <Text style={styles.name} numberOfLines={1}>
                {item.display_name}{item.user_id === profile!.id ? ' (you)' : ''}
              </Text>
              <Text style={styles.muted}>{[item.role === 'owner' ? 'Creator' : '', item.language ? languageName(item.language) : ''].filter(Boolean).join(' · ')}</Text>
            </View>
            </Pressable>
            {owner && item.user_id !== profile!.id ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${item.display_name}`}
                disabled={busy}
                style={styles.remove}
                onPress={() => removeMember(item)}>
                <Text style={styles.removeText}>{confirm === `remove-${item.user_id}` ? 'Tap again to confirm' : 'Remove'}</Text>
              </Pressable>
            ) : null}
          </View>
        )}
        ListFooterComponent={
          <View style={styles.actions}>
            {owner ? (
              <Pressable
                accessibilityRole="button"
                style={styles.neutral}
                onPress={() => router.push({ pathname: '/community/new', params: { id } })}>
                <Text style={styles.neutralText}>Edit community</Text>
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" disabled={busy} style={styles.danger} onPress={leave}>
              <Text style={styles.dangerText}>{confirm === 'leave' ? 'Tap again to leave' : 'Leave community'}</Text>
            </Pressable>
            {owner ? (
              <Pressable accessibilityRole="button" disabled={busy} style={styles.danger} onPress={deleteCommunity}>
                <Text style={styles.dangerText}>{confirm === 'delete' ? 'Tap again to delete for everyone' : 'Delete community'}</Text>
              </Pressable>
            ) : null}
          </View>
        }
      />
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  list: { paddingBottom: 48 },
  head: { alignItems: 'center', gap: 8, paddingVertical: 16 },
  title: { color: Brand.text, fontSize: 24, fontWeight: '700', textAlign: 'center' },
  about: { color: Brand.silver, fontSize: 15, textAlign: 'center' },
  count: { color: Brand.gray, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Brand.surface },
  words: { flex: 1, gap: 2 },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { color: Brand.text, fontSize: 16, fontWeight: '600' },
  muted: { color: Brand.gray, fontSize: 13 },
  remove: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  removeText: { color: Brand.danger, fontSize: 14, fontWeight: '600' },
  actions: { gap: 12, paddingTop: 24 },
  danger: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: Brand.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  neutral: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: Brand.saffron, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  neutralText: { color: Brand.accent, fontSize: 16, fontWeight: '600' },
  dangerText: { color: Brand.danger, fontSize: 16, fontWeight: '600' },
}));
