import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { Avatar, GroupFace } from '@/components/avatar';
import { Button, ErrorText, Field, LinkButton } from '@/components/form';
import { GlassDivider, GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { Page, pageScroll } from '@/components/page';
import { PageList } from '@/components/page-list';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { languageName } from '@/lib/calls';
import { useLiveReload } from '@/lib/live';
import { type RecentPerson } from '@/lib/recent-searches';
import { useSession } from '@/lib/session';
import { closeMini } from '@/lib/mini-chats';
import { pickPhoto, uploadPhoto } from '@/lib/photo';
import { supabase } from '@/lib/supabase';

type Member = { user_id: string; display_name: string; avatar_path: string | null; language: string | null; role: Role; banned_until: string | null };
type Role = 'creator' | 'admin' | 'manager' | 'member';
type Info = { name: string; description: string | null; my_role: Role; banned_until: string | null; members: number; invited: number; avatar_path?: string | null };

const RANK: Record<Role, number> = { creator: 4, admin: 3, manager: 2, member: 1 };
const ROLE_LABEL: Record<Role, string> = { creator: 'Creator', admin: 'Admin', manager: 'Manager', member: '' };
const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });

/** The group's people and what the creator, admins and managers can do. */
export default function GroupInfo() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const { profile } = useSession();
  const me = profile!.id;
  const [info, setInfo] = useState<Info>();
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [manage, setManage] = useState<{ member: Member; step: 'menu' | 'ban' | 'remove' } | null>(null);
  const [photoOpen, setPhotoOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftAbout, setDraftAbout] = useState('');
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<{ query: string; list: RecentPerson[] }>();

  const myRank = info ? RANK[info.my_role] : 0;
  const key = search.trim().replace(/^@/, '').toLowerCase();

  const load = useCallback(async () => {
    const [about, list] = await Promise.all([
      supabase.rpc('group_info', { p_conversation: id }),
      supabase.rpc('group_members_list', { p_conversation: id }),
    ]);
    const row = (about.data as Info[] | null)?.[0];
    // No longer in the group (left, removed or deleted): go back to the chats.
    if (!about.error && !row) return void router.replace('/chats');
    if (row) setInfo(row);
    if (list.data) setMembers(list.data as Member[]);
    setError(about.error?.message ?? list.error?.message ?? '');
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useLiveReload(load);

  useEffect(() => {
    if (!adding || !key) return;
    let current = true;
    const timer = setTimeout(async () => {
      const { data } = await supabase.rpc('search_people', { p_query: key, p_limit: 8 });
      if (current) setFound({ query: key, list: (data as RecentPerson[]) ?? [] });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [adding, key]);

  async function run(call: PromiseLike<{ error: { message: string } | null }>, after?: () => void) {
    setBusy(true);
    setError('');
    const { error: failed } = await call;
    setBusy(false);
    if (failed) return setError(failed.message);
    after?.();
    load();
  }

  async function addPerson(person: RecentPerson) {
    setBusy(true);
    setError('');
    setNotice('');
    const { data, error: failed } = await supabase.rpc('group_add_members', { p_conversation: id, p_users: [person.id] });
    setBusy(false);
    if (failed) return setError(failed.message);
    const result = (data as { added: number; invited: number }[] | null)?.[0];
    setNotice(result?.added ? `${person.display_name} was added.` : result?.invited ? `${person.display_name} got an invitation.` : `${person.display_name} is already here or can’t be added.`);
    setSearch('');
    load();
  }

  async function saveEdit() {
    await run(supabase.rpc('edit_group', { p_conversation: id, p_name: draftName.trim(), p_description: draftAbout.trim() || null }), () => setEditing(false));
  }

  async function changePhoto(remove?: boolean) {
    setPhotoOpen(false);
    setError('');
    const old = info?.avatar_path;
    let path: string | null = null;
    try {
      if (!remove) {
        // An iPhone can't open the photo picker while the menu is still closing.
        if (old && Platform.OS === 'ios') await new Promise((done) => setTimeout(done, 450));
        const photo = await pickPhoto();
        if (!photo) return;
        setBusy(true);
        path = await uploadPhoto(id, photo, 'group-avatars');
      }
      setBusy(true);
      const { error: failed } = await supabase.rpc('set_group_photo', { p_conversation: id, p_avatar_path: path });
      if (failed) throw new Error(failed.message);
      setInfo((current) => current && { ...current, avatar_path: path });
      if (old) supabase.storage.from('group-avatars').remove([old]);
    } catch (problem) {
      // Uploaded, but the group couldn't use it: don't leave the file behind.
      if (path) supabase.storage.from('group-avatars').remove([path]);
      setError(problem instanceof Error ? problem.message : 'Couldn’t change the photo. Try again.');
    }
    setBusy(false);
  }

  function leave() {
    if (confirm !== 'leave') return setConfirm('leave');
    setConfirm('');
    run(supabase.rpc('leave_group', { p_conversation: id }), () => { closeMini(id); router.replace('/chats'); });
  }

  async function deleteGroup() {
    if (confirm !== 'delete') return setConfirm('delete');
    setConfirm('');
    setBusy(true);
    setError('');
    // Remove the stored photos, videos, files and voice notes first, while the creator can still reach them.
    for (const bucket of ['chat-media', 'voice']) {
      const { data } = await supabase.storage.from(bucket).list(id, { limit: 1000 });
      if (data?.length) await supabase.storage.from(bucket).remove(data.map((file) => `${id}/${file.name}`));
    }
    if (info?.avatar_path) await supabase.storage.from('group-avatars').remove([info.avatar_path]);
    const { error: failed } = await supabase.rpc('delete_group', { p_conversation: id });
    setBusy(false);
    if (failed) return setError(failed.message);
    closeMini(id);
    router.replace('/chats');
  }

  const act = (member: Member, call: PromiseLike<{ error: { message: string } | null }>) => {
    setManage(null);
    run(call);
  };

  const title = info?.name ?? name ?? 'Group';
  const canManage = (member: Member) => member.user_id !== me && myRank >= 2 && myRank > RANK[member.role];

  return (
    <Page title="Group" back>
      <PageList onRefresh={load}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        data={members}
        keyExtractor={(m) => m.user_id}
        contentContainerStyle={[styles.list, pageScroll.sheet]}
        ListHeaderComponent={
          <View style={styles.head}>
            {myRank >= 3 ? (
              <Pressable accessibilityRole="button" accessibilityLabel={info?.avatar_path ? 'Change group photo' : 'Add group photo'} disabled={busy} onPress={() => (info?.avatar_path ? setPhotoOpen(true) : changePhoto())}>
                <GroupFace path={info?.avatar_path} name={title} size={96} />
                <View style={styles.camera}><Ionicons name="camera" size={17} color={Brand.onSaffron} /></View>
              </Pressable>
            ) : (
              <GroupFace path={info?.avatar_path} name={title} size={96} />
            )}
            {editing ? (
              <View style={styles.edit}>
                <Field value={draftName} onChangeText={setDraftName} placeholder="Group name" maxLength={50} accessibilityLabel="Group name" />
                <Field value={draftAbout} onChangeText={setDraftAbout} placeholder="Description (optional)" maxLength={300} multiline style={styles.about} accessibilityLabel="Description" />
                <Button label="Save" onPress={saveEdit} busy={busy} disabled={draftName.trim().length < 2} />
                <LinkButton label="Cancel" onPress={() => setEditing(false)} />
              </View>
            ) : (
              <>
                <Text style={styles.title}>{title}</Text>
                {info?.description ? <Text style={styles.aboutText}>{info.description}</Text> : null}
                <Text style={styles.count}>
                  {info?.members ?? members.length} {(info?.members ?? members.length) === 1 ? 'person' : 'people'}
                  {info?.invited ? ` · ${info.invited} invited` : ''}
                </Text>
                {info && myRank >= 3 ? (
                  <LinkButton label="Edit name and description" onPress={() => { setDraftName(info.name); setDraftAbout(info.description ?? ''); setEditing(true); }} />
                ) : null}
              </>
            )}
            {info?.banned_until ? <Text style={styles.warn}>You can’t write in this group until {when(info.banned_until)}.</Text> : null}
            <ErrorText message={error} />
            {notice ? <Text style={styles.notice} accessibilityRole="alert">{notice}</Text> : null}

            {myRank >= 2 ? (
              adding ? (
                <View style={styles.add}>
                  <Field value={search} onChangeText={setSearch} placeholder="Search by name or username" autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search people to add" />
                  {key && found?.query === key && found.list.length === 0 ? <Text style={styles.muted}>No one found.</Text> : null}
                  {key && found?.query === key
                    ? found.list.filter((person) => !members.some((m) => m.user_id === person.id)).map((person) => (
                        <Pressable key={person.id} accessibilityRole="button" accessibilityLabel={`Add ${person.display_name}`} disabled={busy} style={styles.addRow} onPress={() => addPerson(person)}>
                          <Avatar path={person.avatar_path} name={person.display_name} size={40} />
                          <Text style={styles.name} numberOfLines={1}>{person.display_name}</Text>
                          <Ionicons name="add-circle" size={26} color={Brand.accent} />
                        </Pressable>
                      ))
                    : null}
                  <LinkButton label="Done" onPress={() => { setAdding(false); setSearch(''); }} />
                </View>
              ) : (
                <Pressable accessibilityRole="button" accessibilityLabel="Add people" style={styles.neutral} onPress={() => setAdding(true)}>
                  <Ionicons name="person-add-outline" size={20} color={Brand.accent} />
                  <Text style={styles.neutralText}>Add people</Text>
                </Pressable>
              )
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Open ${item.display_name}’s profile`}
              disabled={item.user_id === me}
              style={styles.who}
              onPress={() => router.push({ pathname: '/person/[id]', params: { id: item.user_id } })}>
              <Avatar path={item.avatar_path} name={item.display_name} />
              <View style={styles.words}>
                <Text style={styles.name} numberOfLines={1}>{item.display_name}{item.user_id === me ? ' (you)' : ''}</Text>
                <Text style={styles.muted}>
                  {[ROLE_LABEL[item.role], item.language ? languageName(item.language) : ''].filter(Boolean).join(' · ')}
                  {item.banned_until ? ` · Can’t write until ${when(item.banned_until)}` : ''}
                </Text>
              </View>
            </Pressable>
            {canManage(item) ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`Manage ${item.display_name}`} style={styles.more} onPress={() => setManage({ member: item, step: 'menu' })}>
                <Ionicons name="ellipsis-horizontal" size={22} color={Brand.silver} />
              </Pressable>
            ) : null}
          </View>
        )}
        ListFooterComponent={
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" disabled={busy} style={styles.danger} onPress={leave}>
              <Text style={styles.dangerText}>{confirm === 'leave' ? 'Tap again to leave' : 'Leave group'}</Text>
            </Pressable>
            {myRank === 4 ? (
              <Pressable accessibilityRole="button" disabled={busy} style={styles.danger} onPress={deleteGroup}>
                <Text style={styles.dangerText}>{confirm === 'delete' ? 'Tap again to delete for everyone' : 'Delete group'}</Text>
              </Pressable>
            ) : null}
          </View>
        }
      />

      <GlassModal visible={photoOpen} onClose={() => setPhotoOpen(false)}>
        <GlassPanel>
          <Text style={styles.sheetTitle}>Group photo</Text>
          <GlassItem icon="image-outline" label="Choose a new photo" onPress={() => changePhoto()} />
          <GlassItem icon="trash-outline" label="Remove photo" danger onPress={() => changePhoto(true)} />
          <GlassItem icon="close-outline" label="Cancel" onPress={() => setPhotoOpen(false)} />
        </GlassPanel>
      </GlassModal>
      <GlassModal visible={!!manage} onClose={() => setManage(null)}>
        {manage ? (
          <GlassPanel>
            <Text style={styles.sheetTitle} numberOfLines={1}>{manage.member.display_name}</Text>
            {manage.step === 'menu' ? (
              <>
                {myRank >= 3 && manage.member.role !== 'admin' ? <GlassItem icon="shield-outline" label="Make admin" onPress={() => act(manage.member, supabase.rpc('set_group_role', { p_conversation: id, p_user: manage.member.user_id, p_role: 'admin' }))} /> : null}
                {myRank >= 3 && manage.member.role !== 'manager' ? <GlassItem icon="construct-outline" label="Make manager" onPress={() => act(manage.member, supabase.rpc('set_group_role', { p_conversation: id, p_user: manage.member.user_id, p_role: 'manager' }))} /> : null}
                {myRank >= 3 && manage.member.role !== 'member' ? <GlassItem icon="person-outline" label="Make ordinary member" onPress={() => act(manage.member, supabase.rpc('set_group_role', { p_conversation: id, p_user: manage.member.user_id, p_role: 'member' }))} /> : null}
                {myRank >= 3 ? <GlassDivider /> : null}
                {manage.member.banned_until ? (
                  <GlassItem icon="checkmark-circle-outline" label="Lift the ban" onPress={() => act(manage.member, supabase.rpc('ban_group_member', { p_conversation: id, p_user: manage.member.user_id, p_hours: 0 }))} />
                ) : (
                  <GlassItem icon="time-outline" label="Ban from writing" sub="Can still read" onPress={() => setManage({ member: manage.member, step: 'ban' })} />
                )}
                {myRank >= 3 ? <GlassItem icon="remove-circle-outline" label="Remove from group" danger onPress={() => setManage({ member: manage.member, step: 'remove' })} /> : null}
              </>
            ) : null}
            {manage.step === 'ban' ? (
              <>
                <Text style={styles.sheetNote}>They can read the group but can’t send messages.</Text>
                {[12, 24, 48].map((hours) => (
                  <GlassItem key={hours} icon="time-outline" label={`${hours} hours`} onPress={() => act(manage.member, supabase.rpc('ban_group_member', { p_conversation: id, p_user: manage.member.user_id, p_hours: hours }))} />
                ))}
              </>
            ) : null}
            {manage.step === 'remove' ? (
              <>
                <Text style={styles.sheetNote}>They leave the group. They can be added again later.</Text>
                <GlassItem icon="remove-circle-outline" label="Remove" danger onPress={() => act(manage.member, supabase.rpc('remove_group_member', { p_conversation: id, p_user: manage.member.user_id }))} />
              </>
            ) : null}
            <GlassItem icon="close-outline" label="Cancel" onPress={() => setManage(null)} />
          </GlassPanel>
        ) : null}
      </GlassModal>
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  list: { paddingBottom: 48 },
  head: { alignItems: 'center', gap: 8, paddingVertical: 16 },
  camera: { position: 'absolute', right: -6, bottom: -6, width: 34, height: 34, borderRadius: 17, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  title: { color: Brand.text, fontSize: 24, fontWeight: '700', textAlign: 'center' },
  aboutText: { color: Brand.silver, fontSize: 15, textAlign: 'center' },
  count: { color: Brand.gray, fontSize: 13 },
  warn: { color: Brand.danger, fontSize: 14, textAlign: 'center' },
  notice: { color: Brand.accent, fontSize: 14, textAlign: 'center' },
  edit: { width: '100%', gap: 10 },
  about: { minHeight: 80, textAlignVertical: 'top' },
  add: { width: '100%', gap: 8 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: Brand.surface, borderRadius: 14, padding: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Brand.surface },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.text, fontSize: 16, fontWeight: '600', flexShrink: 1 },
  muted: { color: Brand.gray, fontSize: 13 },
  more: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  neutral: { flexDirection: 'row', gap: 8, minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: Brand.saffron, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, alignSelf: 'stretch' },
  neutralText: { color: Brand.accent, fontSize: 16, fontWeight: '600' },
  actions: { gap: 12, paddingTop: 24 },
  danger: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: Brand.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  dangerText: { color: Brand.danger, fontSize: 16, fontWeight: '600' },
  sheetTitle: { color: Brand.text, fontSize: 18, fontWeight: '700', paddingHorizontal: 20, paddingTop: 16 },
  sheetNote: { color: Brand.silver, fontSize: 14, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
}));
