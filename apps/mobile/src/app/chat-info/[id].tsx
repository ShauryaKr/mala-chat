import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { Avatar, GroupFace } from '@/components/avatar';
import { BlockSheet, type BlockKind } from '@/components/block-sheet';
import { ErrorText, LinkButton } from '@/components/form';
import { GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { InfoCard, InfoRow, RoundAction } from '@/components/info-ui';
import { Page, pageScroll } from '@/components/page';
import { PageScroll } from '@/components/page-list';
import { Pressable } from '@/components/pressable';
import { ReportSheet } from '@/components/report-sheet';
import { Brand, themed } from '@/constants/brand';
import { sizeText } from '@/lib/media';
import { spokenAll, useSpoken } from '@/lib/languages';
import { usePresence } from '@/lib/presence';
import { canCache, getMode, MEDIA_MODES, setMode, type MediaMode } from '@/lib/media-cache';
import { useSession } from '@/lib/session';
import { useStartCall } from '@/lib/start-call';
import { forgetMessages } from '@/lib/messages';
import { supabase } from '@/lib/supabase';

type Person = { id: string; display_name: string; language: string | null; avatar_path: string | null; username: string | null };
type Mutual = { conversation_id: string; name: string; members: number; preview: string | null };
type Addable = { conversation_id: string; name: string; members: number };
type Storage = { media: number; files: number; links: number; bytes: number };

/** Opens when you tap a chat's name: who it is, quick actions, shared things, groups in common, clear, block and report. */
export default function ChatInfo() {
  const { id, name, person: personId, group } = useLocalSearchParams<{ id: string; name?: string; person?: string; group?: string }>();
  const isGroup = group === '1';
  const [person, setPerson] = useState<Person | null>();
  const [storage, setStorage] = useState<Storage>();
  const [photo, setPhoto] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [mutuals, setMutuals] = useState<Mutual[]>();
  const [showAll, setShowAll] = useState(false);
  const [addable, setAddable] = useState<Addable[]>();
  const [addOpen, setAddOpen] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [blockOpen, setBlockOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reported, setReported] = useState(false);
  const [clearAsk, setClearAsk] = useState(false);
  const startCall = useStartCall(setError);
  const { profile } = useSession();
  const me = profile!.id;
  const [mode, setModeState] = useState<MediaMode>(() => getMode(me, id));
  const [modeOpen, setModeOpen] = useState(false);

  useEffect(() => {
    if (isGroup || !personId) return;
    supabase.rpc('person_profile', { p_user: personId }).then(({ data }) => setPerson((data as Person[] | null)?.[0] ?? null));
    supabase.rpc('mutual_groups', { p_user: personId }).then(({ data }) => setMutuals((data as Mutual[] | null) ?? []));
  }, [isGroup, personId]);

  const load = useCallback(async () => {
    const [counts, list] = await Promise.all([supabase.rpc('chat_storage', { p_conversation: id }), supabase.rpc('chat_list')]);
    const row = (counts.data as Storage[] | null)?.[0];
    if (row) setStorage(row);
    const mine = (list.data as { conversation_id: string; muted: boolean; avatar_path: string | null }[] | null)?.find((c) => c.conversation_id === id);
    if (mine) {
      setMuted(mine.muted);
      setPhoto(mine.avatar_path);
    }
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function openAdd() {
    setError('');
    setAddOpen(true);
    const { data, error: failed } = await supabase.rpc('addable_groups', { p_user: personId });
    if (failed) return setError(failed.message);
    setAddable((data as Addable[] | null) ?? []);
  }
  async function addTo(target: Addable) {
    setAddOpen(false);
    const { data, error: failed } = await supabase.rpc('group_add_members', { p_conversation: target.conversation_id, p_users: [personId] });
    if (failed) return setError(failed.message);
    const result = (data as { added: number; invited: number }[] | null)?.[0];
    setNotice(result?.added ? `Added to ${target.name}.` : result?.invited ? `Invitation sent for ${target.name}.` : `Couldn’t add them to ${target.name}.`);
    setAddable(undefined);
  }
  async function clear() {
    if (!clearAsk) return setClearAsk(true);
    setClearAsk(false);
    const { error: failed } = await supabase.rpc('clear_chat', { p_conversation: id });
    if (failed) return setError('Couldn’t clear the chat. Try again.');
    forgetMessages(id);
    setNotice('Chat cleared. The other people still have their messages.');
    load();
  }
  async function block(kind: BlockKind) {
    setBlockOpen(false);
    const { error: failed } = await supabase.rpc('block_user', { p_user: personId, p_kind: kind });
    if (failed) return setError('Couldn’t block. Try again.');
    setNotice(`${person?.display_name ?? 'This person'} is blocked.`);
  }
  async function report(reason: string, note?: string) {
    setReportOpen(false);
    const { error: failed } = await supabase.rpc('report_person', { p_user: personId, p_reason: reason, p_note: note ?? null });
    if (failed) return setError(failed.message);
    setReported(true);
  }

  const presence = usePresence(!isGroup ? personId : undefined);
  const spoken = useSpoken(!isGroup ? personId : undefined);
  const title = isGroup ? name ?? 'Group' : person?.display_name ?? name ?? 'Chat';
  const shown = showAll ? (mutuals ?? []) : (mutuals ?? []).slice(0, 3);
  const params = { id, name: name ?? '', ...(personId ? { person: personId } : {}), ...(isGroup ? { group: '1' } : {}) };
  const withName = person?.username ? `@${person.username}` : title;

  return (
    <Page title="Chat info" back>
      <PageScroll onRefresh={load} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.sheet]}>
        <View style={styles.head}>
          {isGroup ? (
            <GroupFace path={photo} name={title} size={88} />
          ) : (
            <Avatar path={person?.avatar_path ?? null} name={title} size={88} />
          )}
          <Text style={styles.title}>{title}</Text>
          {!isGroup && person ? <Text style={styles.sub}>{[presence, person.username ? `@${person.username}` : ''].filter(Boolean).join(' · ')}</Text> : null}
          {!isGroup && spoken ? <Text style={styles.sub}>{spokenAll(spoken)}</Text> : null}
        </View>

        <View style={styles.actions}>
          {isGroup ? (
            <RoundAction icon="people-outline" label="Members" onPress={() => router.push({ pathname: '/group/[id]', params: { id, name: name ?? '' } })} />
          ) : (
            <>
              <RoundAction icon="person-outline" label="Profile" onPress={() => personId && router.push({ pathname: '/person/[id]', params: { id: personId } })} />
              <RoundAction icon="call-outline" label="Voice" onPress={() => startCall.start(id)} />
              <RoundAction icon="videocam-outline" label="Video" onPress={() => setNotice('Video calls are coming soon.')} />
            </>
          )}
          <RoundAction icon="search-outline" label="Search" onPress={() => router.push({ pathname: '/chat-search/[id]', params })} />
        </View>

        <ErrorText message={error} />
        {notice ? <Text style={styles.notice} accessibilityRole="alert">{notice}</Text> : null}

        <InfoCard>
          <InfoRow icon="images-outline" label="Media, links and docs" value={storage ? String(storage.media + storage.files + storage.links) : undefined} onPress={() => router.push({ pathname: '/chat-media/[id]', params })} />
          <InfoRow icon="server-outline" label="Manage storage" value={storage ? sizeText(storage.bytes) || '0 KB' : undefined} onPress={() => router.push({ pathname: '/chat-storage/[id]', params })} />
          {Platform.OS !== 'web' && canCache ? (
            <InfoRow icon="cloud-download-outline" label="Media download" value={mode === 'save' ? 'Save' : mode === 'view' ? 'App only' : 'Manual'} onPress={() => setModeOpen(true)} />
          ) : null}
          <InfoRow icon="notifications-outline" label="Notifications" value={muted ? 'Muted' : undefined} last onPress={() => router.push({ pathname: '/chat-sounds/[id]', params })} />
        </InfoCard>

        {!isGroup && personId ? (
          <InfoCard title={mutuals && mutuals.length > 0 ? `${mutuals.length} ${mutuals.length === 1 ? 'group' : 'groups'} in common` : 'Groups'}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Create group with ${withName}`} style={[styles.groupRow, styles.line]} onPress={() => router.push({ pathname: '/group/new', params: { with: personId } })}>
              <View style={styles.round}><Ionicons name="add" size={26} color={Brand.text} /></View>
              <Text style={styles.rowText} numberOfLines={1}>Create group with {withName}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Add to group" style={[styles.groupRow, shown.length > 0 && styles.line]} onPress={openAdd}>
              <View style={styles.round}><Ionicons name="person-add-outline" size={22} color={Brand.text} /></View>
              <Text style={styles.rowText}>Add to group</Text>
            </Pressable>
            {shown.map((g, index) => (
              <Pressable
                key={g.conversation_id}
                accessibilityRole="button"
                accessibilityLabel={`Open group ${g.name}`}
                style={[styles.groupRow, (index < shown.length - 1 || (mutuals ?? []).length > 3) && styles.line]}
                onPress={() => router.push({ pathname: '/chat/[id]', params: { id: g.conversation_id, name: g.name, community: '1', group: '1' } })}>
                <View style={styles.round}><Ionicons name="people" size={22} color={Brand.accent} /></View>
                <View style={styles.flex}>
                  <Text style={styles.rowText} numberOfLines={1}>{g.name}</Text>
                  {g.preview ? <Text style={styles.sub} numberOfLines={1}>{g.preview}</Text> : null}
                </View>
                <Ionicons name="chevron-forward" size={18} color={Brand.gray} />
              </Pressable>
            ))}
            {(mutuals ?? []).length > 3 ? (
              <Pressable accessibilityRole="button" accessibilityLabel={showAll ? 'Show fewer' : 'See all'} style={styles.groupRow} onPress={() => setShowAll(!showAll)}>
                <Text style={styles.rowText}>{showAll ? 'Show fewer' : 'See all'}</Text>
              </Pressable>
            ) : null}
          </InfoCard>
        ) : null}

        <InfoCard>
          <InfoRow icon="trash-outline" label={clearAsk ? 'Tap again to clear this chat for you' : 'Clear chat'} danger last onPress={clear} />
        </InfoCard>

        {!isGroup && personId ? (
          <View style={styles.bottom}>
            <LinkButton label="Block this person" onPress={() => setBlockOpen(true)} />
            <LinkButton label={reported ? 'Reported. Thanks, we’ll review it.' : 'Report this person'} disabled={reported} onPress={() => setReportOpen(true)} />
          </View>
        ) : null}
      </PageScroll>

      <GlassModal visible={addOpen} onClose={() => setAddOpen(false)}>
        <GlassPanel>
          <Text style={styles.sheetTitle}>Add {title} to a group</Text>
          {addable === undefined ? <Text style={styles.sheetNote}>Loading…</Text> : null}
          {addable && addable.length === 0 ? <Text style={styles.sheetNote}>No groups to add them to. You must be a manager or admin, and they must not be in the group already.</Text> : null}
          {(addable ?? []).map((g) => (
            <GlassItem key={g.conversation_id} icon="people-outline" label={g.name} sub={`${g.members} people`} onPress={() => addTo(g)} />
          ))}
          <GlassItem icon="close-outline" label="Cancel" onPress={() => setAddOpen(false)} />
        </GlassPanel>
      </GlassModal>
      <GlassModal visible={modeOpen} onClose={() => setModeOpen(false)}>
        <GlassPanel>
          <Text style={styles.sheetTitle}>Media download</Text>
          <Text style={styles.sheetNote}>For {title}. Only affects this phone.</Text>
          {MEDIA_MODES.map((m) => (
            <GlassItem
              key={m.mode}
              icon={mode === m.mode ? 'radio-button-on' : 'radio-button-off'}
              label={m.title}
              sub={m.text}
              onPress={() => {
                setMode(me, id, m.mode);
                setModeState(m.mode);
                setModeOpen(false);
              }}
            />
          ))}
        </GlassPanel>
      </GlassModal>
      <BlockSheet visible={blockOpen} name={person?.display_name ?? 'this person'} onClose={() => setBlockOpen(false)} onChoose={block} />
      <ReportSheet visible={reportOpen} title="Report this person" onClose={() => setReportOpen(false)} onPick={report} />
      {startCall.modal}
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  // flexGrow lets the last block sit at the very bottom of the screen even when the page above is short.
  content: { flexGrow: 1, gap: 16, paddingTop: 8, paddingBottom: 32 },
  head: { alignItems: 'center', gap: 6 },
  title: { color: Brand.text, fontSize: 24, fontWeight: '700', textAlign: 'center' },
  sub: { color: Brand.gray, fontSize: 14 },
  notice: { color: Brand.accent, fontSize: 14, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1, gap: 2 },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingVertical: 8 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Brand.raised },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center' },
  rowText: { color: Brand.text, fontSize: 16, flexShrink: 1 },
  bottom: { marginTop: 'auto', paddingTop: 24, alignItems: 'center', gap: 4 },
  sheetTitle: { color: Brand.text, fontSize: 18, fontWeight: '700', paddingHorizontal: 20, paddingTop: 16 },
  sheetNote: { color: Brand.silver, fontSize: 14, paddingHorizontal: 20, paddingVertical: 8 },
}));
