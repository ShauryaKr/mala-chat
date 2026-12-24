import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassBack, GlassPill } from '@/components/glass-bars';
import { PageList } from '@/components/page-list';
import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { sizeText } from '@/lib/media';
import { cachedBytes, cachedUri, canCache, removeDownloaded, useCacheVersion } from '@/lib/media-cache';
import { MENU_SPACE, useDesktop } from '@/lib/layout';
import { supabase } from '@/lib/supabase';

type Row = { id: string; kind: 'image' | 'video' | 'file'; media_path: string | null; media_size: number | null; media_name: string | null };
type Cell = Row | { id: string; pad: true };
const COLUMNS = 3;

/** Everything shared in this chat, biggest first. Ticked items are removed from this phone; the messages stay and can be downloaded again. */
export default function ChatStorage() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const insets = useSafeAreaInsets();
  const tick = useCacheVersion();
  const [rows, setRows] = useState<Row[]>();
  const [largestFirst, setLargestFirst] = useState(true);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [ask, setAsk] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: failed } = await supabase
      .from('messages')
      .select('id, kind, media_path, media_size, media_name')
      .eq('conversation_id', id)
      .in('kind', ['image', 'video', 'file'])
      .is('deleted_at', null)
      .not('media_size', 'is', null)
      .order('media_size', { ascending: false })
      .limit(500);
    setError(failed ? 'Couldn’t load this. Check your internet.' : '');
    setRows((data as Row[] | null) ?? []);
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const ordered = useMemo(() => (largestFirst ? rows ?? [] : [...(rows ?? [])].reverse()), [rows, largestFirst]);
  // Which of these are on this phone right now.
  const onPhone = useMemo(() => new Set((rows ?? []).filter((row) => tick >= 0 && cachedUri(id, row.id, row.media_path)).map((row) => row.id)), [rows, id, tick]);
  const phoneBytes = (rows ?? []).reduce((sum, row) => sum + (onPhone.has(row.id) ? cachedBytes(id, row.id, row.media_path) || (row.media_size ?? 0) : 0), 0);
  const chosen = (rows ?? []).filter((row) => picked.includes(row.id) && onPhone.has(row.id));
  const chosenBytes = chosen.reduce((sum, row) => sum + (cachedBytes(id, row.id, row.media_path) || (row.media_size ?? 0)), 0);

  const cells: Cell[] = [...ordered];
  while (cells.length % COLUMNS !== 0) cells.push({ id: `pad-${cells.length}`, pad: true });

  const toggle = (row: Row) => {
    setAsk(false);
    setPicked((current) => (current.includes(row.id) ? current.filter((p) => p !== row.id) : [...current, row.id]));
  };
  function remove() {
    if (!ask) return setAsk(true);
    setAsk(false);
    chosen.forEach((row) => removeDownloaded(id, row.id, row.media_path));
    setPicked([]);
    setSelecting(false);
  }
  const leaveSelect = () => {
    setSelecting(false);
    setPicked([]);
    setAsk(false);
  };

  const desktop = useDesktop();
  const top = insets.top + 8;
  return (
    <View style={[styles.flex, { paddingLeft: desktop ? MENU_SPACE : 0 }]}>
    <View style={styles.screen}>
      {!canCache ? (
        <View style={[styles.center, { paddingTop: top + 80 }]}>
          <Text style={styles.big}>Nothing is stored here</Text>
          <Text style={styles.note}>The website doesn’t keep copies of media. Use the phone app to manage storage. On the website, right-click a photo or file to download it.</Text>
        </View>
      ) : (
        <PageList flush topSpace={top + 60} onRefresh={load}
          data={cells}
          numColumns={COLUMNS}
          keyExtractor={(cell) => cell.id}
          contentContainerStyle={{ paddingTop: top + 68, paddingBottom: insets.bottom + 120 }}
          ListEmptyComponent={<Text style={styles.note}>{error || (rows ? 'Nothing shared in this chat yet.' : 'Loading…')}</Text>}
          renderItem={({ item }) => {
            if ('pad' in item) return <View style={styles.cell} />;
            const here = onPhone.has(item.id);
            const uri = here && item.kind === 'image' ? cachedUri(id, item.id, item.media_path) : undefined;
            const on = picked.includes(item.id);
            return (
              <Pressable
                accessibilityRole={selecting ? 'checkbox' : 'image'}
                accessibilityState={selecting ? { checked: on, disabled: !here } : undefined}
                accessibilityLabel={`${item.media_name ?? (item.kind === 'image' ? 'Photo' : item.kind === 'video' ? 'Video' : 'File')}, ${sizeText(item.media_size)}, ${here ? 'on this phone' : 'not on this phone'}`}
                disabled={!selecting || !here}
                onPress={() => toggle(item)}
                style={[styles.cell, selecting && !here && styles.dim]}>
                {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} /> : (
                  <View style={styles.empty}><Ionicons name={item.kind === 'image' ? 'image-outline' : item.kind === 'video' ? 'videocam-outline' : 'document-text-outline'} size={34} color={Brand.gray} /></View>
                )}
                <Text style={styles.size}>{sizeText(item.media_size)}</Text>
                {here ? <Ionicons name="phone-portrait" size={16} color={Brand.onPhoto} style={styles.badge} accessibilityLabel="On this phone" /> : null}
                {selecting && here ? <View style={[styles.tick, on && styles.tickOn]}>{on ? <Ionicons name="checkmark" size={16} color={Brand.onSaffron} /> : null}</View> : null}
              </Pressable>
            );
          }}
        />
      )}

      <View style={[styles.topBar, { top }]} pointerEvents="box-none">
        <GlassBack />
        <Text style={styles.title} numberOfLines={1}>{name || 'Manage storage'}</Text>
        {canCache ? (
          <Pressable accessibilityRole="button" accessibilityLabel={selecting ? 'Cancel' : 'Select'} onPress={() => (selecting ? leaveSelect() : setSelecting(true))}>
            <GlassPill style={styles.select}><Text style={styles.selectText}>{selecting ? 'Cancel' : 'Select'}</Text></GlassPill>
          </Pressable>
        ) : <View style={styles.select} />}
      </View>

      {canCache ? (
        <View style={[styles.bottomBar, { bottom: insets.bottom + 14 }]} pointerEvents="box-none">
          <Pressable accessibilityRole="button" accessibilityLabel={largestFirst ? 'Sorted largest first. Tap for smallest first' : 'Sorted smallest first. Tap for largest first'} onPress={() => setLargestFirst(!largestFirst)}>
            <GlassPill style={styles.round}><Ionicons name="swap-vertical" size={26} color={Brand.text} /></GlassPill>
          </Pressable>
          {chosen.length > 0 ? (
            <Pressable accessibilityRole="button" onPress={remove}>
              <GlassPill style={styles.total}><Text style={[styles.totalText, { color: Brand.danger }]}>{ask ? `Tap again · remove ${chosen.length}` : `Remove ${chosen.length} · ${sizeText(chosenBytes)}`}</Text></GlassPill>
            </Pressable>
          ) : (
            <GlassPill style={styles.total}><Text style={styles.totalText}>{sizeText(phoneBytes) || '0 KB'}</Text></GlassPill>
          )}
          <View style={styles.round} />
        </View>
      ) : null}
      {canCache && selecting && chosen.length === 0 ? <Text style={[styles.tip, { bottom: insets.bottom + 84 }]}>Tick what to remove from this phone. The messages stay.</Text> : null}
    </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: Brand.sheet, width: '100%', maxWidth: 640, alignSelf: 'center' },
  center: { paddingHorizontal: 24, gap: 12 },
  big: { color: Brand.text, fontSize: 22, fontWeight: '700', textAlign: 'center' },
  note: { color: Brand.gray, fontSize: 14, textAlign: 'center', padding: 24 },
  cell: { flex: 1 / COLUMNS, aspectRatio: 1, backgroundColor: Brand.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: Brand.page, overflow: 'hidden' },
  dim: { opacity: 0.55 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  size: { position: 'absolute', top: 6, right: 8, color: Brand.onPhoto, fontSize: 15, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 4 },
  badge: { position: 'absolute', left: 8, bottom: 8, textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 4 },
  tick: { position: 'absolute', right: 8, bottom: 8, width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: Brand.onPhoto, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  tickOn: { backgroundColor: Brand.saffron, borderColor: Brand.saffron },
  topBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { flex: 1, color: Brand.text, fontSize: 20, fontWeight: '700', textAlign: 'center' },
  select: { minWidth: 92, height: 52, paddingHorizontal: 20 },
  selectText: { color: Brand.text, fontSize: 18, fontWeight: '700' },
  bottomBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  round: { width: 56, height: 56 },
  total: { minWidth: 150, height: 56, paddingHorizontal: 26 },
  totalText: { color: Brand.text, fontSize: 22, fontWeight: '700' },
  tip: { position: 'absolute', alignSelf: 'center', color: Brand.silver, fontSize: 13, textAlign: 'center', paddingHorizontal: 24 },
}));
