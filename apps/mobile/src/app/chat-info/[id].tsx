import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { BlockSheet, type BlockKind } from '@/components/block-sheet';
import { Button, ErrorText, LinkButton } from '@/components/form';
import { GlassItem, GlassModal, GlassPanel } from '@/components/glass';
import { Page } from '@/components/page';
import { ReportSheet } from '@/components/report-sheet';
import { Brand } from '@/constants/brand';
import { languageName } from '@/lib/calls';
import { sizeText, useSignedUrl } from '@/lib/media';
import { supabase } from '@/lib/supabase';

type Row = { id: string; kind: 'image' | 'video' | 'file' | 'text'; media_path: string | null; media_name: string | null; media_size: number | null; original_text: string | null; created_at: string };
type Tab = 'media' | 'files' | 'links';
type Person = { id: string; display_name: string; language: string; avatar_path: string | null; username: string | null };
type Entry = { key: string; row?: Row; url?: string };
const URL_PATTERN = /https?:\/\/[^\s]+/gi;

function Thumb({ row }: { row: Row }) {
  const url = useSignedUrl('chat-media', row.media_path);
  const open = () => url && Linking.openURL(url);
  return (
    <Pressable accessibilityRole="imagebutton" accessibilityLabel={row.kind === 'video' ? 'Open video' : 'Open photo'} onPress={open} style={styles.thumb}>
      {row.kind === 'image' && url ? <Image source={{ uri: url }} style={styles.thumb} resizeMode="cover" /> : <View style={[styles.thumb, styles.thumbEmpty]} />}
      {row.kind === 'video' ? <Ionicons name="play-circle" size={32} color={Brand.white} style={styles.play} /> : null}
    </Pressable>
  );
}

