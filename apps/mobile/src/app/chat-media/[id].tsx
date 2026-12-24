import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBack, GlassPill } from '@/components/glass-bars';
import { Pressable } from '@/components/pressable';
import { useVideoPoster } from '@/components/video-poster';
import { MediaViewer } from '@/components/media-viewer';
import { PageList } from '@/components/page-list';
import { Brand, ink, themed } from '@/constants/brand';
import { sizeText, useSignedUrl } from '@/lib/media';
import { useDocumentOpener } from '@/components/document-viewer';
import { cachedUri, sourceFor, useCacheVersion } from '@/lib/media-cache';
import { openLink, type LinkPreview } from '@/lib/link-preview';
import { MENU_SPACE, useDesktop } from '@/lib/layout';
import { supabase } from '@/lib/supabase';

type Row = { id: string; kind: 'image' | 'video' | 'file' | 'text'; media_path: string | null; media_name: string | null; media_size: number | null; duration_seconds: number | null; original_text: string | null; link_preview?: LinkPreview | null; created_at: string };
type Tab = 'media' | 'links' | 'docs';
type Entry =
  | { key: string; type: 'head'; label: string }
  | { key: string; type: 'media'; row: Row }
  | { key: string; type: 'doc'; row: Row }
  | { key: string; type: 'link'; row: Row; url: string };
const URL_PATTERN = /https?:\/\/[^\s]+/gi;
const COLUMNS = 4;

const monthLabel = (iso: string, now = new Date()) => {
  const d = new Date(iso);
  const gap = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth();
  return gap <= 0 ? 'This month' : gap === 1 ? 'Last month' : d.toLocaleDateString([], { month: 'long', year: 'numeric' });
};
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

