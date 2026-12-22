import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { Page } from '@/components/page';
import { Brand } from '@/constants/brand';
import { sizeText, useSignedUrl } from '@/lib/media';
import { supabase } from '@/lib/supabase';

type Row = { id: string; kind: 'image' | 'video' | 'file' | 'text'; media_path: string | null; media_name: string | null; media_size: number | null; original_text: string | null; created_at: string };
type Tab = 'media' | 'docs' | 'links';
type Entry = { key: string; row?: Row; url?: string };
const URL_PATTERN = /https?:\/\/[^\s]+/gi;

function Thumb({ row }: { row: Row }) {
  const url = useSignedUrl('chat-media', row.media_path);
  return (
    <Pressable accessibilityRole="imagebutton" accessibilityLabel={row.kind === 'video' ? 'Open video' : 'Open photo'} onPress={() => url && Linking.openURL(url)} style={styles.thumb}>
      {row.kind === 'image' && url ? <Image source={{ uri: url }} style={styles.thumb} resizeMode="cover" /> : <View style={[styles.thumb, styles.thumbEmpty]} />}
      {row.kind === 'video' ? <Ionicons name="play-circle" size={32} color={Brand.white} style={styles.play} /> : null}
    </Pressable>
  );
}

function DocRow({ row }: { row: Row }) {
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

/** Everything shared in this chat: photos and videos, documents, and links. */
export default function ChatMedia() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [tab, setTab] = useState<Tab>('media');
  const [rows, setRows] = useState<Row[]>();
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setRows(undefined);
    const base = supabase.from('messages').select('id, kind, media_path, media_name, media_size, original_text, created_at').eq('conversation_id', id).is('deleted_at', null).order('created_at', { ascending: false }).limit(300);
    const query = tab === 'media' ? base.in('kind', ['image', 'video']) : tab === 'docs' ? base.eq('kind', 'file') : base.eq('kind', 'text').ilike('original_text', '%http%');
    query.then(({ data, error: failed }) => {
      if (!alive) return;
      setError(failed ? 'Couldn’t load this. Check your internet.' : '');
      setRows((data as Row[] | null) ?? []);
    });
    return () => {
      alive = false;
    };
  }, [id, tab]);

  const data: Entry[] = (rows ?? []).flatMap<Entry>((row) =>
    tab === 'links' ? (row.original_text?.match(URL_PATTERN) ?? []).map((url, index) => ({ key: `${row.id}-${index}`, url })) : [{ key: row.id, row }],
  );

  return (
    <Page title="Media, links and docs" back>
      <View style={styles.tabs}>
        {([['media', 'Media'], ['docs', 'Docs'], ['links', 'Links']] as [Tab, string][]).map(([t, label]) => (
          <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} style={[styles.tab, tab === t && styles.tabOn]} onPress={() => setTab(t)}>
            <Text style={[styles.tabText, tab === t && styles.tabTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {error ? <Text style={styles.empty}>{error}</Text> : rows === undefined ? <Text style={styles.empty}>Loading…</Text> : data.length === 0 ? <Text style={styles.empty}>{tab === 'media' ? 'No photos or videos yet.' : tab === 'docs' ? 'No documents yet.' : 'No links yet.'}</Text> : null}
      <FlatList
        key={tab}
        data={data}
        keyExtractor={(item) => item.key}
        numColumns={tab === 'media' ? 3 : 1}
        columnWrapperStyle={tab === 'media' ? styles.grid : undefined}
        contentContainerStyle={styles.list}
        renderItem={({ item }) =>
          item.row ? (
            tab === 'media' ? <Thumb row={item.row} /> : <DocRow row={item.row} />
          ) : (
            <Pressable accessibilityRole="link" style={styles.fileRow} onPress={() => Linking.openURL(item.url!)}>
              <Ionicons name="link" size={26} color={Brand.saffron} />
              <Text style={styles.link} numberOfLines={2}>{item.url}</Text>
            </Pressable>
          )
        }
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  list: { paddingBottom: 48 },
  tabs: { flexDirection: 'row', gap: 8, marginVertical: 12 },
  tab: { flex: 1, minHeight: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.surface },
  tabOn: { backgroundColor: Brand.saffron },
  tabText: { color: Brand.silver, fontSize: 15, fontWeight: '600' },
  tabTextOn: { color: Brand.onSaffron },
  empty: { color: Brand.gray, fontSize: 14, textAlign: 'center', paddingVertical: 24 },
  grid: { gap: 4, marginBottom: 4 },
  thumb: { flex: 1, aspectRatio: 1, borderRadius: 8, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  thumbEmpty: { backgroundColor: Brand.raised },
  play: { position: 'absolute' },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  words: { flex: 1, gap: 2 },
  name: { color: Brand.white, fontSize: 16, fontWeight: '600' },
  sub: { color: Brand.gray, fontSize: 14 },
  link: { flex: 1, color: Brand.saffron, fontSize: 15 },
});