function FileRow({ row }: { row: Row }) {
  const url = useSignedUrl('chat-media', row.media_path);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${row.media_name ?? 'file'}`} style={styles.fileRow} onPress={() => url && Linking.openURL(url)}>
      <Ionicons name="document-text" size={32} color={Brand.saffron} />
      <View style={styles.words}>
        <Text style={styles.name} numberOfLines={1}>{row.media_name ?? 'File'}</Text>
        <Text style={styles.sub}>{[sizeText(row.media_size), new Date(row.created_at).toLocaleDateString()].filter(Boolean).join(' · ')}</Text>
      </View>
    </Pressable>
  );
}

/** Opens when you tap a chat's name: who it is, mute, block or report, and everything shared in the chat. */
export default function ChatInfo() {
  const { id, name, person: personId, group } = useLocalSearchParams<{ id: string; name?: string; person?: string; group?: string }>();
  const isGroup = group === '1';
  const [person, setPerson] = useState<Person | null>();
  const [muted, setMuted] = useState(false);
  const [muteOpen, setMuteOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('media');
  const [rows, setRows] = useState<Row[]>();
  const [error, setError] = useState('');
  const [blockOpen, setBlockOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reported, setReported] = useState(false);
  const [done, setDone] = useState('');

  useEffect(() => {
    if (isGroup || !personId) return;
    supabase.rpc('person_profile', { p_user: personId }).then(({ data }) => setPerson((data as Person[] | null)?.[0] ?? null));
  }, [isGroup, personId]);

  const loadMuted = useCallback(async () => {
    const { data } = await supabase.rpc('chat_list');
    const mine = (data as { conversation_id: string; muted: boolean }[] | null)?.find((c) => c.conversation_id === id);
    if (mine) setMuted(mine.muted);
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      loadMuted();
    }, [loadMuted]),
  );

  useEffect(() => {
    let alive = true;
    setRows(undefined);
    const base = supabase.from('messages').select('id, kind, media_path, media_name, media_size, original_text, created_at').eq('conversation_id', id).is('deleted_at', null).order('created_at', { ascending: false }).limit(300);
    const query = tab === 'media' ? base.in('kind', ['image', 'video']) : tab === 'files' ? base.eq('kind', 'file') : base.eq('kind', 'text').ilike('original_text', '%http%');
    query.then(({ data, error: failed }) => {
      if (!alive) return;
      if (failed) setError('Couldn’t load this. Check your internet.');
      setRows((data as Row[] | null) ?? []);
    });
    return () => {
      alive = false;
    };
  }, [id, tab]);

  async function mute(hours: number | null) {
    setMuteOpen(false);
    const { error: failed } = await supabase.rpc('mute_chat', { p_conversation: id, p_hours: hours });
    if (failed) return setError('Couldn’t mute. Try again.');
    setMuted(true);
  }
  async function unmute() {
    const { error: failed } = await supabase.rpc('unmute_chat', { p_conversation: id });
    if (failed) return setError('Couldn’t unmute. Try again.');
    setMuted(false);
  }
  async function block(kind: BlockKind) {
    setBlockOpen(false);
    const { error: failed } = await supabase.rpc('block_user', { p_user: personId, p_kind: kind });
    if (failed) return setError('Couldn’t block. Try again.');
    setDone(`${person?.display_name ?? 'This person'} is blocked.`);
  }
  async function report(reason: string, note?: string) {
    setReportOpen(false);
    const { error: failed } = await supabase.rpc('report_person', { p_user: personId, p_reason: reason, p_note: note ?? null });
    if (failed) return setError(failed.message);
    setReported(true);
  }

  const data: Entry[] = (rows ?? []).flatMap<Entry>((row) =>
    tab === 'links' ? (row.original_text?.match(URL_PATTERN) ?? []).map((url, index) => ({ key: `${row.id}-${index}`, url })) : [{ key: row.id, row }],
  );
  const title = isGroup ? name ?? 'Group' : person?.display_name ?? name ?? 'Chat';

  const header = (
    <View style={styles.head}>
      {isGroup ? (
        <View style={styles.groupIcon}><Ionicons name="people" size={44} color={Brand.saffron} /></View>
      ) : (
        <Avatar path={person?.avatar_path ?? null} name={title} size={88} />
      )}
      <Text style={styles.title}>{title}</Text>
      {!isGroup && person ? <Text style={styles.sub}>{[person.username ? `@${person.username}` : '', `Speaks ${languageName(person.language)}`].filter(Boolean).join(' · ')}</Text> : null}
      {isGroup ? (
        <Button label="Members and group settings" onPress={() => router.push({ pathname: '/group/[id]', params: { id, name: name ?? '' } })} />
      ) : personId ? (
        <Button label="View profile" onPress={() => router.push({ pathname: '/person/[id]', params: { id: personId } })} />
      ) : null}
      <ErrorText message={error} />
      {done ? <Text style={styles.notice} accessibilityRole="alert">{done}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={muted ? 'Unmute' : 'Mute'} style={styles.line} onPress={() => (muted ? unmute() : setMuteOpen(true))}>
        <Ionicons name={muted ? 'notifications-outline' : 'notifications-off-outline'} size={22} color={Brand.saffron} />
        <Text style={styles.lineText}>{muted ? 'Unmute notifications' : 'Mute notifications'}</Text>
      </Pressable>
      <View style={styles.tabs}>
        {(['media', 'files', 'links'] as Tab[]).map((t) => (
          <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} style={[styles.tab, tab === t && styles.tabOn]} onPress={() => setTab(t)}>
            <Text style={[styles.tabText, tab === t && styles.tabTextOn]}>{t === 'media' ? 'Media' : t === 'files' ? 'Files' : 'Links'}</Text>
          </Pressable>
        ))}
      </View>
      {rows === undefined ? <Text style={styles.sub}>Loading…</Text> : data.length === 0 ? <Text style={styles.sub}>{tab === 'media' ? 'No photos or videos yet.' : tab === 'files' ? 'No files yet.' : 'No links yet.'}</Text> : null}
    </View>
  );

  const footer = !isGroup && personId ? (
    <View style={styles.footer}>
      <LinkButton label="Block this person" onPress={() => setBlockOpen(true)} />
      <LinkButton label={reported ? 'Reported. Thanks, we’ll review it.' : 'Report this person'} disabled={reported} onPress={() => setReportOpen(true)} />
    </View>
  ) : undefined;

  return (
    <Page title="Chat info" back>
      <FlatList
        key={tab}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        data={data}
        keyExtractor={(item) => item.key}
        numColumns={tab === 'media' ? 3 : 1}
        columnWrapperStyle={tab === 'media' ? styles.grid : undefined}
        contentContainerStyle={styles.list}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        renderItem={({ item }) =>
          item.row ? (
            tab === 'media' ? <Thumb row={item.row} /> : <FileRow row={item.row} />
          ) : (
            <Pressable accessibilityRole="link" style={styles.fileRow} onPress={() => Linking.openURL(item.url!)}>
              <Ionicons name="link" size={26} color={Brand.saffron} />
              <Text style={styles.link} numberOfLines={2}>{item.url}</Text>
            </Pressable>
          )
        }
      />
      <GlassModal visible={muteOpen} onClose={() => setMuteOpen(false)}>
        <GlassPanel>
          <GlassItem icon="time-outline" label="For 8 hours" onPress={() => mute(8)} />
          <GlassItem icon="time-outline" label="For 1 week" onPress={() => mute(168)} />
          <GlassItem icon="notifications-off-outline" label="Always" onPress={() => mute(null)} />
          <GlassItem icon="close-outline" label="Cancel" onPress={() => setMuteOpen(false)} />
        </GlassPanel>
      </GlassModal>
      <BlockSheet visible={blockOpen} name={person?.display_name ?? 'this person'} onClose={() => setBlockOpen(false)} onChoose={block} />
      <ReportSheet visible={reportOpen} title="Report this person" onClose={() => setReportOpen(false)} onPick={report} />
    </Page>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: 48 },
  head: { alignItems: 'center', gap: 10, paddingVertical: 16 },
  groupIcon: { width: 88, height: 88, borderRadius: 26, backgroundColor: Brand.surface, alignItems: 'center', justifyContent: 'center' },
  title: { color: Brand.white, fontSize: 24, fontWeight: '700', textAlign: 'center' },
  sub: { color: Brand.gray, fontSize: 14, textAlign: 'center' },
  notice: { color: Brand.saffron, fontSize: 14, textAlign: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, alignSelf: 'stretch' },
  lineText: { color: Brand.white, fontSize: 16 },
  tabs: { flexDirection: 'row', gap: 8, alignSelf: 'stretch', marginTop: 8 },
  tab: { flex: 1, minHeight: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.surface },
  tabOn: { backgroundColor: Brand.saffron },
  tabText: { color: Brand.silver, fontSize: 15, fontWeight: '600' },
  tabTextOn: { color: Brand.onSaffron },
  grid: { gap: 4, marginBottom: 4 },
  thumb: { flex: 1, aspectRatio: 1, borderRadius: 8, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  thumbEmpty: { backgroundColor: Brand.raised },
  play: { position: 'absolute' },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.white, fontSize: 16, fontWeight: '600' },
  link: { flex: 1, color: Brand.saffron, fontSize: 15 },
  footer: { gap: 8, paddingTop: 24, alignItems: 'center' },
});