function Tile({ row, chat, onOpen }: { row: Row; chat: string; onOpen: (kind: 'image' | 'video', uri: string) => void }) {
  const tick = useCacheVersion();
  const url = useSignedUrl('chat-media', row.kind === 'image' ? row.media_path : null);
  const local = tick >= 0 ? cachedUri(chat, row.id, row.media_path) : undefined;
  const videoUrl = useSignedUrl('chat-media', row.kind === 'video' ? row.media_path : null);
  const poster = useVideoPoster(row.id, row.kind === 'video' ? (local ?? videoUrl) : undefined);
  const source = local ?? url;
  const open = async () => {
    if (!row.media_path) return;
    const found = await sourceFor(chat, row.id, row.media_path);
    if (found) onOpen(row.kind === 'video' ? 'video' : 'image', found);
  };
  return (
    <Pressable accessibilityRole="imagebutton" accessibilityLabel={row.kind === 'video' ? 'Open video' : 'Open photo'} onPress={open} style={styles.tile}>
      {row.kind === 'image' && source ? <Image source={{ uri: source, cacheKey: local ? undefined : `chat-media/${row.media_path}` }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" transition={0} /> : poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} /> : <View style={[StyleSheet.absoluteFill, styles.empty]} />}
      {row.kind === 'video' ? (
        <View style={styles.videoTag}>
          <Ionicons name="videocam" size={18} color={Brand.onPhoto} />
          {row.duration_seconds ? <Text style={styles.videoText}>{clock(row.duration_seconds)}</Text> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

function Card({ icon, title, subtitle, onPress, onView, label }: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; subtitle: string; onPress: () => void; onView: () => void; label: string }) {
  return (
    <View style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} style={styles.cardTop} onPress={onPress}>
        <View style={styles.cardIcon}><Ionicons name={icon} size={34} color={Brand.silver} /></View>
        <View style={styles.cardWords}>
          <Text style={styles.cardTitle} numberOfLines={3}>{title}</Text>
          <Text style={styles.cardSub} numberOfLines={1}>{subtitle}</Text>
        </View>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="View message" style={styles.view} onPress={onView}>
        <Text style={styles.viewText}>View message</Text>
        <Ionicons name="chevron-forward" size={20} color={Brand.gray} />
      </Pressable>
    </View>
  );
}

/** Everything shared in this chat: photos and videos, links, and documents. */
export default function ChatMedia() {
  const { id, name, group } = useLocalSearchParams<{ id: string; name?: string; group?: string }>();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('media');
  const [rows, setRows] = useState<Row[]>();
  const [error, setError] = useState('');
  const [viewer, setViewer] = useState<{ kind: 'image' | 'video'; uri: string }>();
  const docs = useDocumentOpener();

  // Only the answer for the tab being looked at counts.
  const asked = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    const base = supabase.from('messages').select('id, kind, media_path, media_name, media_size, duration_seconds, original_text, link_preview, created_at').eq('conversation_id', id).is('deleted_at', null).order('created_at', { ascending: false }).limit(300);
    const query = tab === 'media' ? base.in('kind', ['image', 'video']) : tab === 'docs' ? base.eq('kind', 'file') : base.eq('kind', 'text').ilike('original_text', '%http%');
    const { data, error: failed } = await query;
    if (mine !== asked.current) return;
    setError(failed ? 'Couldn’t load this. Check your internet.' : '');
    setRows((data as Row[] | null) ?? []);
  }, [id, tab]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRows(undefined);
    load();
  }, [load]);

  const viewMessage = (row: Row) =>
    router.push({ pathname: '/chat/[id]', params: { id, name: name ?? '', at: row.id, ...(group === '1' ? { community: '1', group: '1' } : {}) } });

  const { entries, footer } = useMemo(() => {
    const list = rows ?? [];
    const out: Entry[] = [];
    if (tab === 'media') {
      list.forEach((row) => out.push({ key: row.id, type: 'media', row }));
      while (out.length % COLUMNS !== 0) out.push({ key: `pad-${out.length}`, type: 'head', label: '' });
      const photos = list.filter((r) => r.kind === 'image').length;
      const videos = list.filter((r) => r.kind === 'video').length;
      return { entries: out, footer: [photos ? `${photos} ${photos === 1 ? 'Photo' : 'Photos'}` : '', videos ? `${videos} ${videos === 1 ? 'Video' : 'Videos'}` : ''].filter(Boolean).join(', ') };
    }
    let current = '';
    let count = 0;
    list.forEach((row) => {
      const urls = tab === 'links' ? (row.original_text?.match(URL_PATTERN) ?? []) : [''];
      urls.forEach((url, index) => {
        const label = monthLabel(row.created_at);
        if (label !== current) {
          current = label;
          out.push({ key: `head-${label}`, type: 'head', label });
        }
        count++;
        out.push(tab === 'docs' ? { key: row.id, type: 'doc', row } : { key: `${row.id}-${index}`, type: 'link', row, url });
      });
    });
    return { entries: out, footer: count ? `${count} ${tab === 'docs' ? (count === 1 ? 'Document' : 'Documents') : count === 1 ? 'Link' : 'Links'}` : '' };
  }, [rows, tab]);

  const desktop = useDesktop();
  const top = insets.top + 8;
  return (
    <View style={[styles.flex, { paddingLeft: desktop ? MENU_SPACE : 0 }]}>
    <View style={styles.screen}>
      <PageList flush topSpace={top + 60} onRefresh={load}
        key={tab}
        data={entries}
        numColumns={tab === 'media' ? COLUMNS : 1}
        keyExtractor={(entry) => entry.key}
        contentContainerStyle={{ paddingTop: top + 68, paddingBottom: insets.bottom + 40 }}
        ListEmptyComponent={<Text style={styles.empty2}>{error || (rows === undefined ? 'Loading…' : tab === 'media' ? 'No photos or videos yet.' : tab === 'docs' ? 'No documents yet.' : 'No links yet.')}</Text>}
        ListFooterComponent={footer ? <Text style={styles.footer}>{footer}</Text> : undefined}
        renderItem={({ item }) => {
          if (item.type === 'head') return item.label ? <Text style={styles.head} accessibilityRole="header">{item.label}</Text> : <View style={styles.tile} />;
          if (item.type === 'media') return <Tile row={item.row} chat={id} onOpen={(kind, uri) => setViewer({ kind, uri })} />;
          if (item.type === 'doc') {
            const row = item.row;
            return (
              <Card
                icon="document-text-outline"
                title={row.media_name ?? 'File'}
                subtitle={[sizeText(row.media_size), new Date(row.created_at).toLocaleDateString()].filter(Boolean).join(' · ')}
                label={`Open ${row.media_name ?? 'file'}`}
                onPress={async () => {
                  if (!row.media_path) return;
                  const failed = await docs.open(id, row.id, row.media_path, row.media_name ?? 'file');
                  if (failed) setError(failed);
                }}
                onView={() => viewMessage(row)}
              />
            );
          }
          const card = item.row.link_preview?.url === item.url ? item.row.link_preview : null;
          return <Card icon="compass-outline" title={card?.title ?? item.url} subtitle={host(item.url)} label={`Open link ${host(item.url)}`} onPress={() => openLink(item.url)} onView={() => viewMessage(item.row)} />;
        }}
      />
      <View style={[styles.topBar, { top }]} pointerEvents="box-none">
        <GlassBack />
        <GlassPill style={styles.segment}>
          {([['media', 'Media'], ['links', 'Links'], ['docs', 'Docs']] as [Tab, string][]).map(([t, label]) => (
            <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} style={[styles.seg, tab === t && styles.segOn]} onPress={() => setTab(t)}>
              <Text style={styles.segText}>{label}</Text>
            </Pressable>
          ))}
        </GlassPill>
        <View style={styles.spacer} />
      </View>
      {viewer ? <MediaViewer kind={viewer.kind} uri={viewer.uri} onClose={() => setViewer(undefined)} /> : null}
      {docs.viewer}
    </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: Brand.sheet, width: '100%', maxWidth: 640, alignSelf: 'center' },
  topBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  segment: { flex: 1, height: 52, flexDirection: 'row', padding: 5, gap: 2 },
  seg: { flex: 1, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: ink(0.16) },
  segText: { color: Brand.text, fontSize: 17, fontWeight: '700' },
  spacer: { width: 4 },
  tile: { flex: 1 / COLUMNS, aspectRatio: 1, backgroundColor: Brand.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: Brand.page, overflow: 'hidden' },
  empty: { backgroundColor: Brand.raised },
  videoTag: { position: 'absolute', left: 6, bottom: 6, flexDirection: 'row', alignItems: 'center', gap: 4 },
  videoText: { color: Brand.onPhoto, fontSize: 14, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 4 },
  empty2: { color: Brand.gray, fontSize: 14, textAlign: 'center', padding: 32 },
  footer: { color: Brand.text, fontSize: 20, fontWeight: '600', textAlign: 'center', paddingVertical: 28 },
  head: { color: Brand.text, fontSize: 20, fontWeight: '700', backgroundColor: Brand.surface, paddingHorizontal: 16, paddingVertical: 14, marginTop: 8 },
  card: { marginHorizontal: 16, marginTop: 14, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: Brand.raised, backgroundColor: Brand.surface },
  cardTop: { flexDirection: 'row', minHeight: 92 },
  cardIcon: { width: 92, alignItems: 'center', justifyContent: 'center', backgroundColor: Brand.raised },
  cardWords: { flex: 1, padding: 12, gap: 4, justifyContent: 'center' },
  cardTitle: { color: Brand.text, fontSize: 16 },
  cardSub: { color: Brand.silver, fontSize: 14 },
  view: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, minHeight: 48, backgroundColor: Brand.page },
  viewText: { color: Brand.silver, fontSize: 16 },
}));
