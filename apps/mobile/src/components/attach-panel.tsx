import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Linking, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';
import { SMOOTH } from '@/lib/lists';
import { canBrowseGallery, loadGallery, MAX_AT_ONCE, type GalleryAsset } from '@/lib/media';

const COLUMNS = 4;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

type Tile = { key: string; label: string; icon: React.ComponentProps<typeof Ionicons>['name']; color: string; canDo: boolean };
const TILES: Tile[] = [
  { key: 'photos', label: 'Photos', icon: 'image', color: '#4C8DFF', canDo: true },
  { key: 'videos', label: 'Videos', icon: 'videocam', color: '#B36BFF', canDo: true },
  { key: 'camera', label: 'Camera', icon: 'camera', color: '#8A8A94', canDo: true },
  { key: 'location', label: 'Location', icon: 'location', color: '#3CCB8A', canDo: true },
  { key: 'document', label: 'Document', icon: 'document', color: '#3D8BE0', canDo: true },
];

/**
 * The panel that replaces the keyboard: round shortcuts on top, and below them (scroll down) your whole photo library.
 * Tap pictures to choose several, then "Next". The website has no gallery grid, only the shortcuts.
 */
export function AttachPanel({ onPhotos, onVideos, onCamera, onLocation, onDocument, onNext, room, height }: {
  onPhotos: () => void;
  onVideos: () => void;
  onCamera: () => void;
  onLocation: () => void;
  onDocument: () => void;
  onNext: (chosen: GalleryAsset[]) => void;
  /** How many more items can still be added. */
  room: number;
  height: number;
}) {
  const { width } = useWindowDimensions();
  const [items, setItems] = useState<GalleryAsset[]>([]);
  const [next, setNext] = useState<string>();
  const [allowed, setAllowed] = useState(true);
  const [loading, setLoading] = useState(canBrowseGallery);
  const [chosen, setChosen] = useState<string[]>([]);

  const more = useCallback(async (after?: string) => {
    setLoading(true);
    try {
      const page = await loadGallery(after);
      setAllowed(page.allowed);
      setItems((current) => (after ? [...current, ...page.items] : page.items));
      setNext(page.next);
    } catch {
      setAllowed(false);
    }
    setLoading(false);
  }, []);
  useEffect(() => {
    if (canBrowseGallery) more();
  }, [more]);

  const side = Math.floor((width - 32) / COLUMNS);
  const limit = Math.min(MAX_AT_ONCE, Math.max(room, 0));
  const toggle = (id: string) => setChosen((current) => (current.includes(id) ? current.filter((x) => x !== id) : current.length >= limit ? current : [...current, id]));
  const act = (key: string) => (key === 'photos' ? onPhotos() : key === 'videos' ? onVideos() : key === 'camera' ? onCamera() : key === 'location' ? onLocation() : onDocument());

  const header = (
    <View>
      <View style={styles.handle} />
      <View style={styles.tiles}>
        {TILES.map((tile) => (
          <Pressable key={tile.key} accessibilityRole="button" accessibilityLabel={tile.label} onPress={() => act(tile.key)} style={styles.tile}>
            <View style={styles.tileIcon}>
              <Ionicons name={tile.icon} size={30} color={tile.color} />
            </View>
            <Text style={styles.tileLabel}>{tile.label}</Text>
          </Pressable>
        ))}
      </View>
      {canBrowseGallery && !allowed ? (
        <View style={styles.denied}>
          <Text style={styles.deniedText}>Allow Mala.chat to see your photos to choose them here.</Text>
          <Pressable accessibilityRole="button" onPress={() => Linking.openSettings()} style={styles.allow}>
            <Text style={styles.allowText}>Open settings</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.panel, { height }]} accessibilityLabel="Attach panel">
      <FlatList {...SMOOTH}
        data={canBrowseGallery && allowed ? items : []}
        numColumns={COLUMNS}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={header}
        ListFooterComponent={loading ? <ActivityIndicator color={Brand.accent} style={styles.loading} /> : <View style={styles.pad} />}
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (next && !loading) more(next);
        }}
        contentContainerStyle={styles.content}
        renderItem={({ item }) => {
          const index = chosen.indexOf(item.id);
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.kind === 'video' ? 'Video' : 'Photo'} ${item.name}`}
              accessibilityState={{ selected: index >= 0 }}
              onPress={() => toggle(item.id)}
              style={{ width: side, height: side, padding: 1 }}>
              <Image source={{ uri: item.uri }} style={styles.photo} resizeMode="cover" />
              {item.kind === 'video' ? (
                <View style={styles.videoTag}>
                  <Ionicons name="videocam" size={14} color={Brand.onPhoto} />
                  <Text style={styles.videoText}>{clock(item.seconds)}</Text>
                </View>
              ) : null}
              <View style={[styles.tick, index >= 0 && styles.tickOn]}>{index >= 0 ? <Text style={styles.tickText}>{index + 1}</Text> : null}</View>
            </Pressable>
          );
        }}
      />
      {chosen.length ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Next, ${chosen.length} selected`}
          onPress={() => {
            const picked = chosen.map((id) => items.find((item) => item.id === id)).filter((item): item is GalleryAsset => !!item);
            setChosen([]);
            onNext(picked);
          }}
          style={styles.next}>
          <Text style={styles.nextText}>Next · {chosen.length}</Text>
          <Ionicons name="arrow-forward" size={20} color={Brand.onSaffron} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  panel: { backgroundColor: Brand.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden', marginHorizontal: -16 },
  content: { paddingHorizontal: 16 },
  handle: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: Brand.gray, opacity: 0.6, marginTop: 10, marginBottom: 12 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', paddingBottom: 12 },
  tile: { width: '25%', alignItems: 'center', gap: 6, paddingVertical: 8 },
  tileIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center' },
  tileLabel: { color: Brand.text, fontSize: 13, fontWeight: '600' },
  denied: { alignItems: 'center', gap: 10, padding: 16 },
  deniedText: { color: Brand.silver, fontSize: 14, textAlign: 'center' },
  allow: { minHeight: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: Brand.saffron, alignItems: 'center', justifyContent: 'center' },
  allowText: { color: Brand.onSaffron, fontWeight: '600', fontSize: 15 },
  photo: { flex: 1, backgroundColor: Brand.raised },
  videoTag: { position: 'absolute', left: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
  videoText: { color: Brand.onPhoto, fontSize: 12, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.9)', textShadowRadius: 4 },
  tick: { position: 'absolute', top: 8, right: 8, width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: Brand.onPhoto, alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: Brand.saffron, borderColor: Brand.saffron },
  tickText: { color: Brand.onSaffron, fontSize: 13, fontWeight: '700' },
  loading: { padding: 16 },
  pad: { height: 80 },
  next: { position: 'absolute', alignSelf: 'center', bottom: 16, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 22, borderRadius: 24, backgroundColor: Brand.saffron },
  nextText: { color: Brand.onSaffron, fontSize: 16, fontWeight: '700' },
}));
